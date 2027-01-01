// 明治期の「一帯」: 範囲の中の画素を数え、土地の区分だけの割合にする所。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerLandArea } from "../../../public/application/land/answer-point.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { latitude, longitude } from "../../../public/domain/point/geo.js";
import { createReadLandArea } from "../../../public/infra/land.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";
import { areaNote } from "../../../public/text/answer.js";

const PADDY = [251, 247, 176, 255], SEA = [147, 200, 254, 255], LEVEE = [144, 73, 11, 255], NO_COLOR = [0, 0, 0, 0], NOT_IN_LEGEND = [255, 0, 255, 255];
const LEFT = 58214 * 256 + 200, TOP = 25809 * 256 + 250, WIDTH = 400, HEIGHT = 10;   // 横に 3 枚、縦に 2 枚
const plain = (value) => JSON.parse(JSON.stringify(value));

// 範囲の左上から見た (x, y) の画素の色を colorAt が決める。範囲の外は、いつも砂礫地。replyTo は、枚ごとの、読めなかったわけ
const readArea = async (colorAt, { replyTo = () => null, isUnreadable = false } = {}) => {
  const asked = [], kept = {}, given = [];
  globalThis.sessionStorage = { getItem: (key) => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } };
  const at = (x, y) => ({ lon: longitude(x / 256, 16), lat: latitude(y / 256, 16) });
  const { readWithin } = createGsiLandCover({ tilesUrl: "https://tiles.example/xyz",
    readImage: async (url) => { const [x, y] = url.match(/(\d+)\/(\d+)\.png$/).slice(1).map(Number), errorCode = replyTo(x - 58214, y - 25809); asked.push(url); return createAnswer(errorCode ? { errorCode } : { value: { x, y } }); },
    readPixels: ({ x, y }) => {
      if (isUnreadable) throw new Error("画素にできない");
      return new Uint8ClampedArray(Array.from({ length: 65536 }, (_, i) => {
        const dx = x * 256 + i % 256 - LEFT, dy = y * 256 + Math.floor(i / 256) - TOP;
        return dx >= 0 && dx < WIDTH && dy >= 0 && dy < HEIGHT ? colorAt(dy * WIDTH + dx) : [254, 227, 200, 255];
      }).flat());
    } });
  const readLandArea = createReadLandArea((range, { onMap }) => readWithin(range, { onMap: (map) => { given.push(map); onMap(map); } }));
  const area = plain(await createAnswerLandArea({ readLandArea })({ northWest: at(LEFT + .5, TOP + .5), southEast: at(LEFT + WIDTH + .5, TOP + HEIGHT + .5) }));
  return { area, asked, kept: Object.values(kept).map((text) => JSON.parse(text).summary), given, note: areaNote(area, area.shares) };
};

test("一帯: 範囲の中の画素だけを数え、色の無い画素と、凡例に無い色を、区分と分ける", async () => {
  const { area, asked, given } = await readArea((i) => i < 5 ? NO_COLOR : i < 12 ? NOT_IN_LEGEND : i < 1000 ? LEVEE : i < 1500 ? SEA : PADDY);
  assert.deepEqual([area.transparentPixels, area.unknownPixels, area.classifiedPixels, area.tiles], [5, 7, 3988, { ok: 6, absent: 0, unreachable: 0 }]);
  assert.deepEqual(Object.entries(area.classCounts).filter(([, n]) => n), [["河川・湖沼・海面", 500], ["田", 2500], ["堤防", 988]]);
  assert.deepEqual(area.shares, { items: [["田", 2500], ["河川・湖沼・海面", 500]], denominator: 3000, line: ["堤防"] });
  assert.deepEqual([area.shown, area.omittedCount], [[{ name: "田", percent: 83 }, { name: "河川・湖沼・海面", percent: 17 }], 0]);
  assert.equal(new Set(asked).size, asked.length);
  for (const { value } of given) assert.deepEqual(Object.keys(value.image), ["x", "y"], "読んだ絵を、写さずに渡す");
});

test("一帯: 0.5% ちょうどの区分は出し、足りない区分は省いて、数を言う", async () => {
  for (const [count, shown, omittedCount] of [[20, 2, 0], [19, 1, 1]]) {
    const { area } = await readArea((i) => i < count ? SEA : PADDY);
    assert.deepEqual([area.shown.length, area.omittedCount, area.minPercent], [shown, omittedCount, .5]);
  }
});

test("一帯: 数が同じ区分は、凡例の順に並べる", async () => {
  const { area } = await readArea((i) => i % 2 ? SEA : PADDY);
  assert.deepEqual(area.shares.items, [["河川・湖沼・海面", 2000], ["田", 2000]]);
});

for (const [name, options, tiles, keptCount, note] of [
  ["全部読めたら控える", {}, { ok: 6, absent: 0, unreachable: 0 }, 1, /^$/],
  ["地図が無い枚は、読めない枚と分け、控える", { replyTo: (x) => (x ? null : "notFound") }, { ok: 4, absent: 2, unreachable: 0 }, 1, /^$/],
  ["1 枚でも読めなければ、割合を出さないと言い、控えない", { replyTo: (x, y) => (x === 2 && y === 1 ? "serverError" : null) }, { ok: 5, absent: 0, unreachable: 1 }, 0, /一部を、うまく読み込めませんでした/],
  ["1 枚も無ければ、控えない", { replyTo: () => "notFound" }, { ok: 0, absent: 6, unreachable: 0 }, 0, /範囲の外です/],
  ["絵を画素にできなければ、黙らず「読み込めませんでした」と言い、控えない", { isUnreadable: true }, { ok: 0, absent: 0, unreachable: 6 }, 0, /うまく読み込めませんでした/],
]) test(`一帯: ${name}`, async () => {
  const { area, kept, note: actual } = await readArea(() => PADDY, options);
  assert.deepEqual([area.tiles, kept.length], [tiles, keptCount]);
  assert.match(actual, note);
  // 読めなかったわけは、読めなかったときだけ在る
  assert.equal(area.errorCode, tiles.unreachable ? options.replyTo ? "serverError" : "badResponse" : undefined);
  if (kept.length) assert.deepEqual(Object.keys(kept[0]).sort(), ["classCounts", "classifiedPixels", "tiles", "transparentPixels", "unknownPixels"]);
});

test("範囲で読む: 同じ 1 枚は、画素を 1 回だけ読み、同じ番号を渡す", async () => {
  const found = createAnswer({ value: {} }), at = (part) => ({ lon: longitude(58214 + part, 16), lat: latitude(25809 + part, 16) }), given = [];
  let readCount = 0;
  const { readWithin } = createGsiLandCover({ tilesUrl: "https://tiles.example/xyz", readImage: async () => found, readPixels: () => { readCount++; return new Uint8ClampedArray(262144); } });
  for (let i = 0; i < 2; i++) await readWithin({ northWest: at(.25), southEast: at(.75) }, { onMap: ({ value }) => given.push(value.classes) });
  assert.deepEqual([readCount, given.length, given[0] === given[1]], [1, 2, true]);
});
