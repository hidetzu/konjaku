// 境目を調べた結果を、どの名で、いつ数えるか。名は、前の記録と続けて数えるので替えられない

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { selectBorderTally } from "../../../public/application/usage/border-tally.js";

for (const [name, border, expected] of [
  ["見つかった", createAnswer({ value: { point: {} } }), "ok"], ["見つかったが、もっと近い物が在りうる", createAnswer({ value: { point: {} }, errorCode: "timeout" }), "ok"],
  ["遠い", createAnswer({ reason: "borderBeyondLimit" }), "遠い"], ["遠くには在り、途中までしか見えない", createAnswer({ reason: "borderBeyondView" }), "遠い"],
  ["範囲に無い", createAnswer({ reason: "noBorderWithin" }), "見えない"], ["途中までしか見えない", createAnswer({ reason: "notFullySeen" }), "見えない"], ["足元に区分が無い", createAnswer({ reason: "noLandformHere" }), "足元が無い"],
  ["読めない", createAnswer({ errorCode: "serverError" }), "読めなかった"], ["答えが来なかった", null, "読めなかった"], ["知らないわけ", createAnswer({ reason: "somethingNew" }), "読めなかった"],
]) test(`境目を数える名: ${name}`, () => {
  assert.equal(selectBorderTally(border, { isCounted: false }), expected);
  assert.equal(selectBorderTally(border, { isCounted: true }), null, "2 度数えている");
});
