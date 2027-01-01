// 明治期の「一帯」: 範囲の中の画素を数え、土地の区分だけの割合にする所。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { latitude, longitude } from "../../../public/domain/point/geo.js";
import { createReadLandArea } from "../../../public/infra/land.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";
import { areaCountNote, areaNote } from "../../../public/text/answer.js";
import { toAreaView } from "../../../public/text/land-names.js";

const PADDY = [251, 247, 176, 255], SEA = [147, 200, 254, 255], LEVEE = [144, 73, 11, 255], NO_COLOR = [0, 0, 0, 0], NOT_IN_LEGEND = [255, 0, 255, 255];
const LEFT = 58214 * 256 + 200, TOP = 25809 * 256 + 250, WIDTH = 400, HEIGHT = 10;   // 横に 3 枚、縦に 2 枚
const pixelCounts = (rows) => rows.map(({ landCover, pixelCount }) => [landCover.key, pixelCount]);

const at = (x, y) => ({ lon: longitude(x / 256, 16), lat: latitude(y / 256, 16) });
const createFrame = ({ left = LEFT, top = TOP, width = WIDTH, height = HEIGHT } = {}) => ({ left, top, width, height, bounds: { northWest: at(left + .5, top + .5), southEast: at(left + width + .5, top + height + .5) } });
const FRAME = createFrame();
// 範囲の左上から見た i 番めの画素の色を colorAt が決める。範囲の外は outside（砂礫地）。replyTo は、枚ごとの、読めなかったわけ
const readArea = async (colorAt, { replyTo = () => null, isUnreadable = false, outside = [254, 227, 200, 255], frame = FRAME } = {}) => {
  const asked = [], given = [], kept = {}, { left, top, width, height } = frame;
  globalThis.sessionStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } };
  const { readWithin } = createGsiLandCover({ tilesUrl: "https://tiles.example/xyz",
    readImage: async (url) => { const [x, y] = url.match(/(\d+)\/(\d+)\.png$/).slice(1).map(Number), errorCode = replyTo(x - 58214, y - 25809); asked.push(url); return createAnswer(errorCode ? { errorCode } : { value: { x, y } }); },
    readPixels: ({ x, y }) => {
      if (isUnreadable) throw new Error("画素にできない");
      return new Uint8ClampedArray(Array.from({ length: 65536 }, (_, i) => {
        const dx = x * 256 + i % 256 - left, dy = y * 256 + Math.floor(i / 256) - top;
        return dx >= 0 && dx < width && dy >= 0 && dy < height ? colorAt(dy * width + dx) : outside;
      }).flat());
    } });
  const readLandArea = createReadLandArea((range, { onMap }) => readWithin(range, { onMap: (map) => { given.push(map); onMap(map); } }));
  const area = await readLandArea(frame.bounds);
  const view = toAreaView(area);
  return { area, asked, kept: Object.keys(kept), given, note: areaNote(area), rows: view.rows.map(({ name, percent }) => `${name} ${percent}`), countNote: area.pixelCount ? areaCountNote(area, view) : "" };
};

test("一帯: 範囲の中の画素だけを数え、色の無い画素と、凡例に無い色を、区分と分ける", async () => {
  const { area, asked, given, rows } = await readArea((i) => i < 5 ? NO_COLOR : i < 12 ? NOT_IN_LEGEND : i < 1000 ? LEVEE : i < 1500 ? SEA : PADDY);
  assert.deepEqual([area.noClassCount, area.unknownColorCount, area.pixelCount, area.tiles], [5, 7, 3000, { ok: 6, absent: 0, unreachable: 0 }]);
  assert.deepEqual([pixelCounts(area.shares), pixelCounts(area.lines)], [[["paddy", 2500], ["openWater", 500]], [["levee", 988]]]);
  assert.deepEqual(rows, ["田 83", "河川・湖沼・海面 17"]);
  assert.equal(new Set(asked).size, asked.length);
  for (const { value } of given) assert.deepEqual(Object.keys(value.image), ["x", "y"], "読んだ絵を、写さずに渡す");
});

test("一帯: 0.5% ちょうどの区分は出し、足りない区分は省いて、数を言う", async () => {
  for (const [count, shown, omitted] of [[20, 2, ""], [19, 1, "0.5% 未満の 1 区分は、省いています。"]]) {
    const { rows, countNote } = await readArea((i) => i < count ? SEA : PADDY);
    assert.deepEqual([rows.length, countNote], [shown, `約 1.2km × 0.8km で数えた 4,000 画素の割合です。${omitted}`]);
  }
});

test("一帯: 数が同じ区分は、凡例の順に並べる", async () => {
  const { area } = await readArea((i) => i % 2 ? SEA : PADDY);
  assert.deepEqual(pixelCounts(area.shares), [["openWater", 2000], ["paddy", 2000]]);
});

for (const [name, options, tiles, errorCode] of [
  ["全部読めれば、わけは無い", {}, { ok: 6, absent: 0, unreachable: 0 }],
  ["地図が無い枚は、読めない枚と分ける", { replyTo: (x) => (x ? null : "notFound") }, { ok: 4, absent: 2, unreachable: 0 }],
  ["1 枚でも読めなければ、わけを持つ", { replyTo: (x, y) => (x === 2 && y === 1 ? "serverError" : null) }, { ok: 5, absent: 0, unreachable: 1 }, "serverError"],
  ["絵を画素にできない", { isUnreadable: true }, { ok: 0, absent: 0, unreachable: 6 }, "badResponse"],
]) test(`一帯の枚数: ${name}。端末には残さない`, async () => {
  const { area, kept } = await readArea(() => PADDY, options);
  assert.deepEqual([area.tiles, area.errorCode, kept], [tiles, errorCode, []]);
});
