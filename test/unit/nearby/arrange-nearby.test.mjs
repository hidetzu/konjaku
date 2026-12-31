// くわしく画面の「近くにあるもの」を、番号で置く物、番号なしの物、少し遠い物に分ける所。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeNearby } from "../../../public/application/nearby/arrange-nearby.js";
import { createNearbyItem } from "../../../public/domain/nearby/nearby.js";
import { fitPlaces } from "../../../public/map/map-range.js";

const HERE = { lon: 139.7967, lat: 35.6553 }, north = (meters) => ({ lon: HERE.lon, lat: HERE.lat + meters / 111320 });
const monumentAt = (id, meters) => createNearbyItem("monument", { id, point: north(meters) }, HERE);
const borderAt = (distance) => ({ point: north(distance), displacement: { distance, direction: "N" }, to: { key: "terrace" } });
// limit m までの点を、地図に入れる
const arrange = ({ border = null, monuments = [], limit = 300 }) => {
  const asked = [], arranged = arrangeNearby({ border, monuments, fitPoints: (points) => {
    asked.push(points);
    const far = points.map((point) => (point.lat - HERE.lat) * 111320 > limit), pick = (isFar) => points.map((_, i) => i).filter((i) => far[i] === isFar);
    return { inside: pick(false).map((index) => ({ index, left: index * 10, top: 50 })), outside: pick(true), x0: 7 };
  } });
  assert.equal(asked.length, 1);
  const ids = (items) => items.map(({ id }) => id);
  return { numbered: ids(arranged.numbered.map(({ item }) => item)), unnumbered: ids(arranged.unnumbered), far: ids(arranged.far), arranged, asked: asked[0] };
};
const check = (given, numbered, unnumbered, far, label) => { const got = arrange(given); assert.deepEqual([got.numbered, got.unnumbered, got.far], [numbered, unnumbered, far], label); };

test("近い順に番号が付き、地図に入らない境目は番号なし、入らない碑は別にまとまる", () => {
  const near = monumentAt("近い碑", 100), middle = monumentAt("中の碑", 200), far = monumentAt("遠い碑", 900);
  check({}, [], [], [], "何も無い");
  check({ border: borderAt(150) }, ["border"], [], [], "境目だけ");
  check({ monuments: [near, middle] }, ["近い碑", "中の碑"], [], [], "碑だけ");
  check({ border: borderAt(150), monuments: [near, middle, far] }, ["近い碑", "border", "中の碑"], [], ["遠い碑"], "混ざる");
  check({ border: borderAt(400), monuments: [near, far] }, ["近い碑"], ["border"], ["遠い碑"], "境目が入らない");
  check({ border: borderAt(400), monuments: [far, monumentAt("もっと遠い碑", 2000)] }, [], ["border"], ["遠い碑", "もっと遠い碑"], "全部遠い");
});

test("同じ隔たりなら境目が先で、碑どうしは渡した順", () => {
  const first = monumentAt("先", 100), second = monumentAt("後", 100);
  check({ border: borderAt(first.displacement.distance), monuments: [first, second] }, ["border", "先", "後"], [], []);
});

test("関数へは近い順の点を渡し、その返りと、置く位置を、そのまま返す。渡した並びは変えない", () => {
  const monuments = Object.freeze([monumentAt("後", 200), monumentAt("先", 100)]), { arranged, asked } = arrange({ monuments });
  assert.deepEqual(asked, [north(100), north(200)]);
  assert.deepEqual(arranged.numbered.map(({ left, top }) => [left, top]), [[0, 50], [10, 50]]);
  assert.equal(arranged.fit.x0, 7);
});

test("点の無い物は、地図に入れない（本物の、地図に入れる計算を通す）", () => {
  const unplaced = { kind: "monument", id: "点が無い", displacement: { distance: 50, direction: null }, subject: {} };
  const { numbered, far } = arrangeNearby({ border: borderAt(100), monuments: [unplaced], fitPoints: (points) => fitPlaces(HERE, points, { zoom: 16, width: 480, height: 360, margin: 24 }) });
  assert.deepEqual([numbered.map(({ item }) => item.id), far.map(({ id }) => id)], [["border"], ["点が無い"]]);
});
