// 計測の、訪問の印とどこから来たか。印の置き場と URL の字は、画面の外で書き換えられる。おかしい字でも、おかしいまま送らず、数え落とさない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const KEY = "konjaku-visit-v1", NOW = Date.parse("2026-12-30T12:00:00+09:00"), TODAY = "2026-12-30";
const GOOD = "3f2b8c1e-9d47-4a6b-8e05-7c1d2f3a4b5c";
const numbered = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// 画面を 1 つ開き、送った本文を集める。作る印は、1 から順の番号
const open = ({ stored = null, canWrite = true, search = "", referrer = "" } = {}) => {
  const shelf = new Map(stored === null ? [] : [[KEY, stored]]), sent = [];
  let count = 0;
  const page = loadScript(["source/measure/measure.js", "source/measure/measure-send.js"], {
    URL, crypto: { randomUUID: () => numbered(++count) },
    location: { href: `https://example.test/${search}` }, document: { referrer },
    localStorage: { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => { if (!canWrite) throw new Error("置けない"); shelf.set(k, v); } },
    fetch: async (_, { body }) => { sent.push(JSON.parse(body)); },
    Date: class extends Date { static now() { return NOW; } },
  });
  return { shelf, sent, send: () => page.KonjakuTelemetry.track("page_load", { page: "map" }) };
};
const sendTwice = (options) => { const page = open(options); page.send(); page.send(); return { ...page, ids: page.sent.map((b) => b.session_id) }; };
const mark = (id, day = TODAY) => JSON.stringify({ id, day });

const BROKEN = {
  "置いていない": null, "空の字": "", "JSON でない": "{", "null": "null", "数": "5", "並び": "[]", "字だけ": JSON.stringify(GOOD),
  "印が無い": JSON.stringify({ day: TODAY }), "印が空": mark(""), "印が数": mark(5), "印が物": mark({}),
  "短い字": mark("abc"), "座標の字": mark("35.65528,139.79671"), "とても長い字": mark("a".repeat(2000)),
  "区切りが無い": mark(GOOD.replaceAll("-", "")), "1 字足りない": mark(GOOD.slice(1)), "前に字": mark(`x${GOOD}`), "後ろに字": mark(`${GOOD}0`),
  "後ろに改行": mark(`${GOOD}\n`), "16 進でない字": mark(GOOD.replace("3f", "zz")), "前の日の印": mark(GOOD, "2026-12-29"),
};

test("形の合う今日の印は、そのまま使い、書き直さない", () => {
  const { ids, shelf } = sendTwice({ stored: mark(GOOD) });
  assert.deepEqual([ids, shelf.get(KEY)], [[GOOD, GOOD], mark(GOOD)]);
});

for (const [name, stored] of Object.entries(BROKEN)) test(`使えない印は送らず、1 つだけ作り直して使う: ${name}`, () => {
  const { ids, shelf } = sendTwice({ stored });
  assert.deepEqual([ids, shelf.get(KEY)], [[numbered(1), numbered(1)], mark(numbered(1))]);
  const unwritable = sendTwice({ stored, canWrite: false });
  assert.deepEqual([unwritable.ids, unwritable.shelf.get(KEY) ?? null], [[numbered(1), numbered(1)], stored], "置き場に書けないとき");
});

// 右は手で書いた答え。名の表から作ると、表の間違いに気づけない
const FROM = { "app-village": "app-village", tsukutta: "tsukutta.app", "tsukutta.app": "tsukutta.app", share: "share", SHARE: "share", note: "other", "": "direct" };
for (const [from, expected] of Object.entries(FROM)) test(`?from=${from} は ${expected} と数える`, () => {
  const page = open({ search: `?from=${from}` });
  page.send();
  assert.deepEqual(page.sent.map((b) => b.referrer), [expected]);
});

test("?from= が、物に元から在る名でも、知らない名として数える", () => {
  const names = Object.getOwnPropertyNames(Object.prototype);
  assert.ok(names.includes("constructor") && names.includes("__proto__"));
  for (const from of names) for (const [referrer, expected] of [["", "other"], ["https://www.google.com/", "search"]]) {
    const page = open({ search: `?from=${from}`, referrer });
    page.send();
    assert.deepEqual(page.sent.map((b) => b.referrer), [expected], `${from}、来た相手「${referrer}」`);
  }
});
