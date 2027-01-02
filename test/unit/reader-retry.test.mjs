// 広い幅の保存一覧で、読み物を開けなかったとき、黙って空にせず、「もう一度開く」で読み物が出ること。
//
// 部品には、読まれたときにほかの部品を使う物がある（verify.js は位置の部品を使う）。
//   先の部品が読めないと、届いた後の部品も壊れたまま残る。読めなかった物だけを読み直しても直らない。
// 部品は本物を動かす。偽物は、画面と、script を届ける所だけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { asScript, loadScript, scriptsOf } from "./lib.mjs";

const read = (path) => readFileSync(new URL(`../../public/${path}`, import.meta.url), "utf8");
const HOST = "http://localhost/";
// HTML に書いた物と、import でたどる物の全部。走る順
const allOf = (page) => scriptsOf(read(page)).map((file) => `./${file}`);
const ON_PAGE = allOf("saved.html"), BORROWED = allOf("deep.html").filter((src) => !ON_PAGE.includes(src));
// 一覧の画面だけで使い、読み物は使わない物。上の帯のつなぎと、明暗の合図は、読み物の側も読む（一覧の中では呼ばない）
const isScreenOnly = (src) => /^\.\/(?:pages\/(?!(?:connect-header|watch-page)\.js$)|entries\/)|\/measure-send\.js$/.test(src);
// HTML の要素。src か href と、type だけを持つ
const tagsOf = (page, selector) => [...read(page).replace(/<!--[\s\S]*?-->/g, "").matchAll(selector.startsWith("script") ? /<script\b([^>]*)\bsrc="([^"]+)"/g : /<link rel="modulepreload"([^>]*)\bhref="([^"]+)"/g)]
  .map(([, rest, file]) => ({ getAttribute: () => file, type: rest.match(/\btype="([^"]+)"/)?.[1] ?? "" }));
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

// 一覧を開く。はじめの 1 回だけ、brokenOnce の部品は届かず、cutOnce の部品は中身が途中で切れている。
//   drawPage を渡すと、読み物を描く関数を、それに替える
const openList = async ({ brokenOnce, cutOnce, drawPage } = {}) => {
  const asked = [], listeners = [], reported = [], broken = new Set([brokenOnce]), cut = new Set([cutOnce]);
  const scripts = tagsOf("saved.html", "script"), ran = new Set(ON_PAGE), failed = new Set(), exported = {};
  const createScript = () => {
    const script = { getAttribute: () => script.src, remove: () => { const at = scripts.indexOf(script); if (at >= 0) scripts.splice(at, 1); } };
    return script;
  };
  // 動いて例外になっても、届いたことになる（ブラウザと同じ）。import で読むときだけ、読んだ側へ投げる
  let queue = Promise.resolve(), isRunningPart = false;
  const run = (src, isImport) => {
    ran.add(src);
    isRunningPart = true;
    const code = read(src);
    try { exported[src] = runInContext(cut.delete(src) ? code.slice(0, code.length / 2) : asScript(code, src), page, { filename: src }); } catch (e) { if (isImport) throw e; } finally { isRunningPart = false; }
    if (drawPage && src === "./pages/deep.js") page.KonjakuDeep = { ...page.KonjakuDeep, createDeepPage: () => drawPage };
  };
  // module は、たどる物から順に、1 度だけ走る。届かなかったことも覚える（2 度目は、頼みもせずに失敗する）
  const runModule = (src, isImport) => {
    const parts = scriptsOf(`<script src="${src}"></script>`).map((file) => `./${file}`).filter((x) => !ran.has(x));
    for (const x of parts) if (broken.delete(x)) failed.add(x);
    if (parts.some((x) => failed.has(x))) throw new TypeError(`届かない: ${src}`);
    for (const x of parts) run(x, isImport);
    return exported[src];
  };
  const deliver = (script) => {   // 並べた順に動かす
    scripts.push(script);
    queue = queue.then(async () => {
      await null;
      if (script.type === "module") { try { runModule(script.src); } catch { script.onerror(); return; } }
      else if (broken.delete(script.src)) { script.onerror(); return; }
      else run(script.src);
      script.onload();
    });
  };
  const listen = (type) => { if (isRunningPart) listeners.push(type); };
  const createElement = (tag) => tag === "script" ? createScript()
    : Object.assign(createStub(), { append(...all) { this.children = all; }, addEventListener(type, act) { this[type] = act; } });
  const rows = ["35.655285,139.796705", "36.561295,136.656305"].map((ll) => ({ href: `http://localhost/?ll=${ll}`, setAttribute() {}, removeAttribute() {} }));
  const reader = { shown: null, replaceChildren(shown = null) { this.shown = shown; } };
  // 読み物の器。答えの見出しは、はじめは空白が 1 つ（deep.html と同じ）
  const createDoc = () => {
    const parts = { "#gloss": Object.assign(createStub(), { textContent: "　", replaceChildren(...all) { this.textContent = all.join(""); } }) };
    const kept = Object.assign(createStub(), { isDoc: true, querySelector: (q) => (parts[q] ??= createStub()) });
    return new Proxy(kept, { get: (_, key, self) => key === "isConnected" ? reader.shown === self : kept[key] });
  };
  let press;
  const byId = { listItems: { querySelectorAll: () => rows, addEventListener(_, act) { press = act; } }, reader, readerSaid: {} };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const page = loadScript(ON_PAGE.filter((src) => !isScreenOnly(src)), { navigator: {},
    TextEncoder, TextDecoder, atob, btoa, URL, URLSearchParams, AbortSignal, performance, setTimeout, clearTimeout, scrollTo() {},
    console: { ...console, warn() {} }, location: { search: "", href: "http://localhost/saved" }, history: { state: null, replaceState() {} },
    localStorage: store, sessionStorage: store, getComputedStyle: () => ({ fontSize: "16px" }), addEventListener: listen, reportError: (e) => { reported.push(e.message); },
    matchMedia: () => ({ matches: true, addEventListener() {} }), MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} },
    DOMParser: class { parseFromString() { return { getElementById: () => ({}), querySelectorAll: (selector) => tagsOf("deep.html", selector) }; } },
    KonjakuTelemetry: { track() {} }, importModule: async (url) => runModule(`./${url.slice(HOST.length)}`, true),
    document: { scripts, baseURI: HOST, documentElement: { dataset: {} }, querySelectorAll: (selector) => tagsOf("saved.html", selector), head: { append: deliver }, body: createStub(), createElement, addEventListener: listen, importNode: createDoc, getElementById: (id) => byId[id] ?? null },
    fetch: async (url) => {
      asked.push(String(url));
      if (String(url).endsWith(".js")) { if (broken.delete(url)) throw new TypeError("届かない"); return new Response(read(url)); }
      return url === "./deep" ? new Response("") : String(url).startsWith("./data/") ? new Response(read(url)) : new Response("{}", { status: 404 });
    },
  });
  runInContext(asScript(read("pages/read-wide.js"), "pages/read-wide.js"), page, { filename: "pages/read-wide.js" });
  page.KonjakuReadWide.start();
  return { page, asked, listeners, reported, reader, choose: (i) => press({ target: { closest: () => rows[i] }, preventDefault() {} }) };
};
const isMissing = (reader) => reader.shown?.className === "reader__miss";
const pressAgain = (reader) => { const [said, again] = reader.shown.children; assert.match(said.textContent, /^いま、読み物を開けませんでした。/); again.click(); };

