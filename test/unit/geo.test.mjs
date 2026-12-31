// 位置の計算（public/geo.js）。緯度経度と地図の上の位置。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { 位置, 経度, 緯度, タイル幅m } = loadScript(["domain/displacement.js", "geo.js"]).KonjakuGeo, { distanceBetween } = loadScript("domain/displacement.js").KonjakuDisplacement;
const 近い = (a, b, 差, 訳) => assert.ok(Math.abs(a - b) <= 差, `${訳 ?? ""} ${a} と ${b}`);

test("門前仲町は、いつも同じタイルに入る", () => {
  const p = 位置({ lon: 139.7965, lat: 35.6717 }, 16);
  assert.deepEqual([Math.floor(p.x), Math.floor(p.y)], [58217, 25808]);
});

test("世界の端は、地図の端になる（経度 180 度、緯度 約 85.05 度）", () => {
  assert.deepEqual([-180, 0, 180].map((lon) => ({ ...位置({ lon, lat: 0 }, 3) })), [{ x: 0, y: 4 }, { x: 4, y: 4 }, { x: 8, y: 4 }]);
  近い(位置({ lon: 0, lat: 85.0511287798066 }, 3).y, 0, 1e-9); 近い(位置({ lon: 0, lat: -85.0511287798066 }, 3).y, 8, 1e-9);
});

test("行って戻ると、元の場所に戻る（日付変更線のそばと、高い緯度も）", () => {
  for (const lon of [-180, -179.9999, 0, 122.93, 153.98, 179.9999]) for (const lat of [-85, -35, 0, 20.42, 35.6717, 45.55, 85]) for (const z of [0, 13, 16, 18]) {
    const p = 位置({ lon, lat }, z);
    近い(経度(p.x, z), lon, 1e-9, "経度"); 近い(緯度(p.y, z), lat, 1e-9, "緯度");
  }
});

test("段が 1 つ上がると、位置は 2 倍、タイル 1 枚の幅は半分になる", () => {
  const a = 位置({ lon: 139.7965, lat: 35.6717 }, 13), b = 位置({ lon: 139.7965, lat: 35.6717 }, 14);
  近い(b.x, a.x * 2, 1e-9); 近い(b.y, a.y * 2, 1e-9);
  近い(タイル幅m(35.6717, 14), タイル幅m(35.6717, 13) / 2, 1e-9);
});

test("距離（domain/displacement.js）も、タイルと同じ大きさの地球で測る（赤道の 1 度は、タイルの幅と同じ）", () => {
  近い(distanceBetween({ lon: 0, lat: 0 }, { lon: 1, lat: 0 }), タイル幅m(0, 0) / 360, 1e-6);
});

test("点でない物の位置は、例外にする。前の呼び方の数でも、NaN のタイルを頼まない", () => {
  for (const wrong of [139.7965, {}, { lon: 139.7965 }, { lon: NaN, lat: 35 }, { lon: "139.7965", lat: "35.6717" }])
    assert.throws(() => 位置(wrong, 16), { name: "TypeError" });
});
