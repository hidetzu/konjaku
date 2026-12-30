// 区分の形（public/geo.js の 面たち・面の中・relativeArea）。点がどの区分に在るかは、答えと境目の両方が使う。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { 面たち, 面の中, relativeArea } = loadScript("geo.js").KonjakuGeo;
const 四角 = (西, 南, 東, 北) => [[西, 南], [東, 南], [東, 北], [西, 北], [西, 南]];

test("点が区分の中に在るかは、穴を除いて、離れた面も見て決める", () => {
  const 穴あき = { type: "Polygon", coordinates: [四角(0, 0, 10, 10), 四角(4, 4, 6, 6)] };
  assert.deepEqual([[1, 1], [5, 5], [11, 5]].map(([x, y]) => 面の中(x, y, 穴あき)), [true, false, false]);
  // 1 つ目の面の穴に在っても、2 つ目の面が覆っていれば中
  const 二つ = { type: "MultiPolygon", coordinates: [穴あき.coordinates, [四角(4.5, 4.5, 5.5, 5.5)], [四角(20, 0, 30, 10)]] };
  assert.deepEqual([[5, 5], [4.2, 4.2], [25, 5]].map(([x, y]) => 面の中(x, y, 二つ)), [true, false, true]);
});

test("隣り合う区分の境の上の点は、どちらか 1 つだけに入る", () => {
  const 西 = { type: "Polygon", coordinates: [四角(0, 0, 1, 1)] }, 東 = { type: "Polygon", coordinates: [四角(1, 0, 2, 1)] };
  assert.equal([西, 東].filter((f) => 面の中(1, 0.5, f)).length, 1);
});

test("形の無い区分、面でない形、中身の無い面は、どこも中にしない", () => {
  for (const 形 of [null, undefined, { type: "Point", coordinates: [0, 0] }, { type: "Polygon", coordinates: [] }, { type: "MultiPolygon", coordinates: [[]] }]) {
    assert.equal(面の中(0, 0, 形), false); assert.deepEqual([...面たち(形)].flat(), []);
  }
});

test("おおよその広さは、面の広さを足す。輪の向きと、閉じ方によらない", () => {
  const square = 四角(5, 6, 9, 9), far = 四角(10, 10, 12, 11);
  const area = (...faces) => relativeArea({ type: "MultiPolygon", coordinates: faces });
  assert.equal(relativeArea({ type: "Polygon", coordinates: [square] }), 12);
  assert.equal(area([[...square].reverse()]), 12, "逆向き");
  assert.equal(area([square.slice(0, -1)]), 12, "始めの点に戻らない輪");
  assert.equal(area([square], [[...far].reverse()]), 14, "向きの違う 2 つの面");
});

test("おおよその広さは、穴を引かない（いまの凡例の並びが、そう決まっている）", () => {
  assert.equal(relativeArea({ type: "Polygon", coordinates: [四角(0, 0, 10, 10), 四角(4, 4, 6, 6)] }), 100);
});

test("形の無い区分、面でない形、中身の無い面の広さは 0", () => {
  for (const shape of [null, undefined, { type: "LineString", coordinates: [[0, 0], [1, 1]] }, { type: "Polygon", coordinates: [] }, { type: "Polygon", coordinates: [[]] }, { type: "MultiPolygon", coordinates: [[]] }])
    assert.equal(relativeArea(shape), 0);
});
