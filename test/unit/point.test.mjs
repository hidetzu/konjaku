// 地球の上の 1 点（public/domain/point.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint } = loadScript("domain/point.js"), { createPoint, formatPoint, isSamePoint } = KonjakuPoint;
const TOYOSU = createPoint({ lon: 139.7967, lat: 35.6553 }), URAYASU = createPoint({ lon: 139.902, lat: 35.654 });

// 点の操作を増やす前に、点のことか、隔たり（displacement.js）か、使う側の決まりかを考える
test("外へ出すのは、点を作る・字にする・同じ点か、の 3 つだけ", () => {
  assert.deepEqual(Object.keys(KonjakuPoint), ["createPoint", "formatPoint", "isSamePoint"]);
});

test("点: 地球の端までは作れて、外は null", () => {
  for (const [lon, lat] of [[180, 90], [-180, -90], [0, 0], [139.7967, 35.6553]]) assert.deepEqual({ ...createPoint({ lon, lat }) }, { lon, lat });
  for (const [lon, lat] of [[180.000001, 0], [-180.000001, 0], [0, 90.000001], [0, -90.000001]]) assert.equal(createPoint({ lon, lat }), null, `${lon}, ${lat}`);
});

test("点: 経度と緯度を取り違えると、日本の場所では作れない", () => {
  assert.equal(createPoint({ lon: TOYOSU.lat, lat: TOYOSU.lon }), null);
});

test("点: 数でない物は null。字の数も、空も、0 と読まない", () => {
  for (const bad of [undefined, null, NaN, Infinity, -Infinity, "35", "", true, [35], {}]) {
    assert.equal(createPoint({ lon: 139, lat: bad }), null);
    assert.equal(createPoint({ lon: bad, lat: 35 }), null);
  }
  for (const bad of [{}, null, undefined, 139, "35,139"]) assert.equal(createPoint(bad), null);
  assert.equal(createPoint(), null);
});

test("点: 書き替えられず、もとの物にも、ほかの欄にもつながっていない", () => {
  const source = { lon: 139, lat: 35, name: "家" }, point = createPoint(source);
  source.lon = 0;
  assert.ok(Object.isFrozen(point));
  assert.throws(() => { "use strict"; point.lon = 0; }, { name: "TypeError" });
  assert.deepEqual({ ...point }, { lon: 139, lat: 35 });
});

test("字: 緯度が先、経度が後。小数はいつも 5 桁", () => {
  assert.equal(formatPoint(TOYOSU), "35.65530,139.79670");
  assert.equal(formatPoint({ lon: -151.2152967, lat: -33.8567844 }), "-33.85678,-151.21530");
  assert.equal(formatPoint({ lon: 180, lat: 0 }), "0.00000,180.00000");
});

test("字: 約 1m より近い点は同じ字になる。間が近くても、桁の境をまたげば別", () => {
  for (const [a, b, isSame] of [[139.796704, 139.796696, true], [139.796704, 139.796706, false], [139.7967, 139.79671, false]]) {
    assert.equal(formatPoint({ lon: a, lat: 35 }) === formatPoint({ lon: b, lat: 35 }), isSame, `経度 ${a} と ${b}`);
    assert.equal(formatPoint({ lon: 139, lat: a - 100 }) === formatPoint({ lon: 139, lat: b - 100 }), isSame, `緯度 ${a - 100} と ${b - 100}`);
  }
});

test("同じ点か: 経度も緯度も同じ数のときだけ。片方だけや、字にすると同じだけでは別", () => {
  assert.ok(isSamePoint(TOYOSU, createPoint({ ...TOYOSU })));
  for (const other of [{ ...TOYOSU, lon: 139.796700001 }, { ...TOYOSU, lat: 35.655300001 }, URAYASU]) assert.equal(isSamePoint(TOYOSU, other), false);
});
