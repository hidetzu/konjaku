// 画面が作る計測の本文を、受け口が 1 件ずつ、そのまま書く（public/source/measure/measure.js・server/events.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { route } from "../../server/events.js";
import { loadScript } from "./lib.mjs";

const M = loadScript("source/measure/measure.js", { URL }).KonjakuMeasure;

test("画面が作りうる計測の本文は、どれも 1 行だけ、送ったとおりに書かれる", async () => {
  const suffix = [{}, ...[...M.PAGES].map((page) => ({ page })), ...[...M.BORDERS].map((border) => ({ border }))];
  for (const event of M.EVENTS) for (const referralSource of M.SOURCES) for (const entry of [null, ...M.ENTRIES]) for (const x of suffix) {
    const text = JSON.stringify(M.body({ event, visitId: "0123456789abcdef", referralSource, entry, page: null, border: null, ...x })), sent = JSON.parse(text);
    const written = [];
    const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => {
      written.push(Object.fromEntries(/\(([^)]+)\)/.exec(sql)[1].split(",").map((k, i) => [k.trim(), v[i]])));
    } }) }) } };
    const r = await route(new Request("https://example.test/api/events", { method: "POST", body: text,
      headers: { Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(text)) } }), env, Date.parse("2026-12-30T12:00:00+09:00"));
    assert.equal(r.status, 204);
    assert.deepEqual(written.map((l) => ({ ...l, metadata: JSON.parse(l.metadata) })), [{ created_at: "2026-12-30", referrer: sent.referrer,
      session_id: sent.session_id, event_type: sent.event_type, entry_point: sent.entry_point ?? null, metadata: sent.metadata ?? null }], text);
  }
});
