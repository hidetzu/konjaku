// 地図の上の四角い範囲（public/domain/bounds.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";
import { METERS_PER_DEGREE, shiftPlace } from "../map-math.mjs";

const { KonjakuBounds } = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js"]);
const { createBounds, createBoundsAround, containsPoint, clampPoint, distanceToEdge } = KonjakuBounds;
const at = (lon, lat) => ({ lon, lat }), plain = (value) => JSON.parse(JSON.stringify(value));
const BOX = createBounds(at(139, 36), at(140, 35));
const NOT_POINTS = [undefined, null, 139, "35,139", {}, at(139, NaN), at(NaN, 35), at(139, null), at("139", 35), at(181, 35), at(139, 91), [139, 35]];
const isNear = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} と ${expected}`);

// 決まった並びの、無作為に見える点。落ちたとき、同じ点でやり直せる
let seed = 20261231;
const random = (from, to) => { seed = seed * 48271 % 2147483647; return from + (to - from) * seed / 2147483647; };
const JAPAN = () => at(random(122, 154), random(20, 46));

test("外へ出すのは、作る 2 つと、点と比べる 3 つだけ", () => {
  assert.deepEqual(Object.keys(KonjakuBounds), ["createBounds", "createBoundsAround", "containsPoint", "clampPoint", "distanceToEdge"]);
});

test("作る: 2 つの点だけを持ち、書き替えられず、もとの物にも、ほかの欄にもつながっていない", () => {
  const corner = { ...at(139, 36), name: "角" }, bounds = createBounds(corner, at(140, 35));
  corner.lon = 0;
  assert.deepEqual(plain(bounds), { northWest: at(139, 36), southEast: at(140, 35) });
  for (const part of [bounds, bounds.northWest, bounds.southEast]) assert.ok(Object.isFrozen(part));
});

test("作る: 左上が右下より北で西でなければ null。広さの無い範囲も、経度 180 をまたぐ範囲も作らない", () => {
  for (const [label, a, b] of [["南北が逆", at(139, 35), at(140, 36)], ["東西が逆", at(140, 36), at(139, 35)], ["同じ点", at(139, 35), at(139, 35)],
    ["縦の線", at(139, 36), at(139, 35)], ["横の線", at(139, 35), at(140, 35)], ["経度 180 をまたぐ", at(179, 36), at(-179, 35)]]) assert.equal(createBounds(a, b), null, label);
  assert.ok(createBounds(at(-180, 90), at(180, -90)), "地球の全部は作れる");
});

test("作る: 点でない物では null", () => {
  for (const bad of NOT_POINTS) {
    assert.equal(createBounds(bad, at(140, 35)), null); assert.equal(createBounds(at(139, 36), bad), null);
    assert.equal(createBoundsAround(bad, { eastWest: 600, northSouth: 400 }), null);
  }
});

test("まわりに作る: 地点から東西と南北へ、頼んだ m だけ離れている。どの緯度でも広さが変わらない", () => {
  for (const lat of [-45, 0, 24.3, 35.6553, 45.5]) {
    const { northWest, southEast } = createBoundsAround(at(139.7967, lat), { eastWest: 600, northSouth: 400 });
    const [west, north] = shiftPlace(139.7967, lat, -600, 400), [east, south] = shiftPlace(139.7967, lat, 600, -400);
    for (const [actual, expected] of [[northWest.lon, west], [northWest.lat, north], [southEast.lon, east], [southEast.lat, south]]) isNear(actual, expected, 1e-10, `緯度 ${lat}`);
  }
});

test("まわりに作る: 地球の端や経度 180 をはみ出すときと、広さが 0・負・数でないときは null", () => {
  const size = { eastWest: 600, northSouth: 400 };
  for (const [lon, lat] of [[179.999, 35], [-179.999, 35], [180, 0], [139, 89.999], [139, -89.999], [139, 90]]) assert.equal(createBoundsAround(at(lon, lat), size), null, `${lon}, ${lat}`);
  assert.ok(createBoundsAround(at(179.99, 35), size));
  for (const bad of [0, -1, NaN, undefined, Infinity]) {
    assert.equal(createBoundsAround(at(139, 35), { ...size, eastWest: bad }), null); assert.equal(createBoundsAround(at(139, 35), { ...size, northSouth: bad }), null);
  }
});

test("中か: 端の上と角も中。端からわずかでも出れば外", () => {
  const tiny = 1e-9;
  for (const [lon, lat] of [[139.5, 35.5], [139, 35.5], [140, 35.5], [139.5, 36], [139.5, 35], [139, 36], [140, 35]]) assert.equal(containsPoint(BOX, at(lon, lat)), true, `${lon}, ${lat}`);
  for (const [lon, lat] of [[139 - tiny, 35.5], [140 + tiny, 35.5], [139.5, 36 + tiny], [139.5, 35 - tiny], [-140, 35.5], [35.5, 89]]) assert.equal(containsPoint(BOX, at(lon, lat)), false, `${lon}, ${lat}`);
});

test("収める: 中の点は同じ点のまま。外の点は、いちばん近い端か角へ", () => {
  for (const [lon, lat, x, y] of [[139.5, 35.5, 139.5, 35.5], [138, 35.5, 139, 35.5], [141, 35.5, 140, 35.5], [139.5, 37, 139.5, 36], [139.5, 34, 139.5, 35],
    [138, 37, 139, 36], [141, 34, 140, 35]]) assert.deepEqual(plain(clampPoint(BOX, at(lon, lat))), at(x, y));
});

test("端まで: 近いほうの端までの m。端の上と、外の点は 0", () => {
  const cos = Math.cos(35.5 * Math.PI / 180);
  isNear(distanceToEdge(BOX, at(139.001, 35.5)), 0.001 * METERS_PER_DEGREE * cos, 1e-4, "西"); isNear(distanceToEdge(BOX, at(139.999, 35.5)), 0.001 * METERS_PER_DEGREE * cos, 1e-4, "東");
  isNear(distanceToEdge(BOX, at(139.5, 35.999)), 0.001 * METERS_PER_DEGREE, 1e-4, "北"); isNear(distanceToEdge(BOX, at(139.5, 35.001)), 0.001 * METERS_PER_DEGREE, 1e-4, "南");
  for (const [lon, lat] of [[139, 35.5], [139.5, 36], [138.999, 35.5], [141, 37], [-139.5, 35.5]]) assert.equal(distanceToEdge(BOX, at(lon, lat)), 0, `${lon}, ${lat}`);
});

test("点と比べる 3 つは、点でない物を渡すと例外。「外」や 0m と読み違えない。範囲が null でも例外", () => {
  for (const compare of [containsPoint, clampPoint, distanceToEdge]) {
    for (const bad of NOT_POINTS) assert.throws(() => compare(BOX, bad), { name: "TypeError" });
    assert.throws(() => compare(null, at(139.5, 35.5)), { name: "TypeError" });
  }
});

test("どこで作っても: 真ん中の点を含み、収めた点は必ず中で、もう一度収めても動かない", () => {
  let inside = 0, outside = 0;
  for (let i = 0; i < 3000; i++) {
    const center = JAPAN(), size = { eastWest: random(1, 5000), northSouth: random(1, 5000) }, bounds = createBoundsAround(center, size);
    assert.ok(containsPoint(bounds, center)); assert.ok(containsPoint(bounds, bounds.northWest)); assert.ok(containsPoint(bounds, bounds.southEast));
    isNear(distanceToEdge(bounds, center), Math.min(size.eastWest, size.northSouth), 0.01, "真ん中から端まで");
    const [lon, lat] = shiftPlace(center.lon, center.lat, random(-4000, 4000), random(-4000, 4000)), other = at(lon, lat);
    const isInside = containsPoint(bounds, other), clamped = clampPoint(bounds, other);
    assert.ok(containsPoint(bounds, clamped)); assert.deepEqual(plain(clampPoint(bounds, clamped)), plain(clamped));
    assert.equal(clamped.lon === other.lon && clamped.lat === other.lat, isInside, "動かないのは、中の点だけ");
    assert.equal(distanceToEdge(bounds, other) > 0, isInside);
    if (!isInside) assert.equal(distanceToEdge(bounds, clamped), 0, "外から収めた点は、端の上");
    isInside ? inside++ : outside++;
  }
  assert.ok(inside > 300 && outside > 300, `中と外の両方を通っていない: ${inside}・${outside}`);
});
