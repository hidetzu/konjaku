// 外から読む口。偽の返事を渡し、起きたことが、決まった名になるかを見る。待たない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createOutsideReader } from "../../../public/infra/outside-reader.js";

const reply = (status, body = "{}") => async () => new Response(body, { status });
const fail = (error) => async () => { throw error; };
const failBody = (error) => async () => ({ ok: true, status: 200, json: fail(error) });
const LATE = Object.assign(new Error("late"), { name: "TimeoutError" });
const saysNone = ({ status }) => status === 404;

const createReader = (...replies) => {
  const asked = [];
  const reader = createOutsideReader({ timeoutMs: 8000, fetch: (url, options) => { asked.push({ url, options }); return replies[Math.min(asked.length, replies.length) - 1](); } });
  return { asked, read: (options) => reader.read("./tile", { source: "landform", ...options }), reader };
};

for (const [name, answer, expected, options] of [
  ["「無い」と約束した取得先の 404", reply(404), ["absent", "notFound", 404], { isNotFound: saysNone }],
  ["約束の無い 404", reply(404), ["unreachable", "badResponse", 404]],
  ["約束は在るが、印の無い 404", reply(404), ["unreachable", "badResponse", 404], { isNotFound: async (response) => (await response.json()).isNone === true }],
  ["つながらない", fail(new TypeError("failed")), ["unreachable", "noConnection", null]],
  ["本文の途中で切れた", failBody(new TypeError("cut")), ["unreachable", "noConnection", 200]],
  ["時間切れ", fail(LATE), ["unreachable", "timeout", null]],
  ["本文を待つあいだに時間切れ", failBody(LATE), ["unreachable", "timeout", 200]],
  ["500", reply(500), ["unreachable", "serverError", 500]],
  ["503", reply(503), ["unreachable", "serverError", 503]],
  ["429", reply(429), ["unreachable", "tooManyRequests", 429]],
  ["403", reply(403), ["unreachable", "refused", 403], { isNotFound: saysNone }],
  ["400", reply(400), ["unreachable", "refused", 400]],
  ["JSON でない", reply(200, "<p>"), ["unreachable", "badResponse", 200]],
  ["形が違う", reply(200), ["unreachable", "badResponse", 200], { parse: ({ codes }) => codes.map(String) }],
  ["値が無い", reply(200, "null"), ["unreachable", "badResponse", 200]],
]) test(`読む口: ${name}`, async () => {
  const { read, asked } = createReader(answer), { state, errorCode, value, source, evidence } = await read(options);
  assert.deepEqual([state, errorCode, evidence.status], expected);
  assert.deepEqual([value, source], [null, "landform"]);
  assert.equal(asked.length, 1, "自分では頼み直さない");
  await read(options);
  assert.equal(asked.length, expected[0] === "absent" ? 1 : 2, "「無い」は覚え、読めなかったことは覚えない");
});

test("読む口: 読めた物は、値にして返し、覚える", async () => {
  const { read, asked } = createReader(reply(200, "[1,2]")), first = await read({ parse: (list) => list.length });
  assert.deepEqual([first.state, first.value, first.errorCode], ["ok", 2, null]);
  assert.equal(await read(), first);
  assert.equal(asked.length, 1);
  assert.equal((await createReader(reply(200, "a,b")).read({ as: "text" })).value, "a,b");
  assert.equal((await createReader(reply(200, "abc")).read({ as: "blob", parse: ({ size }) => size })).value, 3);
});

test("読む口: 頼んでいる最中に、もう一度頼まれても 1 回。だめだったあとは、読み直せる", async () => {
  const { read, asked } = createReader(reply(500), reply(200)), [first, second] = await Promise.all([read(), read()]);
  assert.equal(first, second);
  assert.equal(asked.length, 1);
  assert.equal((await read()).state, "ok");
  assert.equal(asked.length, 2);
});

test("読む口: 住所ごとに分け、待つ上限を必ず付ける", async (t) => {
  const limits = [];
  t.mock.method(AbortSignal, "timeout", (ms) => { limits.push(ms); return new AbortController().signal; });
  const { reader, asked } = createReader(reply(200));
  await Promise.all(["./one", "./two"].map((url) => reader.read(url, { source: "landform" })));
  assert.deepEqual(asked.map(({ url }) => url), ["./one", "./two"]);
  assert.deepEqual(limits, [8000, 8000]);
  assert.ok(asked.every(({ options }) => options.signal instanceof AbortSignal));
  for (const timeoutMs of [undefined, 0]) assert.throws(() => createOutsideReader({ fetch, timeoutMs }), /timeoutMs/);
});
