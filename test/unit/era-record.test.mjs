// 「この周辺の記録」で、はじめに出す 1 件を選ぶ計算。画面に出る字と並びは test/render/next.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { 読み込む } from "./lib.mjs";

const { はじめの1件, 選ぶ } = 読み込む("era-record.js").KonjakuEraRecord;
const 本物 = JSON.parse(readFileSync(new URL("../../public/data/area-record.json", import.meta.url), "utf8"));
const 読めた = (areas) => ({ state: "ok", data: { areas } });
const 地域 = (足す = {}) => ({ id: "あ", bbox: { w: 139, s: 35, e: 140, n: 36 }, shown: 1970,
  records: [{ year: 1960, text: "前" }, { year: 1970, text: "出す" }, { year: 1970, text: "同じ年の 2 件め" }], ...足す });
const 中 = [139.5, 35.5];
const 形 = ({ state, area, record, 壊れ }) => [state, area?.id ?? null, record?.text ?? null, 壊れ];

test("本物の資料: 範囲の中なら、資料が決めた 1 件を返す", () => {
  assert.equal(本物.areas.length, 2);
  for (const a of 本物.areas) {
    const { w, s, e, n } = a.bbox, r = はじめの1件({ state: "ok", data: 本物 }, (w + e) / 2, (s + n) / 2);
    assert.equal(r.state, "ok");
    assert.equal(r.area, a);
    assert.equal(r.record.year, a.shown);
  }
  assert.deepEqual(形(はじめの1件({ state: "ok", data: 本物 }, 136.6625, 36.5641)), ["absent", null, null, false]);   // 金沢
});

test("範囲の縁は含み、すぐ外は含まない", () => {
  const 見る = (x, y) => はじめの1件(読めた([地域()]), x, y).state;
  for (const [x, y] of [[139, 35.5], [140, 35.5], [139.5, 35], [139.5, 36], [139, 35], [140, 36]]) assert.equal(見る(x, y), "ok");
  for (const [x, y] of [[138.99999, 35.5], [140.00001, 35.5], [139.5, 34.99999], [139.5, 36.00001]]) assert.equal(見る(x, y), "absent");
});

test("範囲が重なれば先の地域、同じ年が 2 件あれば先の 1 件", () => {
  assert.deepEqual(形(はじめの1件(読めた([地域(), 地域({ id: "い" })]), ...中)), ["ok", "あ", "出す", false]);
});

test("読めなかったことを、「無い」と言わない", () => {
  for (const got of [undefined, null, {}, { state: "unreachable", why: "404" }, { state: "unreachable", data: 本物 }])
    assert.deepEqual(形(はじめの1件(got, ...中)), ["unreachable", null, null, false]);
  assert.equal(はじめの1件(読めた([]), ...中).state, "absent");
});

test("地域は在るが、はじめの 1 件が決まっていないとき、ほかの記録で埋めない", () => {
  for (const 足す of [{ shown: undefined }, { shown: null }, { shown: 1999 }, { shown: "1970" }, { records: [] }])
    assert.deepEqual(形(はじめの1件(読めた([地域(足す)]), ...中)), ["undecided", "あ", null, false]);
});

// 並びが壊れた資料で、2 つの口は違う答えを返す。どちらにするかは未決なので、違うことをここに残す
test("資料の並びが壊れているとき: はじめの1件 は 壊れ を付け、選ぶ は unreachable", () => {
  for (const [got, 期待] of [
    [{ state: "ok", data: {} }, "absent"], [{ state: "ok", data: null }, "absent"], [読めた("字"), "absent"],
    [読めた([地域({ records: null })]), "undecided"], [読めた([地域({ records: {} })]), "undecided"],
  ]) {
    const r = はじめの1件(got, ...中);
    assert.deepEqual([r.state, r.record, r.壊れ], [期待, null, true]);
    assert.equal(選ぶ(got, ...中, { label: "1967–72" }).state, "unreachable");
  }
});

test("渡した資料を書き換えない", () => {
  const 前 = JSON.stringify(本物);
  はじめの1件({ state: "ok", data: 本物 }, 139.7967, 35.6553);
  assert.equal(JSON.stringify(本物), 前);
});
