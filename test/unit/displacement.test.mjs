// 点 A から点 B への隔たり（public/domain/displacement.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuDisplacement } = loadScript("domain/displacement.js"), { distanceBetween, directionBetween } = KonjakuDisplacement;
const TOYOSU = { lon: 139.7967, lat: 35.6553 }, URAYASU = { lon: 139.902, lat: 35.654 };
const isNear = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} と ${expected}`);

test("外へ出すのは、地球の半径と、距離と、方角だけ。角度は出さない", () => {
  assert.deepEqual(Object.keys(KonjakuDisplacement), ["EARTH_RADIUS", "distanceBetween", "directionBetween"]);
});

test("距離: 同じ点は 0。向きによらない。豊洲から浦安まで約 9.5km", () => {
  assert.equal(distanceBetween(TOYOSU, TOYOSU), 0);
  assert.equal(distanceBetween(TOYOSU, URAYASU), distanceBetween(URAYASU, TOYOSU));
  isNear(distanceBetween(TOYOSU, URAYASU), 9525, 5);
});

test("距離: 赤道の 1 度と、経線の 1 度は同じ。北緯 60 度の経度 1 度は、その半分", () => {
  const degree = 2 * Math.PI * 6378137 / 360, from = (lon, lat, east, north) => distanceBetween({ lon, lat }, { lon: lon + east, lat: lat + north });
  isNear(from(0, 0, 1, 0), degree, 1e-6);
  isNear(from(139, 35, 0, 1), degree, 1e-6);
  isNear(from(139, 60, 1, 0), degree / 2, 3);
});

test("距離: 日付変更線と極をまたいでも、短いほうを測る。地球の裏側は半周", () => {
  isNear(distanceBetween({ lon: 179.999, lat: 35 }, { lon: -179.999, lat: 35 }), distanceBetween({ lon: 0, lat: 35 }, { lon: 0.002, lat: 35 }), 1e-6);
  isNear(distanceBetween({ lon: 0, lat: 89.999 }, { lon: 180, lat: 89.999 }), distanceBetween({ lon: 0, lat: 89.998 }, { lon: 0, lat: 90 }), 1e-3);
  isNear(distanceBetween({ lon: 0, lat: 0 }, { lon: 180, lat: 0 }), Math.PI * 6378137, 1e-6);
});

test("距離: 前の呼び方で、数や、空を渡すと例外", () => {
  for (const [a, b] of [[139.7967, 35.6553], [TOYOSU, 139.902], [139.7967, URAYASU], [{}, URAYASU], [{ lon: 139 }, URAYASU]])
    assert.throws(() => distanceBetween(a, b), { name: "TypeError" });
});

test("距離: 端末の控えが読める行とみなす、字の数や null の行では、例外にしない", () => {
  assert.equal(distanceBetween(TOYOSU, { lon: "139.7967", lat: "35.6553" }), 0);
  assert.ok(Number.isFinite(distanceBetween(TOYOSU, { lon: null, lat: "" })));
});

test("距離: 桁の外れた数では、例外にせず、近いとも言わない", () => {
  assert.equal(distanceBetween({ lon: 1e308, lat: 1e308 }, TOYOSU) <= 50, false);
});

// 地図の画素（拡大の段 16）で、deg の向きへ px だけ離れた点。北が 0、東回り。画面で見える向きそのもの
const SCALE = 2 ** 16 * 256 / (2 * Math.PI), RADIAN = Math.PI / 180;
const seenAt = ({ lon, lat }, deg, px) => ({ lon: lon + px * Math.sin(deg * RADIAN) / SCALE / RADIAN,
  lat: Math.atan(Math.sinh(Math.asinh(Math.tan(lat * RADIAN)) + px * Math.cos(deg * RADIAN) / SCALE)) / RADIAN });

test("方角: 8 つの境のどちら側でも、地図で見える向きのほうを答える（沖縄・豊洲・稚内。50m ほどから 5km ほどまで）", () => {
  const keys = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  for (const from of [{ lon: 127.68, lat: 26.21 }, TOYOSU, { lon: 141.67, lat: 45.42 }]) for (const px of [30, 300, 3000]) keys.forEach((key, i) => {
    const edge = i * 45 + 22.5;
    assert.equal(directionBetween(from, seenAt(from, i * 45, px)), key);
    assert.equal(directionBetween(from, seenAt(from, edge - 1e-4, px)), key, `${edge} 度の手前`);
    assert.equal(directionBetween(from, seenAt(from, edge + 1e-4, px)), keys[(i + 1) % 8], `${edge} 度の先`);
  });
});

test("方角: 同じ点は null。点でない物は例外", () => {
  assert.equal(directionBetween(TOYOSU, { ...TOYOSU }), null);
  for (const [a, b] of [[139.7967, 35.6553], [TOYOSU, 139.902], [139.7967, URAYASU], [{}, URAYASU], [{ lon: 139 }, URAYASU]])
    assert.throws(() => directionBetween(a, b), { name: "TypeError" });
});
