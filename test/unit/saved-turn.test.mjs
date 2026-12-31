// 控えを変える順番待ち（saved-places.js の change）。タブどうしの本物の順番は、画面の検査（2 つのタブ）が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const TOYOSU = { lon: 139.7967, lat: 35.6553, at: 1 };
const createStore = () => ({ text: null, writeCount: 0, getItem() { return this.text; }, setItem(k, v) { this.text = v; this.writeCount++; } });
// 順番待ち・時計・画面を離れる知らせの偽物。順番は giveTurn() で渡す
const open = ({ locks } = {}) => {
  const requests = [], timers = new Set(), listeners = {}, page = { visibilityState: "visible" };
  const fake = { request: (name, { signal }, run) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("AbortError")));
    requests.push(() => resolve(run()));   // 取り消したあとに順番が来ることも、起こせるようにする
  }) };
  const { KonjakuSaved: S } = loadScript(["domain/point.js", "domain/displacement.js", "source/saved/saved-places.js"], { AbortController, document: page, navigator: { locks: locks === undefined ? fake : locks },
    setTimeout: (run, ms) => { const timer = { run, ms }; timers.add(timer); return timer; }, clearTimeout: (timer) => timers.delete(timer),
    addEventListener: (name, run) => { listeners[name] = run; } });
  const store = createStore();
  return { S, store, page, listeners, timers, add: () => S.change(store, (list) => S.add(list, TOYOSU)),
    giveTurn: () => requests.shift()(), passTime: () => [...timers].forEach((timer) => timer.run()) };
};

test("順番が来るまで書かず、来たら 1 回だけ書いて、書けたと返す", async () => {
  const t = open(), answer = t.add();
  assert.equal(t.store.writeCount, 0);
  t.giveTurn();
  assert.equal((await answer).ok, true);
  assert.equal(t.store.writeCount, 1);
  assert.equal(t.timers.size, 0, "待つ上限の時計が残っている");
});

test("上限まで待っても順番が来なければ「書けない」と返し、あとから順番が来ても書かない", async () => {
  const t = open(), answer = t.add();
  assert.deepEqual([...t.timers].map((timer) => timer.ms), [t.S.WAIT_MS]);
  t.passTime();
  const r = await answer;
  assert.equal(r.ok, false);
  assert.notEqual(r.list, null, "控えを読めないときと、同じ返しになっている");
  t.giveTurn(); t.listeners.pagehide();
  assert.equal(t.store.writeCount, 0);
});

test("順番を待つあいだに画面を離れたら、その場で書く。あとから順番が来ても、2 回は書かない", async () => {
  for (const leave of [(t) => t.listeners.pagehide(), (t) => { t.page.visibilityState = "hidden"; t.listeners.visibilitychange(); }]) {
    const t = open(), answer = t.add();
    leave(t);
    assert.equal(t.store.writeCount, 1);
    t.giveTurn(); t.passTime();
    assert.equal((await answer).ok, true);
    assert.equal(t.store.writeCount, 1);
  }
});

test("順番待ちが無いブラウザでは、押したその場で書く。使えないと断られたときも書く", async () => {
  const none = open({ locks: null }), answer = none.add();
  assert.equal(none.store.writeCount, 1, "その場で書いていない");
  assert.equal((await answer).ok, true);
  const refused = open({ locks: { request: () => Promise.reject(new Error("SecurityError")) } });
  assert.equal((await refused.add()).ok, true);
  assert.equal(refused.store.writeCount, 1);
});

test("書いたつもりで残っていなければ、書けたと言わない", async () => {
  const t = open(), answer = t.add();
  t.store.setItem = () => {};
  t.giveTurn();
  assert.equal((await answer).ok, false);
});
