// 近くを通る散歩道と、いまの番号を決める計算。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "../lib.mjs";

const { KonjakuNearby, KonjakuDisplacement } = loadScript(["domain/point/point.js", "domain/point/displacement.js", "domain/point/bounds.js", "domain/nearby/nearby.js"]);
const { WALK_BOUNDS, isNearAnyWalk, findNearbyWalk } = KonjakuNearby;

const HERE = { lon: 139.8, lat: 35.6 };
const north = (meters) => ({ lon: HERE.lon, lat: HERE.lat + meters / KonjakuDisplacement.EARTH_RADIUS * 180 / Math.PI });
const walkOf = (id, ...distances) => ({ id, name: id, landmarks: distances.map((meters, i) => ({ id: `${id}${i + 1}`, number: i + 1, name: `${meters}m`, point: north(meters) })) });
const { walks } = JSON.parse(readFileSync(new URL("../../../public/data/walk.json", import.meta.url), "utf8"));

test("持っている範囲は、データの目印の全部を、小数 4 桁で外側へ丸めて囲んだ物と同じ", () => {
  const round = (value, step) => step(value * 1e4) / 1e4;
  const expected = Object.fromEntries(walks.map(({ id, stops }) => {
    const lons = stops.map(({ lon }) => lon), lats = stops.map(({ lat }) => lat);
    return [id, { northWest: { lon: round(Math.min(...lons), Math.floor), lat: round(Math.max(...lats), Math.ceil) },
      southEast: { lon: round(Math.max(...lons), Math.ceil), lat: round(Math.min(...lats), Math.floor) } }];
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(WALK_BOUNDS)), expected);
});

test("道の範囲の中と、500m までは近い。その外は遠い", () => {
  const { northWest, southEast } = WALK_BOUNDS.fukagawa, lon = (northWest.lon + southEast.lon) / 2;
  const above = (meters) => ({ lon, lat: northWest.lat + meters / KonjakuDisplacement.EARTH_RADIUS * 180 / Math.PI });
  assert.equal(isNearAnyWalk(above(-100)), true);
  assert.equal(isNearAnyWalk(above(499.9)), true);
  assert.equal(isNearAnyWalk(above(500.1)), false);
  assert.equal(isNearAnyWalk({ lon: 136.65, lat: 36.56 }), true);
  assert.equal(isNearAnyWalk(HERE), false);
});

test("目印がいちばん近い道を選ぶ。データの順では選ばない", () => {
  const found = findNearbyWalk([walkOf("遠い道", 300, 400), walkOf("近い道", 450, 120)], HERE);
  assert.equal(found.walk.id, "近い道");
  assert.equal(found.nearest.number, 2);
  assert.equal(found.displacement.direction, "N");
  assert.ok(Math.abs(found.displacement.distance - 120) < .001);
  assert.equal(found.currentNumber, null);
});

test("目印が 500m までに無ければ、道は無い", () => {
  assert.equal(findNearbyWalk([walkOf("道", 499.9)], HERE).walk.id, "道");
  assert.equal(findNearbyWalk([walkOf("道", 500.1)], HERE), null);
  assert.equal(findNearbyWalk([], HERE), null);
});

test("目印そのものに居れば、その番号。5 桁で同じ所までを、そのものとする", () => {
  const walk = walkOf("道", 200, 0, 300);
  assert.equal(findNearbyWalk([walk], HERE).currentNumber, 2);
  assert.equal(findNearbyWalk([walk], { lon: 139.800004, lat: 35.600004 }).currentNumber, 2);
  assert.equal(findNearbyWalk([walk], { lon: 139.80001, lat: 35.6 }).currentNumber, null);
});
