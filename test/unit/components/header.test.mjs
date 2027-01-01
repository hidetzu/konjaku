// 上の帯の振る舞いと、要素の中身。要素は作り物を使う。本当に開くこと、焦点、並びは、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { band } from "../../../scripts/build-band.mjs";
import { createHeaderBehavior, defineHeader } from "../../../public/components/header/header.js";

// ---- 振る舞い。頼まれたことを、起きた順に並べる ----
const setUp = ({ isOpen = false, isTaken = false } = {}) => {
  const log = [], menu = { isOpen }, note = (name) => (...given) => { log.push([name, ...given]); };
  const header = createHeaderBehavior({
    drawStar: ({ mark, count, label }) => log.push([mark, count, label]), drawTheme: note("明るさ"), drawBack: note("戻る先"),
    isMenuOpen: () => menu.isOpen, closeMenu: () => { menu.isOpen = false; log.push(["閉じる"]); }, focusMenu: note("焦点"),
    tell: (type, detail) => { log.push([type, ...(detail ? [detail] : [])]); return isTaken; } });
  return { header, log };
};

test("件数は、字と読み上げの両方で言う。読めないときは、0 件と言わない", () => {
  const { header, log } = setUp();
  for (const count of [null, 0, 1, 12]) header.setSavedCount(count);
  assert.deepEqual(log, [["☆", "", "保存した場所"], ["☆", "0", "保存した場所 0 件"], ["★", "1", "保存した場所 1 件"], ["★", "12", "保存した場所 12 件"]]);
});

test("明るさは、知っている 3 つだけを知らせる。知らない値を渡されたら、端末に合わせると見せる", () => {
  const { header, log } = setUp();
  for (const theme of ["auto", "light", "dark", "sepia", null]) header.setTheme(theme);
  assert.deepEqual(log.splice(0).map(([, theme]) => theme), ["auto", "light", "dark", "auto", "auto"]);
  for (const theme of ["auto", "light", "dark", "sepia", ""]) header.chooseTheme(theme);
  assert.deepEqual(log, ["auto", "light", "dark"].map((value) => ["themechange", { value }]));
});

test("メニューは、外を押すと閉じるだけ、Esc なら焦点も戻す。閉じていれば、どちらも何もしない", () => {
  for (const [name, expected] of [["pressOutside", [["閉じる"]]], ["pressEscape", [["閉じる"], ["焦点"]]]]) {
    const { header, log } = setUp({ isOpen: true });
    header[name](); header[name]();
    assert.deepEqual(log, expected, name);
  }
});

test("戻る道は、画面が引き受けたときだけリンクを止める。別のタブで開く押し方では、画面に聞かない", () => {
  for (const [isTaken, isPlain, isStopped, told] of [[true, true, true, 1], [false, true, false, 1], [true, false, false, 0]]) {
    const { header, log } = setUp({ isTaken });
    assert.equal(header.pressBack({ isPlain }), isStopped); assert.equal(log.length, told);
  }
  const { header, log } = setUp(); header.setBackTo("./?lat=1"); assert.deepEqual(log, [["戻る先", "./?lat=1"]]);
});

