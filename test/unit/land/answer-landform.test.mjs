// 地図の選び方（createAnswerLandform）。3 つの地図 × 4 つの返事の 64 通りを、頼んだ順まで見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuAnswerPoint, KonjakuAnswerType } = loadScript(["domain/answer.js", "application/land/answer-point.js"]);
const { createAnswer } = KonjakuAnswerType, POINT = { lon: 139.8, lat: 35.6 };
const REPLIES = {
  ok: (detail) => createAnswer({ value: { key: `${detail}Key`, displayKey: `${detail}Key` }, evidence: { tile: detail } }),
  empty: (detail) => createAnswer({ reason: "noClass", evidence: { tile: detail } }),
  absent: () => createAnswer({ errorCode: "notFound" }),
  unreachable: () => createAnswer({ errorCode: "timeout" }),
};
const STATES = Object.keys(REPLIES);

// 詳しい地図と広い地図の返事 → 答え。coarse が "*" の行は、広い地図を頼まない。natural は、区分をどちらの地図から取るか
const NATURALS = [
  ["ok", "*", "ok", "detailed"],
  ["unreachable", "*", "unreachable", null],
  ["empty", "ok", "ok", "coarse"],
  ["empty", "empty", "empty", null],
  ["empty", "absent", "empty", null],
  ["empty", "unreachable", "unreachable", null],
  ["absent", "ok", "ok", "coarse"],
  ["absent", "empty", "empty", null],
  ["absent", "absent", "absent", null],
  ["absent", "unreachable", "unreachable", null],
];
const WHYS = { empty: ["noClass", null], absent: [null, "notFound"], unreachable: [null, "timeout"] };

test("地図の選び方: 64 通りの答えと、頼んだ地図の並び", async () => {
  let count = 0;
  for (const detailed of STATES) for (const coarse of STATES) for (const artificial of STATES) {
    const asked = [], replies = { detailed, coarse, artificial };
    const findAt = async (point, detail) => { assert.equal(point, POINT); asked.push(detail); return REPLIES[replies[detail]](detail); };
    const readOrigin = async ({ key }) => ({ why: `${key} の成り立ち`, risk: "" });
    const found = await KonjakuAnswerPoint.createAnswerLandform({ landforms: { findAt, readOrigin } })(POINT);
    const rows = NATURALS.filter((row) => row[0] === detailed && ["*", coarse].includes(row[1])), label = `${detailed} ${coarse} ${artificial}`;
    assert.equal(rows.length, 1, label);
    const [[, wanted, state, from]] = rows;
    const order = ["detailed", ...(wanted === "*" ? [] : ["coarse"]), ...(from ? ["artificial"] : [])];
    assert.deepEqual(asked, order, label);
    if (!from) assert.deepEqual([found.state, found.value, found.reason, found.errorCode], [state, null, ...WHYS[state]], label);
    else {
      const isUnread = artificial === "unreachable";
      assert.deepEqual([found.state, found.reason, found.errorCode], isUnread ? ["partial", null, "timeout"] : ["ok", null, null], label);
      assert.equal(found.value.natural.key, `${from}Key`, label);
      assert.equal(found.value.isCoarse, from === "coarse", label);
      assert.deepEqual([found.value.artificial.state, found.value.artificial.value?.key ?? null], [artificial, artificial === "ok" ? "artificialKey" : null], label);
      assert.equal(found.evidence.tile, from, label);
      assert.deepEqual([found.value.origins.natural.why, found.value.origins.artificial?.why ?? null], [`${from}Key の成り立ち`, artificial === "ok" ? "artificialKey の成り立ち" : null], label);
    }
    count++;
  }
  assert.equal(count, 64);
});