// 下地の描き方。届かなければ、下地が画像に替わるだけ
const BASEMAP_PARTS = ["./vendor/vector-tile-reader.js", "./map/basemap-vector.js"];
for (const src of BASEMAP_PARTS) test(`下地の描き方が 1 つ届かなくても、読み物は、はじめから出る（${src}）`, async () => {
  assert.ok(tagsOf("deep.html", "script").some((tag) => tag.getAttribute() === src), "借りていない（この検査が何も見ていない）");
  const { asked, reader } = await openList({ brokenOnce: src });
  assert.ok(await until(() => reader.shown?.isDoc && asked.includes(SWALE_TILE)), "読み物が資料を読みに行かない");
});

for (const src of BORROWED.filter((file) => !BASEMAP_PARTS.includes(file))) test(`読み物の部品が 1 つ読めなくても、もう一度押すと読み物が出る（${src}）`, async () => {
  const { page, asked, listeners, reader } = await openList({ brokenOnce: src });
  assert.ok(await until(() => isMissing(reader)), "読めなかったと言わない");
  pressAgain(reader);
  assert.ok(await until(() => reader.shown?.isDoc && asked.includes(SWALE_TILE)), "もう一度押しても、読み物が資料を読みに行かない");
  for (const name of ["Konjaku", "KonjakuFindBorder", "KonjakuGround", "KonjakuLand", "KonjakuMonument", "KonjakuFindNearby", "KonjakuNearMap"]) assert.ok(page[name], `${name} が無いまま`);
  assert.deepEqual(listeners, [], "2 度動くと、押したときの動きが 2 重になる");
});

