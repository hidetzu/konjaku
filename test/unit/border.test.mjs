// 足元の区分が、どこで別の区分に変わるか（public/domain/nearby/border.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuDisplacement, KonjakuGeo } = loadScript(["domain/point.js", "domain/displacement.js", "domain/geo.js"]);
const { border } = loadScript("domain/nearby/border.js", { KonjakuPoint, KonjakuDisplacement, KonjakuGeo }).KonjakuBorder;

// 赤道の上に、東西に並ぶ面。経度 0.001 度が 111m
const polygon = (code, west, east) => ({ properties: { code }, geometry: { type: "Polygon", coordinates: [[[west, -1], [east, -1], [east, 1], [west, 1], [west, -1]]] } });

test("境目までの距離と、向きと、向こうの区分を返す", () => {
  const r = border([polygon("A", -1, 0.001), polygon("B", 0.001, 1)], { lon: 0, lat: 0 });
  assert.deepEqual([r.state, r.m, r.bearing, r.code, r.toCode], ["ok", 111, "E", "A", "B"]);
});

test("同じ区分の継ぎ目と、名前が同じ区分は、境目にしない", () => {
  const listItems = [polygon("A", -1, 0.001), polygon("A", 0.001, 0.002), polygon("B", 0.002, 0.003), polygon("C", 0.003, 1)];
  assert.equal(border(listItems, { lon: 0, lat: 0 }).m, 223);
  assert.equal(border(listItems, { lon: 0, lat: 0 }, { classNames: { A: "台地", B: "台地", C: "低地" } }).m, 334);
});

test("読み込んだ範囲に無いことを、境目が無いとは言わない", () => {
  assert.equal(border([polygon("A", -1, 1)], { lon: 0, lat: 0 }, { visibleRangeM: 300 }).state, "見えない");
  assert.equal(border([polygon("A", -1, 0.004), polygon("B", 0.004, 1)], { lon: 0, lat: 0 }, { visibleRangeM: 300 }).state, "見えない");
});
