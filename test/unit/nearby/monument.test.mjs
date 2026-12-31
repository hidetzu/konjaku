// 災害の碑を近い順に選ぶ計算。

import { test } from "node:test";
import assert from "node:assert/strict";
import { MONUMENT_RANGES, selectNearestMonuments } from "../../../public/domain/nearby/nearby.js";
import { distanceBetween, EARTH_RADIUS } from "../../../public/domain/point/displacement.js";

const HERE = { lon: 139.8, lat: 35.6 };
const degrees = (meters) => meters / EARTH_RADIUS * 180 / Math.PI;
const monumentAt = (meters, id = `${meters}m`) => ({ id, point: { lon: HERE.lon, lat: HERE.lat + degrees(meters) }, name: id });
const select = (distances, range) => Array.from(selectNearestMonuments(distances.map((meters) => monumentAt(meters)), HERE, range), ({ id }) => id);

test("探す範囲は、地図の「近く」が 500m、くわしく画面が 5km。どちらも 3 つまで", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(MONUMENT_RANGES)), { nearby: { radius: 500, limit: 3 }, detail: { radius: 5000, limit: 3 } });
});

test("範囲の境の内と外を分ける", () => {
  assert.deepEqual(select([499.9, 500.1], MONUMENT_RANGES.nearby), ["499.9m"]);
  assert.deepEqual(select([4999.9, 5000.1], MONUMENT_RANGES.detail), ["4999.9m"]);
  const edge = monumentAt(300);
  assert.equal(selectNearestMonuments([edge], HERE, { radius: distanceBetween(HERE, edge.point), limit: 3 }).length, 1, "端ちょうどは中");
});

test("近い順に 3 つまで。範囲に無ければ空", () => {
  assert.deepEqual(select([400, 20, 300, 10], MONUMENT_RANGES.nearby), ["10m", "20m", "300m"]);
  assert.deepEqual(select([600], MONUMENT_RANGES.nearby), []);
  assert.deepEqual(select([], MONUMENT_RANGES.nearby), []);
});

test("同じ所に碑が並んでいれば、データの順のまま", () => {
  const items = selectNearestMonuments([monumentAt(50, "先"), monumentAt(10), monumentAt(50, "後")], HERE, MONUMENT_RANGES.nearby);
  assert.deepEqual(Array.from(items, ({ id }) => id), ["10m", "先", "後"]);
});

test("碑の中身は書き替えず、そのまま渡す", () => {
  const monument = Object.freeze(monumentAt(120)), [item] = selectNearestMonuments([monument], HERE, MONUMENT_RANGES.nearby);
  assert.equal(item.kind, "monument");
  assert.equal(item.subject, monument);
  assert.equal(item.displacement.direction, "N");
  assert.ok(Math.abs(item.displacement.distance - 120) < .001);
});
