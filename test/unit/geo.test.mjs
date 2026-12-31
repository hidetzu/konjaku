// 位置の計算。緯度経度と地図の上の位置。

import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceBetween } from "../../public/domain/point/displacement.js";
import { latitude, longitude, pixelCenters, position, tilesWithin, tileWidthM } from "../../public/domain/point/geo.js";

const isNear = (a, b, difference, reasonText) => assert.ok(Math.abs(a - b) <= difference, `${reasonText ?? ""} ${a} と ${b}`);

test("門前仲町は、いつも同じタイルに入る", () => {
  const p = position({ lon: 139.7965, lat: 35.6717 }, 16);
  assert.deepEqual([Math.floor(p.x), Math.floor(p.y)], [58217, 25808]);
});

test("世界の端は、地図の端になる（経度 180 度、緯度 約 85.05 度）", () => {
  assert.deepEqual([-180, 0, 180].map((lon) => ({ ...position({ lon, lat: 0 }, 3) })), [{ x: 0, y: 4 }, { x: 4, y: 4 }, { x: 8, y: 4 }]);
  isNear(position({ lon: 0, lat: 85.0511287798066 }, 3).y, 0, 1e-9); isNear(position({ lon: 0, lat: -85.0511287798066 }, 3).y, 8, 1e-9);
});

test("行って戻ると、元の場所に戻る（日付変更線のそばと、高い緯度も）", () => {
  for (const lon of [-180, -179.9999, 0, 122.93, 153.98, 179.9999]) for (const lat of [-85, -35, 0, 20.42, 35.6717, 45.55, 85]) for (const z of [0, 13, 16, 18]) {
    const p = position({ lon, lat }, z);
    isNear(longitude(p.x, z), lon, 1e-9, "経度"); isNear(latitude(p.y, z), lat, 1e-9, "緯度");
  }
});

test("範囲の端がタイルの境に重なったら、手前の枚を入れない", () => {
  // 地図の画素で決めた範囲を、画面と同じに緯度経度にしてから渡す。この境は、緯度を通すと、わずかに手前へずれる
  const at = (left, top) => ({ lon: longitude(left / 256, 16), lat: latitude(top / 256, 16) });
  const tiles = tilesWithin({ northWest: at(14887424, 6130432), southEast: at(14887424 + 1363, 6130432 + 721) }, 16);
  assert.deepEqual([tiles.length, { ...tiles[0] }, { ...tiles.at(-1) }], [18, { x: 58154, y: 23947 }, { x: 58159, y: 23949 }]);
});

test("段が 1 つ上がると、位置は 2 倍、タイル 1 枚の幅は半分になる", () => {
  const a = position({ lon: 139.7965, lat: 35.6717 }, 13), b = position({ lon: 139.7965, lat: 35.6717 }, 14);
  isNear(b.x, a.x * 2, 1e-9); isNear(b.y, a.y * 2, 1e-9);
  isNear(tileWidthM(35.6717, 14), tileWidthM(35.6717, 13) / 2, 1e-9);
});

test("距離（domain/point/displacement.js）も、タイルと同じ大きさの地球で測る（赤道の 1 度は、タイルの幅と同じ）", () => {
  isNear(distanceBetween({ lon: 0, lat: 0 }, { lon: 1, lat: 0 }), tileWidthM(0, 0) / 360, 1e-6);
});

test("点でない物の位置は、例外にする。前の呼び方の数でも、NaN のタイルを頼まない", () => {
  for (const wrong of [139.7965, {}, { lon: 139.7965 }, { lon: NaN, lat: 35 }, { lon: "139.7965", lat: "35.6717" }])
    assert.throws(() => position(wrong, 16), { name: "TypeError" });
});

test("タイル 1 枚の幅は、緯度の cos 倍に縮む。段 16 の 1 枚は、赤道で 611.496m（40,075,016.686m ÷ 65,536）、24 度・35 度・45 度では手計算の値", () => {
  for (const [lat, expected] of [[0, 611.4962], [24, 558.6295], [35, 500.9084], [45, 432.3932], [-35, 500.9084]]) isNear(tileWidthM(lat, 16), expected, 1e-3, `緯度 ${lat}`);
});

test("画素の範囲から: 左上と右下の画素の、どちらも真ん中を返す（段 0 は、地球の全部が 256 × 256 の画素。経度 90 度が 64 画素）", () => {
  const { northWest, southEast } = pixelCenters({ left: 64, top: 127, width: 128, height: 2 }, 0);
  assert.deepEqual([northWest.lon, southEast.lon], [-89.296875, 89.296875]);
  isNear(northWest.lat, 0.70310735, 1e-7, "赤道のすぐ北の画素"); isNear(southEast.lat, -0.70310735, 1e-7, "赤道のすぐ南の画素");
});
