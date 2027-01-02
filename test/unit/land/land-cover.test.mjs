// 明治期の地図の区分。画素の並びから、区分・地図・広さの割合を作る所。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { LAND_COVER, LEGEND, NO_CLASS, UNKNOWN_COLOR, classifyPixel, createLandCoverMap, landCoverAt, measureLandCover, restoreLandCover, visitPixels } from "../../../public/domain/land/land-cover.js";
import { composeHeadline } from "../../../public/text/headline.js";
import { findLandCoverName } from "../../../public/text/land-names.js";

const { paddy, openWater, wetland, levee, sandAndGravel } = LAND_COVER;
const pixelOf = (landCover) => landCover === NO_CLASS ? [0, 0, 0, 0] : landCover === UNKNOWN_COLOR ? [255, 0, 255, 255] : [landCover.color.red, landCover.color.green, landCover.color.blue, 255];
// 区分を並べた絵。_ は色が無い、? は凡例に無い色
const LETTERS = new Map([["_", NO_CLASS], ["?", UNKNOWN_COLOR], ["田", paddy], ["水", openWater], ["湿", wetland], ["堤", levee], ["砂", sandAndGravel]]);
const draw = (...rows) => createLandCoverMap(new Uint8ClampedArray(rows.flatMap((row) => [...row].flatMap((letter) => pixelOf(LETTERS.get(letter))))), rows[0].length);
const measure = (rows, size = { width: rows[0].length, height: rows.length }) => measureLandCover([{ map: draw(...rows), left: 0, top: 0 }], size);

test("画素 → 区分: 凡例の色は、その区分そのもの（===）になる", () => {
  for (const landCover of LEGEND) assert.equal(classifyPixel(pixelOf(landCover)), landCover, landCover.key);
});

for (const [name, rgba, expected] of [
  ["透明なら、何色でも「色が無い」", [251, 247, 176, 0], NO_CLASS],
  ["少しでも色が付いていれば読む", [251, 247, 176, 1], paddy],
  ["凡例のどれでもない色", [0, 0, 0, 255], UNKNOWN_COLOR],
  ["ずれが 60 ちょうどまでは読む", [144, 73, 71, 255], levee],
  ["60 を超えたら、いちばん近くても読まない", [144, 73, 72, 255], UNKNOWN_COLOR],
  ["2 つの間の色は、近いほう", [254, 214, 200, 255], sandAndGravel],
]) test(`画素 → 区分: ${name}`, () => assert.equal(classifyPixel(rgba), expected));

test("区分: 線は堤防だけ、昔の水面は openWater だけ。書き替えられない", () => {
  assert.deepEqual([LEGEND.filter(({ isLine }) => isLine), LEGEND.filter(({ isOpenWater }) => isOpenWater)], [[levee], [openWater]]);
  for (const landCover of LEGEND) assert.ok(Object.isFrozen(landCover) && Object.isFrozen(landCover.color), landCover.key);
});

test("区分: どれも displayKey を持つ。いまは、どれもまとめていないので key と同じ", () => {
  assert.deepEqual(LEGEND.map(({ displayKey }) => displayKey), Object.keys(LAND_COVER));
});

test("控えの字から戻すと、表の区分そのもの（===）になる。知らない字は null", () => {
  for (const landCover of LEGEND) assert.equal(restoreLandCover(JSON.parse(JSON.stringify(landCover)).key), landCover);
  for (const key of ["田", "toString", "noClass", undefined]) assert.equal(restoreLandCover(key), null, String(key));
});

test("控えの字から戻した区分でも、見出しの文が選べる", () => {
  const landform = createAnswer({ errorCode: "notFound" });
  for (const landCover of LEGEND.filter(({ isLine }) => !isLine)) {
    const { head } = composeHeadline({ landform, landCover: createAnswer({ value: restoreLandCover(JSON.parse(JSON.stringify(landCover)).key) }) });
    assert.equal(head, `ここは ${findLandCoverName(landCover.key)} でした`);
  }
});

