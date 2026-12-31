// 小さい地図に入れる場所と、番号をずらす向き（public/domain/nearby/map-range.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuGeo } = loadScript(["domain/displacement.js", "domain/geo.js"]);
const { fitPlaces, placeNumbers } = loadScript("domain/nearby/map-range.js", { KonjakuGeo }).KonjakuNearMap;
const plain = (value) => JSON.parse(JSON.stringify(value));   // 別の器の配列を、こちらの配列にする

// 選んだ場所から、右へ dx・下へ dy 画素の点。画素の真ん中に置き、端数で隣の画素にしない
const zoom = 16, view = { zoom, width: 480, height: 360, margin: 24 };
const hereX = 58217 * 256 + 100, hereY = 25808 * 256 + 100;
const at = (dx, dy) => ({ lon: KonjakuGeo.longitude((hereX + dx + 0.5) / 256, zoom), lat: KonjakuGeo.latitude((hereY + dy + 0.5) / 256, zoom) });
const fit = (...offsets) => plain(fitPlaces(at(0, 0), offsets.map((p) => p && at(...p)), view));
const indexes = (result) => result.inside.map((x) => x.index);

test("何も無くても、選んだ場所は真ん中に置く", () => {
  assert.deepEqual(fit(), { inside: [], outside: [], x0: hereX - 240, y0: hereY - 180, here: { left: 50, top: 50 } });
});

test("余白を除いた幅と高さに、ちょうど入るものは入れ、1 画素越えるものは外す", () => {
  for (const [on, over] of [[[432, 0], [433, 0]], [[-432, 0], [-433, 0]], [[0, 312], [0, 313]], [[0, -312], [0, -313]]]) {
    assert.deepEqual(indexes(fit(on)), [0], String(on));
    assert.deepEqual(fit(over).outside, [0], String(over));
  }
});

test("片側へ遠いときは、余白が残るところまで寄せる。選んだ場所も入ったまま", () => {
  const right = fit([432, 0]);
  assert.deepEqual([right.here.left, right.inside[0].left], [5, 95]);
  const up = fit([0, -312]);
  assert.ok(Math.abs(up.here.top - (360 - 24) / 360 * 100) < 1e-9 && Math.abs(up.inside[0].top - 24 / 360 * 100) < 1e-9);
  assert.equal(fit([100, 0]).here.left, 50, "寄せなくても入るときは、真ん中のまま");
});

test("先に来たものを優先し、入らないものを飛ばして、後ろの入るものは入れる", () => {
  const result = fit([300, 0], [-300, 0], [100, 50]);
  assert.deepEqual([indexes(result), result.outside], [[0, 2], [1]]);
});

test("全部遠いとき、場所の分からないものは、外す", () => {
  const result = fit([2000, 0], null, [0, -2000]);
  assert.deepEqual([indexes(result), result.outside, result.here], [[], [0, 1, 2], { left: 50, top: 50 }]);
});

const size = { gap: 1.5, labelSize: 1.75, rem: 20 };   // ずらす長さ 30px、番号の幅 35px
const place = (...spots) => plain(placeNumbers(spots, [100, 100], size));

test("選んだ場所から離れた番号は動かさない。境ちょうども動かさない", () => {
  assert.deepEqual(place([130, 100], [100, 200]), [null, null]);
  assert.deepEqual(place([129, 100]), [[1, 0]]);
});

test("近い番号は外へずらす。選んだ場所の真上に在るときは、上へ", () => {
  assert.deepEqual(place([100, 90]), [[0, -1]]);
  assert.deepEqual(place([103, 104]), [[0.6, 0.8]]);
  assert.deepEqual(place([100, 100]), [[0, -1]]);
});

test("外に別の番号が在るときは、左右の空いたほうへずらす", () => {
  assert.deepEqual(place([110, 100], [140, 100]), [[0, 1], null]);
  assert.deepEqual(place([110, 100], [140, 100], [110, 135]), [[0, -1], null, null]);
});

test("同じ所に 2 つ在っても、ずらした先は重ならない", () => {
  const spots = [[105, 100], [105, 100]], directions = place(...spots);
  const [a, b] = spots.map(([x, y], i) => [x + directions[i][0] * 30, y + directions[i][1] * 30]);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 35, JSON.stringify([a, b]));
});

test("渡した並びを書き替えない", () => {
  const spots = [[105, 100], [105, 100]];
  placeNumbers(spots, [100, 100], size);
  assert.deepEqual(spots, [[105, 100], [105, 100]]);
});
