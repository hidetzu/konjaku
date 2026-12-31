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

// 覚える数の上限。住所は番号で書き、頼んだ順の番号を見る。replyOf(番号, 何回目か) が返事
const KEEP_COUNT = 120, range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);
const createNumbered = (replyOf = () => reply(200)()) => {
  const asked = [], reader = createOutsideReader({ timeoutMs: 8000, fetch: async (url) => { asked.push(+url); return replyOf(+url, asked.filter((n) => n === +url).length); } });
  const read = (n) => reader.read(String(n), { source: "landform", isNotFound: saysNone });
  return { asked, read, readAll: async (numbers) => { for (const n of numbers) await read(n); } };
};
// 頼まずに返る物だけを、覚えていると見る。覚えている物を先に渡すこと（読み直すと、ほかの物を押し出す）
const countAsked = async ({ asked, readAll }, numbers) => { const before = asked.length; await readAll(numbers); return asked.length - before; };

test("覚える数: 上限までは忘れない。1 つ超えると、いちばん長く使っていない 1 つだけを忘れ、もう一度読むのは 1 回", async () => {
  const numbered = createNumbered(), { readAll, asked } = numbered;
  await readAll(range(0, KEEP_COUNT));
  assert.equal(await countAsked(numbered, range(0, KEEP_COUNT)), 0, "上限ちょうど");
  await readAll([KEEP_COUNT]);
  assert.equal(await countAsked(numbered, range(1, KEEP_COUNT + 1)), 0, "忘れるのは 1 つだけ");
  assert.equal(await countAsked(numbered, [0, 0, 0]), 1);
  assert.equal(asked.filter((n) => n === 0).length, 2);
});

test("覚える数: 使い直した物は、あとから読んだ物より長く残る", async () => {
  const numbered = createNumbered();
  await numbered.readAll([...range(0, KEEP_COUNT), 0, KEEP_COUNT]);
  assert.equal(await countAsked(numbered, [0]), 0, "使い直した物を忘れた");
  assert.equal(await countAsked(numbered, [1]), 1, "いちばん長く使っていない物が残った");
});

test("覚える数: 読んでいる途中の物は、上限を超えても忘れず、もう一度頼まれても 1 回", async () => {
  let arrive;
  const slow = new Promise((done) => { arrive = () => done(new Response("{}")); }), numbered = createNumbered((n) => (n === 0 ? slow : reply(200)())), { read, readAll, asked } = numbered;
  const first = read(0);
  await readAll(range(1, KEEP_COUNT + 20));
  const second = read(0);
  arrive();
  assert.equal(await first, await second);
  assert.equal(asked.filter((n) => n === 0).length, 1);
});

test("覚える数: 「無い」は、上限を超えて読んだあとも覚えていて、数にも入らない", async () => {
  const numbered = createNumbered((n) => reply(n < 0 ? 404 : 200)()), none = range(-50, 0);
  await numbered.readAll([...range(0, KEEP_COUNT), ...none]);
  assert.equal(await countAsked(numbered, range(0, KEEP_COUNT)), 0, "「無い」が、読めた物を押し出した");
  await numbered.readAll(range(KEEP_COUNT, KEEP_COUNT * 3));
  assert.equal(await countAsked(numbered, none), 0, "「無い」を忘れた");
});

test("覚える数: 読めなかった物は、数に入らず、ほかの物を押し出さない", async () => {
  const numbered = createNumbered((n) => reply(n < 0 ? 500 : 200)());
  await numbered.readAll([...range(0, KEEP_COUNT), ...range(-50, 0)]);
  assert.equal(await countAsked(numbered, range(0, KEEP_COUNT)), 0);
});

test("覚える数: 忘れた物をもう一度頼んで読めなければ、そのわけを返す。次に読めれば、また覚える", async () => {
  const numbered = createNumbered((n, count) => (n === 0 && count === 2 ? reply(429) : n === 0 && count === 3 ? fail(LATE) : reply(200))()), { read, readAll } = numbered;
  await readAll(range(0, KEEP_COUNT + 1));
  for (const errorCode of ["tooManyRequests", "timeout"]) { const found = await read(0); assert.deepEqual([found.state, found.value, found.errorCode], ["unreachable", null, errorCode]); }
  assert.equal((await read(0)).state, "ok");
  assert.equal(await countAsked(numbered, [0]), 0);
});