// ---- 要素。作り物の HTMLElement の上に作る。中に在る物は、画面へ書く帯の字から読む ----
const createPart = (children = []) => ({
  listeners: new Map(), attributes: {}, textContent: "", hidden: true, open: false, isFocused: false,
  addEventListener(type, run, { signal }) { this.listeners.set(type, run); signal.addEventListener("abort", () => this.listeners.delete(type)); },
  setAttribute(name, value) { this.attributes[name] = value; }, focus() { this.isFocused = true; },
  contains(other) { return other === this || children.includes(other); },
});
const defineInNode = (t, { back } = {}) => {
  const defined = new Map(), html = band({ here: "./", back });
  const has = (selector) => html.includes(selector.startsWith("#") ? `id="${selector.slice(1)}"` : `class="${selector.slice(1)}"`);
  const button = createPart(), parts = new Map([[".menu__btn", button], [".menu", createPart([button])]]);
  class FakeElement {
    told = []; taken = [];
    querySelector(selector) {
      if (!has(selector)) return null;
      if (!parts.has(selector)) parts.set(selector, createPart());
      return parts.get(selector);
    }
    dispatchEvent({ type, detail, bubbles, cancelable }) { this.told.push([type, detail?.value, bubbles]); return !(cancelable && this.taken.includes(type)); }
  }
  const given = { HTMLElement: FakeElement, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } };
  Object.assign(globalThis, given); t.after(() => { for (const name of Object.keys(given)) delete globalThis[name]; });
  defineHeader(); defineHeader();
  const el = new (defined.get("konjaku-header"))(); el.connectedCallback();
  return { el, part: (selector) => el.querySelector(selector), send: (selector, type, event = {}) => el.querySelector(selector).listeners.get(type)?.(event) };
};
const createPress = (given = {}) => ({ button: 0, isStopped: false, preventDefault() { this.isStopped = true; }, ...given });

test("要素: 渡されるまで、HTML の字を替えず、明るさの口も出さない。渡されたら、帯の中の決まった所へ書く", (t) => {
  const { el, part } = defineInNode(t, { back: ["./", "地図"] });
  assert.deepEqual([part("#starMark").textContent, part("#star").attributes, part("#theme").hidden], ["", {}, true]);
  el.setSavedCount(3); el.setTheme("dark"); el.setBackTo("./?lat=1");
  assert.deepEqual([part("#starMark").textContent, part("#starCount").textContent, part("#star").attributes], ["★", "3", { "aria-label": "保存した場所 3 件" }]);
  assert.deepEqual([part("#themeSelect").value, part("#theme").hidden, part("#phoneBack").href], ["dark", false, "./?lat=1"]);
});

test("要素: 明るさを選ぶと 1 回知らせる。イベントは親へ上がらない。外れたら聞かず、付け直すと、また 1 回だけ知らせる", (t) => {
  const { el, send } = defineInNode(t), choose = () => send("#themeSelect", "change", { target: { value: "light" } });
  choose(); assert.deepEqual(el.told.splice(0), [["themechange", "light", false]]);
  el.disconnectedCallback(); choose(); assert.deepEqual(el.told, []);
  el.connectedCallback(); choose(); assert.equal(el.told.length, 1);
});

test("要素: 戻る道は、ふつうの押しだけを知らせ、引き受けられたら止める。外れたら聞かない", (t) => {
  const { el, send } = defineInNode(t, { back: ["./saved", "保存した場所"] });
  const free = createPress(); send("#phoneBack", "click", free); assert.deepEqual([free.isStopped, el.told.length], [false, 1]);
  el.taken.push("back");
  for (const given of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) { const event = createPress(given); send("#phoneBack", "click", event); assert.ok(!event.isStopped, JSON.stringify(given)); }
  assert.equal(el.told.length, 1);
  const taken = createPress(); send("#phoneBack", "click", taken); assert.ok(taken.isStopped);
  el.disconnectedCallback(); send("#phoneBack", "click", createPress()); assert.equal(el.told.length, 2);
});

test("要素: メニューの外が押されたら閉じ、中なら閉じない。Esc なら、開いた口へ焦点を戻す", (t) => {
  const { el, part } = defineInNode(t), menu = part(".menu"), button = part(".menu__btn");
  menu.open = true; el.notePointerDown(button); assert.ok(el.isMenuOpen, "中を押したのに閉じた");
  el.notePointerDown(part("#star")); assert.deepEqual([el.isMenuOpen, button.isFocused], [false, false], "帯の中でも、メニューの外なら閉じる");
  menu.open = true; el.noteEscape(); assert.deepEqual([el.isMenuOpen, button.isFocused], [false, true]);
});
