// 画面が作る計測の本文を、受け口が 1 件ずつ、そのまま書く（public/measure.js・events.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { route } from "../../events.js";
import { loadScript } from "./lib.mjs";

const M = loadScript("measure.js", { URL }).KonjakuMeasure;

test("画面が作りうる計測の本文は、どれも 1 行だけ、送ったとおりに書かれる", async () => {
  const 添え = [{}, ...[...M.PAGES].map((page) => ({ page })), ...[...M.BORDERS].map((境目) => ({ 境目 }))];
  for (const event of M.EVENTS) for (const 流入元 of M.SOURCES) for (const 入口 of [null, ...M.ENTRIES]) for (const x of 添え) {
    const 字 = JSON.stringify(M.本文({ event, 訪問ID: "0123456789abcdef", 流入元, 入口, page: null, 境目: null, ...x })), 送った = JSON.parse(字);
    const 書いた = [];
    const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => {
      書いた.push(Object.fromEntries(/\(([^)]+)\)/.exec(sql)[1].split(",").map((k, i) => [k.trim(), v[i]])));
    } }) }) } };
    const r = await route(new Request("https://example.test/api/events", { method: "POST", body: 字,
      headers: { Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(字)) } }), env, Date.parse("2026-12-30T12:00:00+09:00"));
    assert.equal(r.status, 204);
    assert.deepEqual(書いた.map((l) => ({ ...l, metadata: JSON.parse(l.metadata) })), [{ created_at: "2026-12-30", referrer: 送った.referrer,
      session_id: 送った.session_id, event_type: 送った.event_type, entry_point: 送った.entry_point ?? null, metadata: 送った.metadata ?? null }], 字);
  }
});
