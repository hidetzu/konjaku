// 「この周辺の記録」で、はじめに出す 1 件を選ぶ計算。画面に出る字と並びは test/render/next.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const { はじめの1件, 地域を引く, 選ぶ } = loadScript("era-record.js").KonjakuEraRecord;
const 本物 = JSON.parse(readFileSync(new URL("../../public/data/area-record.json", import.meta.url), "utf8"));
const 読めた = (areas) => ({ state: "ok", data: { areas } });
const 地域 = (足す = {}) => ({ id: "あ", bbox: { w: 139, s: 35, e: 140, n: 36 }, shown: 1970, source: { name: "出典", url: "https://example.com/" },
  records: [{ year: 1960, text: "前" }, { year: 1970, text: "出す" }, { year: 1970, text: "同じ年の 2 件め" }], ...足す });
const 中 = [139.5, 35.5];
const 形 = ({ state, area, record }) => [state, area?.id ?? null, record?.text ?? null];

test("本物の資料: 範囲の中なら、資料が決めた 1 件を返す", () => {
  assert.equal(本物.areas.length, 2);
  for (const a of 本物.areas) {
    const { w, s, e, n } = a.bbox, r = はじめの1件({ state: "ok", data: 本物 }, (w + e) / 2, (s + n) / 2);
    assert.equal(r.state, "ok");
    assert.equal(r.area, a);
    assert.equal(r.record.year, a.shown);
  }
  assert.deepEqual(形(はじめの1件({ state: "ok", data: 本物 }, 136.6625, 36.5641)), ["absent", null, null]);   // 金沢
});

test("範囲の縁は含み、すぐ外は含まない", () => {
  const 見る = (x, y) => はじめの1件(読めた([地域()]), x, y).state;
  for (const [x, y] of [[139, 35.5], [140, 35.5], [139.5, 35], [139.5, 36], [139, 35], [140, 36]]) assert.equal(見る(x, y), "ok");
  for (const [x, y] of [[138.99999, 35.5], [140.00001, 35.5], [139.5, 34.99999], [139.5, 36.00001]]) assert.equal(見る(x, y), "absent");
});

test("範囲が重なれば先の地域、同じ年が 2 件あれば先の 1 件", () => {
  assert.deepEqual(形(はじめの1件(読めた([地域(), 地域({ id: "い" })]), ...中)), ["ok", "あ", "出す"]);
});

test("読めなかったことを、「無い」と言わない", () => {
  for (const got of [undefined, null, {}, { state: "unreachable", why: "404" }, { state: "unreachable", data: 本物 }])
    assert.deepEqual(形(はじめの1件(got, ...中)), ["unreachable", null, null]);
  assert.equal(はじめの1件(読めた([]), ...中).state, "absent");
});

test("地域は在るが、はじめの 1 件が決まっていないとき、ほかの記録で埋めない", () => {
  for (const 足す of [{ shown: undefined }, { shown: null }, { shown: 1999 }, { shown: "1970" }, { records: [] }])
    assert.deepEqual(形(はじめの1件(読めた([地域(足す)]), ...中)), ["undecided", "あ", null]);
});

test("資料が壊れているときは、黙らずに「読めなかった」にする。3 つの口で同じ", () => {
  for (const got of [{ state: "ok", data: {} }, { state: "ok", data: null }, 読めた("字"), 読めた([null, 地域()]),
    読めた([地域({ records: null })]), 読めた([地域({ records: {} })]), 読めた([地域({ records: [null, { year: 1970, text: "出す" }] })]),
    読めた([地域({ bbox: undefined })]), 読めた([地域({ bbox: { w: 139, s: 35, e: 140 } })]), 読めた([地域(), 地域({ id: "い", bbox: null })]),
    読めた([地域({ source: undefined })]), 読めた([地域({ source: { name: "出典" } })]), 読めた([地域({ source: { url: "https://example.com/" } })])]) {
    assert.deepEqual(形(はじめの1件(got, ...中)), ["unreachable", null, null]);
    assert.equal(地域を引く(got, ...中).state, "unreachable");
    assert.equal(選ぶ(got, ...中, { label: "1967–72" }).state, "unreachable");
  }
});

test("壊れているのが、この場所を含まない地域の記録か出典なら、この場所の答えは変わらない", () => {
  const よそ = (足す) => 地域({ id: "い", bbox: { w: 10, s: 10, e: 11, n: 11 }, ...足す });
  for (const 足す of [{ records: null }, { source: null }]) {
    assert.equal(はじめの1件(読めた([よそ(足す), 地域()]), ...中).state, "ok");
    assert.equal(地域を引く(読めた([よそ(足す)]), ...中).state, "absent");
  }
});

test("記録が空の並びは、壊れていない。年表は 0 件として返す", () => {
  const { state, area } = 地域を引く(読めた([地域({ records: [] })]), ...中);
  assert.deepEqual([state, area.records.length], ["ok", 0]);
});

test("渡した資料を書き換えない", () => {
  const 前 = JSON.stringify(本物);
  はじめの1件({ state: "ok", data: 本物 }, 139.7967, 35.6553);
  assert.equal(JSON.stringify(本物), 前);
});
