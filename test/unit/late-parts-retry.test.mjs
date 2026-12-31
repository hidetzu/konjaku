// 「近く」の部品が 1 つだけ、1 回だけ届かなくても、「調べ直す」を 1 回押せば直ること（public/map/near-late.js）。
//   near-late.js は、届かなかった物だけを頼み直す。読み込んだ時点でほかの部品を使う部品が在ると、それは止まったまま「届いた」と数えられ、もう 1 回押すまで直らない。
//   見る部品は near-late.js の一覧から取る。足した部品も、ここで見る。
// 部品はどれも本物。偽物は、画面の器と、届けるところだけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { loadScript } from "./lib.mjs";

const readPublic = (file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
const TOMIOKA = { lon: 139.7996, lat: 35.6719 };   // 碑と散歩道が、どちらも近くに在る
// 近くの部品より先に、地図画面の HTML が読む計算の部品
const BEFORE = [...readPublic("index.html").replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script src="\.\/([^"]+)"/g)].map((m) => m[1])
  .filter((file) => /^(domain\/(point|displacement|land\/landform)|text\/words|text\/answer|source\/static-json|application\/modes|map\/near-late)\.js$/.test(file));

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
  const asked = [], stopped = [], buttons = [];
  const deliver = async (element) => {
    const file = (element.src ?? element.href).slice(2);
    asked.push(file);
    if (file === missing && asked.filter((x) => x === file).length === 1) return element.onerror();
    // 途中で止まっても、ブラウザは「届いた」と言う
    if (file.endsWith(".js")) try { runInContext(readPublic(file), page, { filename: file }); } catch (e) { stopped.push(`${file}: ${e.message}`); }
    element.onload();
  };
  let queue = Promise.resolve();   // 頼んだ順に走る
  const page = loadScript(BEFORE, {
    document: createStub({
      head: { append: (element) => { queue = queue.then(() => deliver(element)); } },
      createElement: (tag) => createStub(["script", "link"].includes(tag) ? { src: undefined, href: undefined, remove() {} } : tag === "button" ? { addEventListener: (type, press) => { if (type === "click") buttons.push(press); } } : {}),
    }),
    fetch: async (url) => new Response(readPublic(String(url).replace("./", ""))), AbortSignal, setTimeout: () => 0, clearTimeout() {}, matchMedia: () => createStub(), MutationObserver: class { observe() {} }, getComputedStyle: () => createStub(),
  });
  const nearby = page.KonjakuNearLate.create(createStub({ border: async () => null, copyTo: () => [0, 0], viewportEl: () => ({ point: TOMIOKA, range: 300 }), changed() {}, onNamesShown() {}, onHeightChange() {} }));
  nearby.show(true); nearby.place(TOMIOKA); nearby.load();
  await settle();
  const before = nearby.state().state, first = asked.length;
  if (before === "unreachable") { buttons.at(-1)(); await settle(); }
  return { nearby, page, before, after: nearby.state().state, isOnWalk: page.KonjakuWalk?.isNearWalk(TOMIOKA), again: asked.slice(first), stopped, parts: page.KonjakuNearLate.components.map((x) => x.slice(2)) };
};

const whole = await openNearby(null);

test("全部届けば、押さなくても出る", () => {
  assert.ok(whole.parts.length >= 10, `一覧を読めていない: ${whole.parts}`);
  assert.deepEqual([whole.before, whole.isOnWalk, whole.stopped], ["ok", true, []]);
});

for (const part of whole.parts) test(`${part} が 1 回だけ届かないとき、「調べ直す」1 回で直る`, async () => {
  const { before, after, isOnWalk, again, stopped } = await openNearby(part);
  assert.equal(before, "unreachable", "届いていないのに、読めないと言わない（この検査が何も見ていない）");
  assert.deepEqual({ after, isOnWalk, again, stopped }, { after: "ok", isOnWalk: true, again: [part], stopped: [] });
});

test("散歩道の番号に重ねると、目印の名とひとことを返す", () => {
  const { nearby, page } = whole, stop = { n: 6, name: "深川不動尊", ...TOMIOKA };
  const { landmark: [landmark] } = page.KonjakuWalk.mark({ walk: { stops: [stop] } }, [], () => [0, 0]);
  assert.deepEqual({ ...nearby.describeMark({ kind: "stop", landmark }) }, { name: "深川不動尊", detail: "散歩道の目印" });
});