// もう一度押しても開かない。ブラウザが、読めなかった中身を覚えるため。画面を開き直せば直る。
//   途中で切れた返事は、ブラウザが「届かない」と数える（上の検査）。ここは、切れた中身が正しい返事として届いたとき
test("部品の中身が途中で切れていても、黙って空にせず、読めなかったと言う", async () => {
  const { reader } = await openList({ cutOnce: "./domain/point/geo.js" });
  assert.ok(await until(() => isMissing(reader)), "読み物が空のまま、読めなかったと言わない");
});

test("答えの見出しが出る前に例外になったら、読めなかったと言い、もう一度押すと、もう一度読みに行って開く", async () => {
  let drawn = 0;
  const { asked, reader, reported } = await openList({ drawPage: async (root) => { drawn++; await null; if (drawn === 1) throw new Error("描く途中"); root.querySelector("#gloss").textContent = "ここは 田 でした"; } });
  assert.ok(await until(() => isMissing(reader)), "読み物が空のまま、読めなかったと言わない");
  pressAgain(reader);
  assert.ok(await until(() => drawn === 2), "もう一度押しても、読み物を開かない");
  assert.deepEqual([reader.shown.isDoc, asked.filter((url) => url === "./deep").length, reported], [true, 2, []]);
});

test("答えの見出しが出たあとに例外になっても、出ている読み物を消さない", async () => {
  const { reader, reported } = await openList({ drawPage: async (root) => { root.querySelector("#gloss").textContent = "ここは 田 でした"; await null; throw new Error("描く途中"); } });
  assert.ok(await until(() => reported.length), "例外が、どこにも残らない");
  assert.deepEqual([reader.shown?.isDoc, reported], [true, ["描く途中"]]);
});

test("別の場所へ移ったあとに例外が届いても、いまの読み物を消さない", async () => {
  const fails = [];
  const { reader, reported, choose } = await openList({ drawPage: () => new Promise((_, fail) => { fails.push(fail); }) });
  // 別の場所へ移り、はじめの場所へ戻る。戻ったあとは、場所が同じでも、別の読み物
  assert.ok(await until(() => fails.length === 1));
  choose(1); assert.ok(await until(() => fails.length === 2));
  choose(0); assert.ok(await until(() => fails.length === 3));
  const now = reader.shown;
  assert.equal(now.isDoc, true);
  for (const at of [0, 1]) {
    fails[at](new Error("遅れた例外"));
    assert.ok(await until(() => reported.length === at + 1), "例外が、どこにも残らないか、いまの読み物の例外として扱った");
    assert.equal(reader.shown, now);
  }
});
