// 境目を探す部品の答えを、そのまま「近く」の部品に渡して動かす。わけの名や形がずれると落ちる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuNearby, KonjakuFindBorder, KonjakuAnswerType, KonjakuBounds } = loadScript(["domain/point/point.js", "domain/point/displacement.js", "domain/point/geo.js",
  "domain/point/bounds.js", "domain/answer.js", "domain/land/find-border.js", "domain/nearby/nearby.js"]);
const { NEARBY_RADIUS, createNearbyItem, createBorderItem, sortByDistance, summarizeNearby, isNearestCertain } = KonjakuNearby;
const { findBorder, REQUIRED_VIEW } = KonjakuFindBorder, { createAnswer } = KonjakuAnswerType;

// 赤道の上。0.001 度が 111m
const HERE = { lon: 0, lat: 0 }, MONUMENT = { id: "碑", point: { lon: 0, lat: 0.002 } };
const TERRACE = { key: "terrace", displayKey: "terrace" }, LOWLAND = { key: "lowland", displayKey: "lowland" };
const face = (landform, west, east) => ({ landform, unknownCode: landform ? null : "1",
  shape: { type: "Polygon", coordinates: [[[west, -1], [east, -1], [east, 1], [west, 1], [west, -1]]] } });
const mapOf = (...faces) => createAnswer({ value: { bounds: null, faces } });
const UNREAD = createAnswer({ errorCode: "serverError" }), ABSENT = createAnswer({ errorCode: "notFound" }), EMPTY = createAnswer({ reason: "noMatch" });
const near = mapOf(face(TERRACE, -1, 0.001), face(LOWLAND, 0.001, 1)), far = mapOf(face(TERRACE, -1, 0.0055), face(LOWLAND, 0.0055, 1));
const same = mapOf(face(TERRACE, -1, 1)), elsewhere = mapOf(face(LOWLAND, 0.001, 1)), unknown = mapOf(face(TERRACE, -1, 0.001), face(null, 0.001, 1));

// 名、まわりの地図、境目の答え、近くに碑も道も無いときのまとめ、222m の碑が在るときの並び、その先頭を「いちばん近い」と言うか
const CASES = [
  ["見つかった", [near], "ok", "found", ["border", "碑"], true],
  ["見つかったが、読めない枚が在る", [near, UNREAD], "partial serverError", "found", ["border", "碑"], false],
  ["全部見えて、無い", [same], "empty noBorderWithin", "none", ["碑"], false],
  ["全部見えて、600m より遠い", [far], "empty borderBeyondLimit", "none", ["碑"], true],
  ["途中までしか見えない", [same, ABSENT], "empty notFullySeen", "unknown", ["碑"], false],
  ["遠くに在るが、途中までしか見えない", [far, ABSENT], "empty borderBeyondView", "unknown", ["碑"], false],
  ["足元に区分が無い", [elsewhere], "empty noLandformHere", "unknown", ["碑"], false],
  ["足元の地図が無い", [ABSENT, elsewhere], "empty noLandformHere", "unknown", ["碑"], false],
  ["読めない枚が在って、見つからない", [same, UNREAD], "unreachable serverError", "unreachable", ["碑"], false],
  ["向こうの区分が分からない", [unknown], "unreachable badResponse", "unreachable", ["碑"], false],
];

test("境目の答えの 10 通りを、そのまま「近く」に渡せる。範囲の広さも同じ", () => {
  assert.equal(NEARBY_RADIUS, REQUIRED_VIEW);
  for (const [name, maps, answer, summary, ids, isCertain] of CASES) {
    const border = findBorder({ here: maps[0], maps, bounds: KonjakuBounds.createBounds({ lon: -0.05, lat: 0.05 }, { lon: 0.006, lat: -0.05 }) }, HERE);
    assert.equal([border.state, border.reason, border.errorCode].filter(Boolean).join(" "), answer, name);
    assert.equal(summarizeNearby({ monuments: EMPTY, border, walk: EMPTY }), summary, name);
    const items = sortByDistance([createNearbyItem("monument", MONUMENT, HERE), ...(border.value ? [createBorderItem(border.value)] : [])]);
    assert.deepEqual(Array.from(items, ({ id }) => id), ids, name);
    assert.equal(isNearestCertain({ monuments: createAnswer({ value: [MONUMENT] }), border }, items), isCertain, name);
  }
});