test("1 枚の地図: どの画素も、置いた区分になる。外と、端数の在る所は例外", () => {
  const map = draw("田水_", "堤?湿");
  assert.deepEqual([map.width, map.height], [3, 2]);
  assert.deepEqual([0, 1].map((top) => [0, 1, 2].map((left) => landCoverAt(map, { left, top }).key)), [["paddy", "openWater", "noClass"], ["levee", "unknownColor", "wetland"]]);
  for (const outside of [{ left: 3, top: 0 }, { left: 0, top: 2 }, { left: -1, top: 1 }, { left: .5, top: 0 }, { left: 0, top: .5 }, { left: NaN, top: 0 }]) assert.throws(() => landCoverAt(map, outside), RangeError);
});

test("1 枚の地図: 同じ赤・緑・青でも、透明な画素は「色が無い」", () => {
  const map = createLandCoverMap(Uint8ClampedArray.of(251, 247, 176, 255, 251, 247, 176, 0, 251, 247, 176, 1), 3);
  assert.deepEqual([0, 1, 2].map((left) => landCoverAt(map, { left, top: 0 })), [paddy, NO_CLASS, paddy]);
});

test("画素をたどる: 求めた区分の画素だけを、左上から渡す。色の無い所と、凡例に無い色は聞かない", () => {
  const seen = [], questioned = new Set();
  visitPixels(draw("水田_", "?水堤"), (landCover) => { questioned.add(landCover); return landCover.isOpenWater; }, (left, top) => seen.push([left, top]));
  assert.deepEqual(seen, [[0, 0], [1, 1]]);
  assert.deepEqual([...questioned], [...LEGEND]);
});

test("広さ: 広い順に割合を出し、線・色の無い所・凡例に無い色は、割合に入れずに分けて数える", () => {
  assert.deepEqual(measure(["田田田水", "堤堤堤堤", "堤__?"]), {
    shares: [{ landCover: paddy, pixelCount: 3, ratio: .75 }, { landCover: openWater, pixelCount: 1, ratio: .25 }], largest: [paddy],
    lines: [{ landCover: levee, pixelCount: 5 }], pixelCount: 4, noClassCount: 2, unknownColorCount: 1, totalCount: 12,
  });
});

test("広さ: 同じ数なら、いちばん広い区分は両方。並びは凡例の順", () => {
  const { shares, largest } = measure(["田水湿田水"]);
  assert.deepEqual([largest, shares.map(({ landCover }) => landCover)], [[openWater, paddy], [openWater, paddy, wetland]]);
});

test("広さ: 面が無ければ、割合も、いちばん広い区分も空", () => {
  const { shares, largest, lines, pixelCount } = measure(["堤_?"]);
  assert.deepEqual([shares, largest, lines.length, pixelCount], [[], [], 1, 0]);
});

// 画素の左上の角が範囲に入る物だけを数える。地図を引いている途中は、ずれに端数が在る
const rows = ["田水湿", "水田田", "湿湿砂"], keys = [["paddy", "openWater", "wetland"], ["openWater", "paddy", "paddy"], ["wetland", "wetland", "sandAndGravel"]];
for (const [left, top, width, height] of [[0, 0, 3, 3], [-1, 0, 2, 2], [1, 2, 3, 3], [-.5, -1.25, 2, 2], [.5, .75, 2, 2], [3, 0, 3, 3], [-3, 0, 3, 3]]) test(`広さ: 範囲の中の画素だけを数える（左 ${left}・上 ${top}・${width}×${height}）`, () => {
  const expected = {};
  keys.forEach((row, y) => row.forEach((key, x) => { const [atX, atY] = [x + left, y + top]; if (atX >= 0 && atY >= 0 && atX < width && atY < height) expected[key] = (expected[key] ?? 0) + 1; }));
  const { shares } = measureLandCover([{ map: draw(...rows), left, top }], { width, height });
  assert.deepEqual(Object.fromEntries(shares.map(({ landCover, pixelCount }) => [landCover.key, pixelCount])), expected);
});

test("広さ: 何枚か並べたら、足す", () => {
  const { shares } = measureLandCover([{ map: draw("田田"), left: 0, top: 0 }, { map: draw("水田"), left: 2, top: 0 }], { width: 4, height: 1 });
  assert.deepEqual(shares.map(({ landCover, pixelCount }) => [landCover, pixelCount]), [[paddy, 3], [openWater, 1]]);
});
