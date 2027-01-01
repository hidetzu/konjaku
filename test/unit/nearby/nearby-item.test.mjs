// 「近く」の並べ方と、在る・無い・分からないのまとめ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { combineStates, createBorderItem, createNearbyItem, isNearestCertain, sortByDistance, statesOf } from "../../../public/domain/nearby/nearby.js";

const HERE = { lon: 139.8, lat: 35.6 };
const itemAt = (distance, id = `m${distance}`) => ({ kind: "monument", id, displacement: { distance, direction: "N" } });
// 3 つの資料を、じかに 2 つの計算へ通す。画面が通す順と同じ
const stateOfAll = (answers) => combineStates(...Object.values(statesOf(answers)));

const MONUMENTS = {
  ok: createAnswer({ value: ["碑"] }), empty: createAnswer({ reason: "noMatch" }),
  unreachable: createAnswer({ errorCode: "serverError" }), pending: null,
};
const WALKS = {
  ok: createAnswer({ value: "道" }), empty: createAnswer({ reason: "noMatch" }),
  unreachable: createAnswer({ errorCode: "serverError" }), pending: null,
};
const BORDERS = {
  ok: createAnswer({ value: "境目" }),
  "partial 値あり": createAnswer({ errorCode: "serverError", value: "境目" }),
  "empty notFullySeen": createAnswer({ reason: "notFullySeen" }),
  "empty borderBeyondView": createAnswer({ reason: "borderBeyondView" }),
  "empty noBorderWithin": createAnswer({ reason: "noBorderWithin" }),
  "empty borderBeyondLimit": createAnswer({ reason: "borderBeyondLimit" }),
  "empty noLandformHere": createAnswer({ reason: "noLandformHere" }),
  absent: createAnswer({ errorCode: "notFound" }),
  unreachable: createAnswer({ errorCode: "serverError" }),
  pending: null,
};

test("在る・無い・分からない・読めない・まだを、碑 4 × 境目 10 × 散歩道 4 の 160 通りで言い分ける", () => {
  const WORDS = { F: "found", P: "pending", U: "unreachable", K: "unknown", N: "none" };
  // 列は碑の ok・empty・unreachable・まだ。4 文字は、散歩道の ok・empty・unreachable・まだ
  const EXPECTED = {
    ok: ["FFFF", "FFFF", "FFFF", "FFFF"],
    "partial 値あり": ["FFFF", "FFFF", "FFFF", "FFFF"],
    "empty notFullySeen": ["FFFF", "FKUP", "FUUP", "FPPP"],
    "empty borderBeyondView": ["FFFF", "FKUP", "FUUP", "FPPP"],
    "empty noBorderWithin": ["FFFF", "FNUP", "FUUP", "FPPP"],
    "empty borderBeyondLimit": ["FFFF", "FNUP", "FUUP", "FPPP"],
    "empty noLandformHere": ["FFFF", "FKUP", "FUUP", "FPPP"],
    absent: ["FFFF", "FUUP", "FUUP", "FPPP"],
    unreachable: ["FFFF", "FUUP", "FUUP", "FPPP"],
    pending: ["FFFF", "FPPP", "FPPP", "FPPP"],
  };
  assert.deepEqual(Object.keys(EXPECTED), Object.keys(BORDERS));
  let count = 0;
  for (const [borderName, row] of Object.entries(EXPECTED))
    Object.entries(MONUMENTS).forEach(([monumentName, monuments], column) => Object.entries(WALKS).forEach(([walkName, walk], letter) => {
      assert.equal(stateOfAll({ monuments, border: BORDERS[borderName], walk }), WORDS[row[column][letter]],
        `碑 ${monumentName}、境目 ${borderName}、散歩道 ${walkName}`);
      count++;
    }));
  assert.equal(count, 160);
});

