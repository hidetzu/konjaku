// 検査が答え合わせに使う地図の計算（test/map-math.mjs）。外の文書に載っている値と突き合わせる。
//   ここの値は、計算して書かない。文書から写す。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EARTH_RADIUS_M, METERS_PER_DEGREE, tilePosition, tileNumber, placeAt, metersPerPixel, shiftPlace } from "../map-math.mjs";
import { loadScript } from "./lib.mjs";

const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} と ${b}`);

// https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames
const TILES = [
  ["渋谷のハチ公", 139.7006793, 35.6590699, 18, [232798, 103246]],
  ["ブランデンブルク門", 13.37771496361961, 52.51628011262304, 17, [70406, 42987]],
  ["ロンドン", 0.02435, 51.51202, 17, [65544, 43582]],
];
// 原点から東・北への m。https://epsg.io/1024-method と https://proj.org/en/stable/operations/projections/webmerc.html
const METERS = [
  ["EPSG の例", -(100 + 20 / 60), 24 + 22 / 60 + 54.433 / 3600, -11169055.58, 2800000.00],
  ["EPSG の、戻す例", -(100 + 20 / 60), 24 + 27 / 60 + 48.889 / 3600, -11169055.58, 2810000.00],
  ["PROJ の例", 2, 49, 222638.98, 6274861.39],
];

test("タイルの番号が、公開の文書の例と合う", () => {
  for (const [name, lon, lat, z, tile] of TILES) assert.deepEqual(tileNumber(lon, lat, z), tile, name);
});

test("経緯度と、原点からの m の行き来が、公開の文書の例と合う", () => {
  const around = 2 * Math.PI * EARTH_RADIUS_M;
  for (const [name, lon, lat, east, north] of METERS) {
    const [x, y] = tilePosition(lon, lat, 0);
    near((x - 0.5) * around, east, 0.02, `${name} 東`); near((0.5 - y) * around, north, 0.02, `${name} 北`);
    const [backLon, backLat] = placeAt(0.5 + east / around, 0.5 - north / around, 0);
    near(backLon, lon, 2e-7, `${name} 経度`); near(backLat, lat, 2e-7, `${name} 緯度`);
  }
});

test("1 画素の広さと、m でずらした所が、文書の値と合う", () => {
  near(metersPerPixel(0, 0), 156543.03, 0.01, "段 0 の 1 画素");   // 上の OpenStreetMap の文書
  near(METERS_PER_DEGREE * 2, 222638.98, 0.01, "2 度");              // 上の PROJ の例。赤道では、東西も同じ
  const [lon, lat] = shiftPlace(0, 60, 1000, -1000);                 // 緯度 60 度では、経度 1 度の長さが半分
  near(lon, 2000 / METERS_PER_DEGREE, 1e-9, "東へ"); near(60 - lat, 1000 / METERS_PER_DEGREE, 1e-9, "南へ");
});

test("public/domain/geo.js も、同じ文書の例と合う", () => {
  const { position, longitude, latitude, radius } = loadScript(["domain/displacement.js", "domain/geo.js"]).KonjakuGeo;
  assert.equal(radius, EARTH_RADIUS_M);
  for (const [name, lon, lat, z, tile] of TILES) {
    const p = position({ lon, lat }, z);
    assert.deepEqual([Math.floor(p.x), Math.floor(p.y)], tile, name);
    near(longitude(p.x, z), lon, 1e-9, `${name} 経度`); near(latitude(p.y, z), lat, 1e-9, `${name} 緯度`);
  }
});
