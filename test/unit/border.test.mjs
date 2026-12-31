// 足元の区分が、どこで別の区分に変わるか（public/border.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuDisplacement, KonjakuGeo } = loadScript(["domain/point.js", "domain/displacement.js", "geo.js"]);
const { 境目 } = loadScript("border.js", { KonjakuPoint, KonjakuDisplacement, KonjakuGeo }).KonjakuBorder;

// 赤道の上に、東西に並ぶ面。経度 0.001 度が 111m
const 面 = (code, 西, 東) => ({ properties: { code }, geometry: { type: "Polygon", coordinates: [[[西, -1], [東, -1], [東, 1], [西, 1], [西, -1]]] } });

test("境目までの距離と、向きと、向こうの区分を返す", () => {
  const r = 境目([面("A", -1, 0.001), 面("B", 0.001, 1)], { lon: 0, lat: 0 });
  assert.deepEqual([r.state, r.m, r.方角, r.code, r.toCode], ["ok", 111, "E", "A", "B"]);
});

test("同じ区分の継ぎ目と、名前が同じ区分は、境目にしない", () => {
  const 列 = [面("A", -1, 0.001), 面("A", 0.001, 0.002), 面("B", 0.002, 0.003), 面("C", 0.003, 1)];
  assert.equal(境目(列, { lon: 0, lat: 0 }).m, 223);
  assert.equal(境目(列, { lon: 0, lat: 0 }, { 名前: { A: "台地", B: "台地", C: "低地" } }).m, 334);
});

test("読み込んだ範囲に無いことを、境目が無いとは言わない", () => {
  assert.equal(境目([面("A", -1, 1)], { lon: 0, lat: 0 }, { 見えている範囲m: 300 }).state, "見えない");
  assert.equal(境目([面("A", -1, 0.004), 面("B", 0.004, 1)], { lon: 0, lat: 0 }, { 見えている範囲m: 300 }).state, "見えない");
});
