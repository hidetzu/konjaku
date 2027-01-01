// いちばん近い昔の水面と、その字。どの区分を水面と数えるかは、本物の区分の決まりで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { LAND_COVER, LEGEND, createLandCoverMap } from "../../public/domain/land/land-cover.js";
import { findNearestWater } from "../../public/domain/land/nearest-water.js";
import * as KonjakuDisplacement from "../../public/domain/point/displacement.js";
import * as KonjakuGeo from "../../public/domain/point/geo.js";
import { oldWaterLine } from "../../public/text/answer.js";

const OPEN_WATER = LAND_COVER.openWater;
// 3 × 3 枚（番号 10〜12）。真ん中の 1 枚の真ん中に居る。points は [東へ, 南へ, 区分]
const here = { x: 11 * 256 + 128.5, y: 11 * 256 + 128.5 };
const makeArea = (points, more = {}) => {
  const pixels = new Map();
  for (let x = 10; x <= 12; x++) for (let y = 10; y <= 12; y++) pixels.set(`${x},${y}`, new Uint8ClampedArray(65536 * 4));
  for (const [e, s, { color }] of points) { const X = 11 * 256 + 128 + e, Y = 11 * 256 + 128 + s;
    pixels.get(`${Math.floor(X / 256)},${Math.floor(Y / 256)}`).set([color.red, color.green, color.blue, 255], ((Y % 256) * 256 + X % 256) * 4); }
  return { x0: 10, y0: 10, x1: 12, y1: 12, tiles: new Map([...pixels].map(([key, rgba]) => [key, createLandCoverMap(rgba, 256)])), hasUnread: false, ...more };
};
const pointAt = ({ x, y }) => ({ lon: KonjakuGeo.longitude(x / 256, 16), lat: KonjakuGeo.latitude(y / 256, 16) });
const findRounded = (r) => { const v = findNearestWater(here, r); return v && { px: Math.round(v.px), east: v.x - here.x, south: v.y - here.y }; };

test("昔の水面: いちばん近い画素までの距離と、その画素の場所", () => {
  assert.deepEqual(findRounded(makeArea([[50, 0, OPEN_WATER], [0, 60, OPEN_WATER]])), { px: 50, east: 50, south: 0 });
  assert.deepEqual(findRounded(makeArea([[0, -40, OPEN_WATER]])), { px: 40, east: 0, south: -40 });
  assert.deepEqual(findRounded(makeArea([[-30, 30, OPEN_WATER]])), { px: 42, east: -30, south: 30 });
  assert.deepEqual(findRounded(makeArea([[-200, 0, OPEN_WATER]])), { px: 200, east: -200, south: 0 });   // となりの 1 枚
});

test("昔の水面: 見つけた画素を経緯度に戻すと、方角は、地図で見える向きになる", () => {
  for (const [east, south, key] of [[0, -40, "N"], [40, -40, "NE"], [50, 0, "E"], [0, 60, "S"], [-30, 30, "SW"], [-200, 0, "W"]])
    assert.equal(KonjakuDisplacement.directionBetween(pointAt(here), pointAt(findNearestWater(here, makeArea([[east, south, OPEN_WATER]])))), key);
});

test("昔の水面: 水面と数えるのは「河川・湖沼・海面」だけ", () => {
  for (const landCover of LEGEND) if (landCover !== OPEN_WATER) assert.equal(findRounded(makeArea([[20, 0, landCover]])), null, landCover.key);
});

test("昔の水面: 言えないときは黙る（無い、読めないタイルがある、読んだ端より遠い、範囲の外）", () => {
  assert.equal(findRounded(makeArea([])), null);
  assert.equal(findRounded(makeArea([[5, 0, OPEN_WATER]], { hasUnread: true })), null);
  // 端までは 384px。斜めの隅は、範囲の中でも端より遠い。その間に、読んでいない所が在る
  assert.deepEqual(findRounded(makeArea([[380, 0, OPEN_WATER]])), { px: 380, east: 380, south: 0 });
  assert.equal(findRounded(makeArea([[300, 300, OPEN_WATER]])), null);
  assert.equal(findNearestWater({ x: 5, y: 5 }, makeArea([[0, 0, OPEN_WATER]])), null);
});

test("昔の水面: 真ん中に居ないときは、いちばん近い端で決まる。四方のどの端でも、端までの 30px より遠い水面は言わない", () => {
  for (const [name, east, south] of [["西", -354, 0], ["東", 353, 0], ["北", 0, -354], ["南", 0, 353]]) {
    const point = { x: here.x + east, y: here.y + south }, inward = (px) => [east - Math.sign(east) * px, south - Math.sign(south) * px, OPEN_WATER];
    assert.equal(findNearestWater(point, makeArea([inward(20)]))?.px, 20, `${name}の端のそば、20px 先`);
    assert.equal(findNearestWater(point, makeArea([inward(40)])), null, `${name}の端のそば、40px 先`);
  }
});

test("昔の水面: 資料に無いタイルは、水面が無いのと同じに飛ばす", () => {
  const r = makeArea([[50, 0, OPEN_WATER]]); r.tiles.delete("10,11");
  assert.deepEqual(findRounded(r), { px: 50, east: 50, south: 0 });
});

test("昔の水面の字: すぐそばと、10m ごとの距離", () => {
  assert.equal(oldWaterLine({ bearing: "E", m: 4 }), "すぐそばに、明治期の水面があります");
  assert.equal(oldWaterLine({ bearing: "E", m: 118 }), "東へ 120mに、明治期の水面があります");
});
