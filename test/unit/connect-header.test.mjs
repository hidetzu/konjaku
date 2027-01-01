// 上の帯のつなぎ。控え、ページ全体の押しと Esc、明るさが、帯へ渡るか。帯と document は作り物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { connectHeader } from "../../public/pages/connect-header.js";
import { writeTheme } from "../../public/infra/theme-memory.js";
import { loadScript } from "./lib.mjs";

const createListener = () => { const runs = {}; return { listen: (type, run) => { runs[type] = run; }, send: (type, event) => runs[type](event) }; };
const setUp = (t, { theme, list = [], ok = true } = {}) => {
  const page = createListener(), windowEvents = createListener(), inHeader = createListener(), log = [], saved = { ok, list }, dataset = theme ? { theme } : {};
  const given = { document: { documentElement: { dataset }, addEventListener: page.listen }, addEventListener: windowEvents.listen, customElements: { get: () => true } };
  Object.assign(globalThis, given); t.after(() => { for (const name of Object.keys(given)) delete globalThis[name]; });
  const note = (name) => (...args) => { log.push([name, ...args]); };
  const header = { isMenuOpen: false, setSavedCount: note("件数"), setTheme: note("明るさ"), closeMenu: note("閉じる"), notePointerDown: note("押した"), addEventListener: inHeader.listen };
  const { drawSavedCount } = connectHeader(header, { savedPlaces: { load: () => saved, watch: (run) => windowEvents.listen("控えが変わった", run) }, writeTheme: note("残す") });
  return { page, windowEvents, inHeader, header, log, saved, dataset, drawSavedCount };
};

test("件数は、初めと、控えが変わったとき、「戻る」で出たとき、頼まれたときに、数え直して渡す。読めなければ言わない", (t) => {
  const { windowEvents, log, saved, drawSavedCount } = setUp(t);
  const look = () => log.splice(0).filter(([name]) => name === "件数").map(([, ...given]) => given);
  assert.deepEqual(look(), [[0, "保存した場所 0 件"]]);
  saved.list = [{}, {}]; windowEvents.send("控えが変わった"); assert.deepEqual(look(), [[2, "保存した場所 2 件"]]);
  saved.list = [{}]; windowEvents.send("pageshow"); assert.deepEqual(look(), [[1, "保存した場所 1 件"]]);
  saved.ok = false; drawSavedCount(); assert.deepEqual(look(), [[null, "保存した場所"]]);
});

test("ページのどこかが押されたら渡す。Esc は、メニューが開いているときだけ閉じて、焦点を戻す。ほかの鍵では閉じない", (t) => {
  const { page, header, log } = setUp(t), target = {}; log.length = 0;
  page.send("pointerdown", { target }); assert.deepEqual(log.splice(0), [["押した", target]]);
  page.send("keydown", { key: "Escape" }); header.isMenuOpen = true; page.send("keydown", { key: "a" }); assert.deepEqual(log, []);
  page.send("keydown", { key: "Escape" }); assert.deepEqual(log, [["閉じる", { isFocusReturned: true }]]);
});

test("明るさは、もう当ててある物を見せ、選ばれたら、当てて残す。端末に合わせるなら、固定を外す", (t) => {
  for (const [theme, shown] of [[undefined, "auto"], ["dark", "dark"]]) assert.deepEqual(setUp(t, { theme }).log.at(-1), ["明るさ", shown]);
  const { inHeader, log, dataset } = setUp(t); log.length = 0;
  for (const [value, fixed] of [["light", { theme: "light" }], ["dark", { theme: "dark" }], ["auto", {}]]) {
    inHeader.send("themechange", { detail: { value } });
    assert.deepEqual([log.splice(0), dataset], [[["残す", value]], fixed]);
  }
});

// 残す口と、描く前に当てる script は、別のファイルが同じ鍵を持つ
test("残した明るさを、次に開いた画面が、描く前に当てる。置き場に触れない端末でも止まらない", (t) => {
  const kept = new Map(), storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) };
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (original) Object.defineProperty(globalThis, "localStorage", original); else delete globalThis.localStorage; });
  const open = (localStorage) => {
    let fixed = null;
    loadScript("pages/theme.js", { localStorage, document: { documentElement: { setAttribute: (name, value) => { fixed = `${name}=${value}`; }, removeAttribute: () => { fixed = null; } } } });
    return fixed;
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  for (const [theme, fixed] of [["dark", "data-theme=dark"], ["light", "data-theme=light"], ["auto", null]]) { writeTheme(theme); assert.equal(open(storage), fixed); }
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("触れない"); } });
  writeTheme("dark"); assert.equal(open({ getItem: () => { throw new Error("触れない"); } }), null);
});
