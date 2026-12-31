// 広い幅の保存一覧で、読み物の部品が 1 つ読めなかったあと、「もう一度開く」で読み物が出ること。
//
// 部品には、読まれたときにほかの部品を使う物がある（verify.js は geo.js を使う）。
//   先の部品が読めないと、届いた後の部品も壊れたまま残る。読めなかった物だけを読み直しても直らない。
// 部品は本物を動かす。偽物は、画面と、script を届ける所だけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { loadScript } from "./lib.mjs";

const read = (path) => readFileSync(new URL(`../../public/${path}`, import.meta.url), "utf8");
const scriptsOf = (page) => [...read(page).matchAll(/<script src="(\.\/[^"]+)"/g)].map((m) => m[1]);
const ON_PAGE = scriptsOf("saved.html"), BORROWED = scriptsOf("deep.html").filter((src) => !ON_PAGE.includes(src));
// 一覧の画面だけで使い、読み物は使わない物
const SCREEN_ONLY = ["theme", "back", "measure-send", "saved-phone", "saved-page", "read-wide", "star", "menu"].map((name) => `./${name}.js`);
const SWALE_TILE = "https://cyberjapandata.gsi.go.jp/xyz/swale/16/58217/25812.png";

const until = async (isDone) => { for (let i = 0; i < 300 && !isDone(); i++) await new Promise((done) => setTimeout(done, 10)); return isDone(); };
// どう触っても落ちない物
const createStub = () => {
  const kept = {};
  return new Proxy(function () {}, {
    get: (_, key) => key in kept ? kept[key] : key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]()
      : key === "then" ? undefined : (kept[key] = createStub()),
    set: (_, key, value) => { kept[key] = value; return true; },
    apply: () => createStub(),
  });
};

// 一覧を開く。brokenOnce の部品は、はじめの 1 回だけ届かない
const openList = async (brokenOnce) => {
  const asked = [], listeners = [], broken = new Set([brokenOnce]);
  const scripts = ON_PAGE.map((src) => ({ getAttribute: () => src }));
  const createScript = () => {
    const script = { getAttribute: () => script.src, remove: () => { const at = scripts.indexOf(script); if (at >= 0) scripts.splice(at, 1); } };
    return script;
  };
  // 並べた順に動かす。動いて例外になっても、届いたことになる（ブラウザと同じ）
  let queue = Promise.resolve(), isRunningPart = false;
  const deliver = (script) => {
    scripts.push(script);
    queue = queue.then(async () => {
      await null;
      if (broken.delete(script.src)) { script.onerror(); return; }
      isRunningPart = true;
      try { runInContext(read(script.src), page, { filename: script.src }); } catch { /* 画面は続く */ }
      isRunningPart = false;
      script.onload();
    });
  };
  const listen = (type) => { if (isRunningPart) listeners.push(type); };
  const createElement = (tag) => tag === "script" ? createScript()
    : Object.assign(createStub(), { append(...all) { this.children = all; }, addEventListener(type, act) { this[type] = act; } });
  const row = { href: "http://localhost/?ll=35.655285,139.796705", setAttribute() {}, removeAttribute() {} };
  const reader = { shown: null, replaceChildren(shown = null) { this.shown = shown; } }, doc = createStub();
  const byId = { listItems: { querySelectorAll: () => [row], addEventListener() {} }, reader, readerSaid: {} };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const page = loadScript(ON_PAGE.filter((src) => !SCREEN_ONLY.includes(src)), {
    TextEncoder, TextDecoder, atob, btoa, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout, scrollTo() {},
    console: { ...console, warn() {} }, location: { search: "", href: "http://localhost/saved" }, history: { state: null, replaceState() {} },
    localStorage: store, sessionStorage: store, getComputedStyle: () => ({ fontSize: "16px" }), addEventListener: listen,
    matchMedia: () => ({ matches: true, addEventListener() {} }), MutationObserver: class { observe() {} },
    DOMParser: class { parseFromString() { return { getElementById: () => ({}), querySelectorAll: () => scriptsOf("deep.html").map((src) => ({ getAttribute: () => src })) }; } },
    document: { scripts, head: { append: deliver }, body: createStub(), createElement, addEventListener: listen, importNode: () => doc, getElementById: (id) => byId[id] ?? null },
    fetch: async (url) => {
      asked.push(String(url));
      return url === "./deep" ? new Response("") : String(url).startsWith("./data/") ? new Response(read(url)) : new Response("{}", { status: 404 });
    },
  });
  runInContext(read("read-wide.js"), page, { filename: "read-wide.js" });
  return { page, asked, listeners, reader, doc };
};

for (const src of BORROWED) test(`読み物の部品が 1 つ読めなくても、もう一度押すと読み物が出る（${src}）`, async () => {
  const { page, asked, listeners, reader, doc } = await openList(src);
  assert.ok(await until(() => reader.shown?.className === "reader__miss"), "読めなかったと言わない");
  const [said, again] = reader.shown.children;
  assert.match(said.textContent, /^いま、読み物を開けませんでした。/);
  again.click();
  assert.ok(await until(() => reader.shown === doc && asked.includes(SWALE_TILE)), "もう一度押しても、読み物が資料を読みに行かない");
  for (const name of ["Konjaku", "KonjakuBorder", "KonjakuGround", "KonjakuLand", "KonjakuMonument", "KonjakuNearMap"]) assert.ok(page[name], `${name} が無いまま`);
  assert.deepEqual(listeners, [], "2 度動くと、押したときの動きが 2 重になる");
});
