// 区分の形（面たち・面の中・relativeArea）。点がどの区分に在るかは、答えと境目の両方が使う。

import { test } from "node:test";
import assert from "node:assert/strict";
import { isInsidePolygon, polygons, relativeArea } from "../../public/domain/point/geo.js";

const rect = (west, south, east, north) => [[west, south], [east, south], [east, north], [west, north], [west, south]];

test("点が区分の中に在るかは、穴を除いて、離れた面も見て決める", () => {
  const withHole = { type: "Polygon", coordinates: [rect(0, 0, 10, 10), rect(4, 4, 6, 6)] };
  assert.deepEqual([[1, 1], [5, 5], [11, 5]].map(([x, y]) => isInsidePolygon({ lon: x, lat: y }, withHole)), [true, false, false]);
  // 1 つ目の面の穴に在っても、2 つ目の面が覆っていれば中
  const pair = { type: "MultiPolygon", coordinates: [withHole.coordinates, [rect(4.5, 4.5, 5.5, 5.5)], [rect(20, 0, 30, 10)]] };
  assert.deepEqual([[5, 5], [4.2, 4.2], [25, 5]].map(([x, y]) => isInsidePolygon({ lon: x, lat: y }, pair)), [true, false, true]);
});

test("隣り合う区分の境の上の点は、どちらか 1 つだけに入る", () => {
  const west = { type: "Polygon", coordinates: [rect(0, 0, 1, 1)] }, east = { type: "Polygon", coordinates: [rect(1, 0, 2, 1)] };
  assert.equal([west, east].filter((f) => isInsidePolygon({ lon: 1, lat: 0.5 }, f)).length, 1);
});

test("形の無い区分、面でない形、中身の無い面は、どこも中にしない", () => {
  for (const shape of [null, undefined, { type: "Point", coordinates: [0, 0] }, { type: "Polygon", coordinates: [] }, { type: "MultiPolygon", coordinates: [[]] }]) {
    assert.equal(isInsidePolygon({ lon: 0, lat: 0 }, shape), false); assert.deepEqual([...polygons(shape)].flat(), []);
  }
});

test("おおよその広さは、面の広さを足す。輪の向きと、閉じ方によらない", () => {
  const square = rect(5, 6, 9, 9), far = rect(10, 10, 12, 11);
  const area = (...faces) => relativeArea({ type: "MultiPolygon", coordinates: faces });
  assert.equal(relativeArea({ type: "Polygon", coordinates: [square] }), 12);
  assert.equal(area([[...square].reverse()]), 12, "逆向き");
  assert.equal(area([square.slice(0, -1)]), 12, "始めの点に戻らない輪");
  assert.equal(area([square], [[...far].reverse()]), 14, "向きの違う 2 つの面");
});

test("おおよその広さ: 面が無い形も、外の縁の無い面も 0。ほかの面の広さは変えない", () => {
  for (const shape of [null, { type: "Point", coordinates: [0, 0] }, { type: "Polygon", coordinates: [] }, { type: "MultiPolygon", coordinates: [[]] }]) assert.equal(relativeArea(shape), 0);
  assert.equal(relativeArea({ type: "MultiPolygon", coordinates: [[], [rect(5, 6, 9, 9)]] }), 12);
});

test("斜めの縁でも、縁のどちら側かで決める。縦と横の縁だけの形では、傾きの計算の間違いに気づけない", () => {
  // 斜めの縁は (10, 0) と (0, 20) を結ぶ線。y = 5 では x = 7.5、y = 15 では x = 2.5
  const triangle = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [0, 20], [0, 0]]] };
  for (const [x, y, expected] of [[7.4, 5, true], [7.6, 5, false], [2.4, 15, true], [2.6, 15, false], [-0.1, 5, false]]) assert.equal(isInsidePolygon({ lon: x, lat: y }, triangle), expected, `${x}, ${y}`);
});

test("点が角とちょうど同じ高さでも、縁を数えまちがえない", () => {
  const diamond = { type: "Polygon", coordinates: [[[0, 5], [5, 0], [10, 5], [5, 10], [0, 5]]] };
  for (const [x, y, expected] of [[5, 5, true], [-1, 5, false], [11, 5, false], [4, 0, false], [4, 10, false]]) assert.equal(isInsidePolygon({ lon: x, lat: y }, diamond), expected, `${x}, ${y}`);
});
