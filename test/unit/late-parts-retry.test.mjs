// 「近く」の部品が 1 つだけ、1 回だけ届かなくても、「調べ直す」を 1 回押せば直ること。
//   あとから読む側は、届かなかった物だけを頼み直す。import は、届かなかったことを覚えて頼み直さないので、全部届いたのを確かめてから読む（loadModule）。
//   見る部品は、あとから読む一覧と、入口に書いた読む部品の住所から取る。足した部品も、ここで見る。
// 部品はどれも本物。偽物は、画面の器と、届けるところだけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { asScript, loadScript, scriptsOf } from "./lib.mjs";

const readPublic = (file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
const HOST = "http://localhost/";
const TOMIOKA = { lon: 139.7996, lat: 35.6719 };   // 碑と散歩道が、どちらも近くに在る
// 近くの部品より先に、地図画面の HTML が読む計算の部品
const BEFORE = scriptsOf(readPublic("index.html"))
  .filter((file) => /^(domain\/(point\/(?:point|displacement|bounds)|answer|error-code|land\/landform)|text\/words|text\/answer|text\/land-names|infra\/(?:static-json|outside-reader)|application\/position|map\/near-late)\.js$/.test(file));

// 碑と散歩道を読む部品。入口に書いた住所と名で、本物を作る
const READERS = [...readPublic("entries/index-entry.js").matchAll(/^const (load\w+) = createLateSource\("(\.\/[^"]+)", "(\w+)", \{ [^}]*\breadOutside\b[^}]* \}\);$/gm)].map(([, name, file, create]) => ({ name, file, create }));

// どう触っても落ちない物。入れた値は覚える
const createStub = (kept = {}) => new Proxy(function () {}, {
  get: (_, key) => key in kept ? kept[key] : key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]()
    : key === "then" ? undefined : (kept[key] = createStub()),
  set: (_, key, value) => { kept[key] = value; return true; },
  apply: () => createStub(),
});
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };

// missing を 1 回だけ届けずに「近く」を開く。口を 1 回押す前と後の、見えている状態を返す
const openNearby = async (missing) => {
  const asked = [], caches = [], arrived = new Set(), stopped = [], buttons = [];
  const deliver = (file) => {   // 届けば true
    asked.push(file);
    if (file === missing && asked.filter((x) => x === file).length === 1) return false;
    arrived.add(file);
    return true;
  };
  const createButton = () => { const button = { addEventListener: (type, press) => { if (type === "click") buttons.push({ button, press }); } }; return button; };
  // import でたどる物を、まだの分だけ、先に走らせる。届いたのを確かめる前に読めば、ブラウザは届かなかったことを覚える
  const ran = new Set(BEFORE), modules = new Map();
  const importModule = async (url) => {
    for (const file of scriptsOf(`<script src="./${url.slice(HOST.length)}"></script>`)) if (!ran.has(file)) {
      if (whole && whole.parts.includes(file) && !arrived.has(file)) stopped.push(`${file}: 届いたのを確かめずに読んだ`);
      ran.add(file);
      modules.set(file, runInContext(asScript(readPublic(file), file), page, { filename: file }));
    }
    return modules.get(url.slice(HOST.length));   // export した物
  };
  const page = loadScript(BEFORE, { navigator: {},
    document: createStub({
      baseURI: HOST,
      head: { append: (link) => queueMicrotask(() => (deliver(link.href.slice(2)) ? link.onload() : link.onerror())) },
      createElement: (tag) => createStub(tag === "link" ? { remove() {} } : tag === "button" ? createButton() : {}),
    }),
    fetch: async (url, options) => {
      const file = url.slice(2);
      if (file === missing) caches.push(options.cache);
      if (/\.(js|json)$/.test(file) && !deliver(file)) throw new TypeError("届かない");
      return new Response(readPublic(file));
    },
    URL, importModule, AbortSignal, setTimeout: () => 0, clearTimeout() {}, matchMedia: () => createStub(), MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} }, getComputedStyle: () => createStub(),
  });
  const { createLateSource } = page.KonjakuStatic, readOutside = page.KonjakuOutsideReader.createOutsideReader({ fetch: page.fetch, timeoutMs: 8000 }).read;
  const nearby = page.KonjakuNearLate.create({ ...Object.fromEntries(READERS.map(({ name, file, create }) => [name, createLateSource(file, create, { readOutside })])),
    ...Object.fromEntries(["map", "listView", "markLegend", "label", "heightLayer", "heightDescription"].map((name) => [name, createStub()])),
    isVisible: () => ({ top: 0, bottom: 0 }), avoid: () => [], copyTo: () => [0, 0], viewportEl: () => ({ point: TOMIOKA, range: 300 }), changed: () => nearby.redraw(), onNamesShown() {}, onHeightChange() {} });
  nearby.show(true); nearby.moveTo(TOMIOKA, async () => null); nearby.load();
  await settle();
  const before = nearby.state().state, saidBefore = nearby.answer(), first = asked.length;
  if (before === "unreachable" || missing?.endsWith(".json")) { buttons.findLast(({ button }) => button.textContent === "もう一度調べる").press(); await settle(); }
  return { nearby, page, before, saidBefore, after: nearby.state().state, isOnWalk: page.KonjakuNearby?.isNearAnyWalk(TOMIOKA), again: asked.slice(first).filter((file) => file.endsWith(".json") === !!missing?.endsWith(".json")), stopped, caches, parts: [...page.KonjakuNearLate.components, ...READERS.map(({ file }) => file)].map((x) => x.slice(2)) };
};

let whole = null;
whole = await openNearby(null);

test("全部届けば、押さなくても出る", () => {
  assert.equal(READERS.length, 3, "入口に書いた、読む部品の行を読めていない");
  assert.ok(whole.parts.length >= 12, `一覧を読めていない: ${whole.parts}`);
  assert.deepEqual([whole.before, whole.isOnWalk, whole.stopped], ["ok", true, []]);
});

for (const part of whole.parts) test(`${part} が 1 回だけ届かないとき、「調べ直す」1 回で直る`, async () => {
  const { before, saidBefore, after, isOnWalk, again, stopped, caches } = await openNearby(part);
  assert.deepEqual([before, saidBefore], ["unreachable", "災害の碑を、うまく読み込めませんでした"], "届いていないのに、読めないと言わない（この検査が何も見ていない）");
  assert.deepEqual({ after, isOnWalk, again, stopped }, { after: "ok", isOnWalk: true, again: [part], stopped: [] });
  if (part.endsWith(".js")) assert.deepEqual(caches, ["default", "reload"], "頼み直しで、端末の控えを使っている（控えが壊れていると直らない）");
});

// 部品は全部届き、資料だけが届かない。もう片方は読めているので、「近く」は「在る」のまま
for (const data of ["data/monument/all.json", "data/walk.json"]) test(`${data} が 1 回だけ届かないとき、「調べ直す」1 回で、それだけを頼み直す`, async () => {
  const { before, again } = await openNearby(data);
  assert.deepEqual({ before, again }, { before: "ok", again: [data] });
});

test("散歩道の番号に重ねると、目印の名とひとことを返す", () => {
  const { nearby, page } = whole, fudo = { number: 6, name: "深川不動尊", point: TOMIOKA };
  const { landmark: [landmark] } = page.KonjakuNearbyView.placeMarks({ walk: { landmarks: [fudo] }, currentNumber: null }, [], () => [0, 0]);
  assert.deepEqual({ ...nearby.describeMark({ kind: "stop", landmark }) }, { name: "深川不動尊", detail: "散歩道の目印" });
});
