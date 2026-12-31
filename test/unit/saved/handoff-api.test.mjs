// 合言葉の口: サーバーの番号が、画面が言い分ける答えに替わること。送る物と、頼む数。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandoffApi } from "../../../public/infra/saved/handoff-api.js";
import { route } from "../../../server/handoff.js";
import { fakeDb } from "../../handoff-fake-d1.mjs";

const call = async (t, reply, act) => {
  const sent = [];
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url, init) => { sent.push({ url, method: init.method, headers: init.headers, body: init.body, hasLimit: init.signal instanceof AbortSignal }); return reply(url, init); });
  return { answer: await act(createHandoffApi({ timeoutMs: 20000 })), sent };
};
const json = (status, body) => () => new Response(JSON.stringify(body), { status });
const cut = () => { throw new TypeError("つながらない"); }, broken = () => new Response("{");

test("合言葉の口: 受け取りの番号ごとの答え。どれも 1 回だけ頼む", async (t) => {
  for (const [reply, expected] of [[json(200, { payload: "1abc" }), { state: "received", payload: "1abc" }], [json(410, {}), { state: "expired" }], [json(404, {}), { state: "unknownCode" }],
    [json(429, {}), { state: "tooManyAttempts" }], [json(503, {}), { state: "failed" }], [json(200, {}), { state: "failed" }], [json(400, {}), { state: "failed" }], [cut, { state: "noReply" }], [broken, { state: "noReply" }]]) {
    const { answer, sent } = await call(t, reply, (api) => api.receive("AB 1/2"));
    assert.deepEqual(answer, expected);
    assert.deepEqual(sent, [{ url: "/api/handoff/AB%201%2F2", method: undefined, headers: undefined, body: undefined, hasLimit: true }]);
  }
});

test("合言葉の口: 預けるときの番号ごとの答え。送るのは荷物だけで、1 回", async (t) => {
  for (const [reply, expected] of [[json(200, { code: "ABCD1234", ttl_sec: 60 }), { state: "issued", code: "ABCD1234", lifetimeSeconds: 60 }], [json(200, { code: "ABCD1234" }), { state: "issued", code: "ABCD1234", lifetimeSeconds: 300 }],
    [json(413, {}), { state: "tooLarge" }], [json(503, {}), { state: "failed" }], [json(429, {}), { state: "failed" }], [json(200, {}), { state: "failed" }], [cut, { state: "failed" }], [broken, { state: "failed" }]]) {
    const { answer, sent } = await call(t, reply, (api) => api.deposit("1abc"));
    assert.deepEqual(answer, expected);
    assert.deepEqual(sent, [{ url: "/api/handoff", method: "POST", headers: { "content-type": "application/json" }, body: '{"payload":"1abc"}', hasLimit: true }]);
  }
});

test("合言葉の口: 本物の受け口とつなぐと、期限・打ち間違い・長すぎ・試しすぎが、それぞれの答えになる", async (t) => {
  const env = { DB: fakeDb() };
  let now = 1e12;
  const serve = (url, init) => route(new Request(`https://example.invalid${url}`, { method: init.method, body: init.body, headers: { ...init.headers, "cf-connecting-ip": "203.0.113.7" } }), env, now);
  await call(t, serve, async (api) => {
    const { code, ...issued } = await api.deposit("1abc");
    assert.deepEqual(issued, { state: "issued", lifetimeSeconds: 300 });
    assert.deepEqual(await api.receive(code), { state: "received", payload: "1abc" });
    now += 300000;
    assert.deepEqual([await api.receive(code), await api.receive(code)], [{ state: "expired" }, { state: "unknownCode" }]);
    assert.deepEqual([(await api.deposit("1".repeat(20000))).state, (await api.deposit("1".repeat(20001))).state], ["issued", "tooLarge"]);
    let last;
    for (let i = 0; i < 31; i++) last = await api.receive("23456789");
    assert.deepEqual(last, { state: "tooManyAttempts" });
    env.DB = null;
    assert.deepEqual([await api.receive("23456789"), await api.deposit("1abc")], [{ state: "failed" }, { state: "failed" }]);
  });
});

test("合言葉の口: 返事が来なければ、渡された長さで待つのをやめ、受け取りは「返事なし」、預けは「出せない」になる", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))));
  const api = createHandoffApi({ timeoutMs: 20 }), alive = setTimeout(() => {}, 2000);   // 待つ間、Node を終わらせない
  assert.deepEqual(await Promise.all([api.receive("ABCD2345"), api.deposit("1abc")]), [{ state: "noReply" }, { state: "failed" }]);
  clearTimeout(alive);
});
