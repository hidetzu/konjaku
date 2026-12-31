// 取れなかったわけの名と、答えの形。state は、渡した物から決まる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CODE, retryPolicyOf, toAnswerState } from "../../public/domain/error-code.js";
import { canRetry, createAnswer, summarizeReads } from "../../public/domain/answer.js";

// 名、state、もう一度。ここに手で書いて持つ
const TABLE = [
  ["notFound", "absent", "never"],
  ["noConnection", "unreachable", "auto"],
  ["timeout", "unreachable", "button"],
  ["serverError", "unreachable", "auto"],
  ["tooManyRequests", "unreachable", "button"],
  ["refused", "unreachable", "button"],
  ["badResponse", "unreachable", "button"],
];

test("わけの名は 7 つ。state と、もう一度の決まりが、表のとおり", () => {
  assert.deepEqual({ ...ERROR_CODE }, Object.fromEntries(TABLE.map(([code]) => [code, code])));
  assert.deepEqual(Object.values(ERROR_CODE).map((code) => [code, toAnswerState(code), retryPolicyOf(code)]), TABLE);
  for (const unknown of ["typo", undefined, null, "toString"]) for (const read of [toAnswerState, retryPolicyOf]) assert.throws(() => read(unknown), /unknown error code/, String(unknown));
});

test("答えの state は、渡した物から決まる", () => {
  const stateOf = (given) => createAnswer({ source: "landform", ...given }).state;
  assert.equal(stateOf({ value: 0 }), "ok");
  assert.equal(stateOf({ reason: "blank" }), "empty");
  for (const [code, state] of TABLE) {
    assert.equal(stateOf({ errorCode: code }), state, code);
    if (state === "unreachable") assert.equal(stateOf({ value: 1, errorCode: code }), "partial", code);
  }
  assert.deepEqual(createAnswer({ source: "landform", errorCode: "timeout" }),
    { state: "unreachable", value: null, reason: null, errorCode: "timeout", source: "landform", asOf: null, basis: "measured", evidence: null });
});

test("食い違う渡し方と、書き間違えた名は、投げる", () => {
  for (const given of [{}, { value: 1, reason: "blank" }, { reason: "blank", errorCode: "timeout" }, { value: 1, errorCode: "notFound" },
    { errorCode: ERROR_CODE.typo }, { value: 1, errorCode: ERROR_CODE.typo }, { errorCode: "typo" }, { state: "ok", value: 1, errorCode: "timeout" }]) assert.throws(() => createAnswer(given), TypeError, JSON.stringify(given));
});

test("state を渡す前の形は、前と同じ物を返す。端末の控えの中身が替わらない", () => {
  assert.deepEqual(Object.keys(createAnswer({ state: "ok", value: 1 })), ["state", "value", "reason", "source", "asOf", "basis", "evidence"]);
  assert.deepEqual(createAnswer({ state: "unreachable", reason: "tileUnread" }),
    { state: "unreachable", value: null, reason: "tileUnread", source: null, asOf: null, basis: "measured", evidence: null });
});

test("もう一度読めるかは、state で見ても、わけの名で見ても同じ", () => {
  for (const [code, , retry] of TABLE) assert.equal(canRetry(createAnswer({ errorCode: code })), retry !== "never", code);
});

const ok = createAnswer({ value: 1 }), empty = createAnswer({ reason: "blank" }), missing = createAnswer({ errorCode: "notFound" });
const unread = (code) => createAnswer({ errorCode: code });
for (const [name, answers, expected] of [
  ["読めた", [ok, ok], ["ok", null]],
  ["一部が無い", [ok, missing], ["ok", null]],
  ["読めたが空の枚と、無い枚", [empty, missing], ["ok", null]],
  ["全部が無い", [missing, missing], ["absent", "notFound"]],
  ["無い枚と、読めない枚", [missing, unread("timeout")], ["unreachable", "timeout"]],
  ["読めた枚と、読めない枚", [ok, missing, unread("timeout")], ["partial", "timeout"]],
  ["空の枚と、読めない枚", [empty, unread("refused")], ["partial", "refused"]],
  ["一部だけ読めた枚", [createAnswer({ value: 1, errorCode: "serverError" })], ["partial", "serverError"]],
]) test(`まとめる: ${name}`, () => { const { state, errorCode } = summarizeReads(answers); assert.deepEqual([state, errorCode], expected); });

test("まとめる: 上げる名の順。届いた順では替わらない", () => {
  const order = ["tooManyRequests", "refused", "serverError", "timeout", "badResponse", "noConnection"];
  order.forEach((code, i) => {
    const rest = order.slice(i).map(unread);
    for (const answers of [rest, rest.toReversed()]) assert.equal(summarizeReads(answers).errorCode, code);
  });
  assert.equal(summarizeReads([]), null);
  assert.throws(() => summarizeReads([createAnswer({ state: "unreachable" })]), /without errorCode/);
});