test("「いちばん近い」と言うのは、碑を読めて、境目が全部読めて見つかったか、もっと遠いと分かったときだけ", () => {
  const CERTAIN = new Set(["ok/ok", "empty/ok", "ok/empty borderBeyondLimit", "empty/empty borderBeyondLimit"]);
  for (const [monumentName, monuments] of Object.entries(MONUMENTS)) for (const [borderName, border] of Object.entries(BORDERS)) {
    const name = `${monumentName}/${borderName}`;
    assert.equal(isNearestCertain({ monuments, border }, [itemAt(151)]), CERTAIN.has(name), name);
  }
});

test("「いちばん近い」と言うのは、先頭が 500m までのとき。何も無ければ言わない", () => {
  const answers = { monuments: MONUMENTS.ok, border: BORDERS.ok };
  assert.equal(isNearestCertain(answers, [itemAt(500), itemAt(900)]), true);
  assert.equal(isNearestCertain(answers, [itemAt(500.1)]), false);
  assert.equal(isNearestCertain(answers, []), false);
});

test("近い順に並べ、同じ距離なら渡した順のまま。渡した並びは書き替えない", () => {
  const items = Object.freeze([itemAt(426), itemAt(50.4), itemAt(151, "先"), itemAt(151, "後"), itemAt(50.3)]);
  assert.deepEqual(Array.from(sortByDistance(items), ({ id }) => id), ["m50.3", "m50.4", "先", "後", "m426"]);
  assert.equal(items[0].id, "m426");
});

test("並べる側は、元の物の中を開かない。境目は、測ってある隔たりをそのまま使う", () => {
  const fail = () => { throw new Error("元の物の中を開いた"); };
  const landform = new Proxy({}, { get: fail, has: fail, ownKeys: fail });
  const border = Object.freeze({ point: { lon: 139.801, lat: 35.6 }, displacement: { distance: 7, direction: "W" }, from: landform, to: landform });
  const monument = Object.freeze({ id: "碑1", point: { lon: 139.8, lat: 35.601 }, get name() { return fail(); } });
  const items = sortByDistance([createNearbyItem("monument", monument, HERE), createBorderItem(border)]);
  assert.deepEqual(Array.from(items, ({ kind, id }) => `${kind} ${id}`), ["border border", "monument 碑1"]);
  assert.equal(items[0].displacement, border.displacement);
  assert.equal(items[0].subject, border);
  assert.equal(items[1].subject, monument);
});

test("選んだ場所から見た距離と向きを持つ。同じ点なら 0m で、向きは無い", () => {
  const seen = (point) => createNearbyItem("landmark", { id: "目印", point }, HERE).displacement;
  const north = seen({ lon: 139.8, lat: 35.601 });
  assert.equal(north.direction, "N");
  assert.ok(Math.abs(north.distance - 111.3) < .1, `${north.distance}`);
  assert.equal(seen({ lon: 139.799, lat: 35.6 }).direction, "W");
  assert.deepEqual({ ...seen(HERE) }, { distance: 0, direction: null });
});

test("知らない形（在ると言うのに中身が無い、知らない状態、わけの無い「無い」）は「読めない」。「在る」とも「無い」とも言わない", () => {
  const none = { monuments: MONUMENTS.empty, border: BORDERS["empty noBorderWithin"], walk: WALKS.empty };
  assert.equal(stateOfAll(none), "none");
  for (const source of Object.keys(none)) for (const odd of [{ state: "ok" }, { state: "ok", value: null }, { state: "partial" }, { state: "found", value: ["碑"] }])
    assert.equal(stateOfAll({ ...none, [source]: odd }), "unreachable", `${source} ${JSON.stringify(odd)}`);
  assert.equal(stateOfAll({ ...none, border: { state: "empty" } }), "unreachable");
});

test("「取得先に無い」は、碑でも散歩道でも境目でも「読めない」。「いちばん近い」とも言わない", () => {
  const absent = createAnswer({ errorCode: "notFound" });
  assert.deepEqual(statesOf({ monuments: absent, border: absent, walk: absent }), { monuments: "unreachable", border: "unreachable", walk: "unreachable" });
  assert.equal(isNearestCertain({ monuments: absent, border: BORDERS.ok }, [itemAt(151)]), false);
});
