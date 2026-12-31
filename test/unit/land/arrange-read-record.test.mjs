// くわしく画面の「どこから読んだか」の記録。どの行を出し、読めなかったと言うか

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";
import { arrangeReadRecord } from "../../../public/application/land/arrange-read-record.js";

const tileOf = (name) => ({ tile: `https://example.test/${name}`, code: 7 }), absent = createAnswer({ errorCode: "notFound" }), unread = createAnswer({ errorCode: "timeout" });
const madeOf = (more = {}) => createAnswer({ value: { key: "embankment" }, evidence: tileOf("artificial"), ...more });
const landformOf = (artificial, evidence = tileOf("landform")) => createAnswer({ value: { natural: { key: "terrace" }, artificial, isCoarse: false }, evidence });
const historyOf = (...answers) => ({ eras: ERA_KEYS.map((key, i) => ({ key, answer: answers[i] ?? absent })) });
const READ = { landform: landformOf(madeOf()), landCover: createAnswer({ value: { key: "paddy" }, evidence: tileOf("landCover") }), elevation: { state: "ok", value: 3, evidence: tileOf("elevation") }, photoHistory: historyOf() };
const SOURCES = ["landform", "artificial", "landCover", "elevation", "photos"];
const statesOf = (given) => { const { rows, hasUnread } = arrangeReadRecord({ ...READ, ...given }); assert.deepEqual(rows.map(({ source }) => source), SOURCES); return [...rows.map(({ state }) => state), hasUnread]; };

test("読めた物は、読んだ所と一緒に、決まった順で並ぶ", () => {
  assert.deepEqual(arrangeReadRecord(READ), { hasUnread: false, rows: [...SOURCES.slice(0, 4).map((source) => ({ source, state: "read", evidence: tileOf(source) })), { source: "photos", state: "read", evidence: null }] });
});

for (const [name, given, expected] of [
  ["地形を読めない。盛土や埋立は、分からないので言わない", { landform: unread }, ["unread", "omitted", "read", "read", "read", true]],
  ["地形の地図が無い", { landform: absent }, ["omitted", "omitted", "read", "read", "read", false]],
  ["地図は在って、区分が無い", { landform: createAnswer({ reason: "noClass", evidence: tileOf("landform") }) }, ["omitted", "omitted", "read", "read", "read", false]],
  ["盛土や埋立だけを読めない", { landform: landformOf(unread) }, ["read", "unread", "read", "read", "read", true]],
  ["盛土や埋立の地図が無い", { landform: landformOf(absent) }, ["read", "omitted", "read", "read", "read", false]],
  ["盛土や埋立が、控えから欠けている", { landform: landformOf(undefined) }, ["read", "omitted", "read", "read", "read", false]],
  ["区分は在るが、読んだ所の記録が控えから欠けている", { landform: landformOf(madeOf({ evidence: null }), null) }, ["omitted", "omitted", "read", "read", "read", false]],
  ["明治期を読めない", { landCover: unread }, ["read", "read", "unread", "read", "read", true]],
  ["明治期を読めず、返事の番号だけが残っている", { landCover: createAnswer({ errorCode: "serverError", evidence: { status: 500 } }) }, ["read", "read", "unread", "read", "read", true]],
  ["明治期の地図が無い。タイルの住所は残る", { landCover: createAnswer({ errorCode: "notFound", evidence: tileOf("landCover") }) }, ["read", "read", "read", "read", "read", false]],
  ["明治期の地図が無く、住所も残っていない", { landCover: absent }, ["read", "read", "omitted", "read", "read", false]],
  ["標高を読めない", { elevation: { state: "unreachable", value: null, evidence: {} } }, ["read", "read", "read", "unread", "read", true]],
  ["標高の答えが来なかった", { elevation: null }, ["read", "read", "read", "unread", "read", true]],
  ["標高が無い", { elevation: { state: "absent", value: null, evidence: {} } }, ["read", "read", "read", "omitted", "read", false]],
  ["写真の 1 年代だけを読めない", { photoHistory: historyOf(absent, unread) }, ["read", "read", "read", "read", "read", true]],
  ["写真の答えが、年代を持っていない", { photoHistory: { eras: [] } }, ["read", "read", "read", "read", "read", true]],
]) test(`読み取りの記録: ${name}`, () => { assert.deepEqual(statesOf(given), expected); });
