// 上の帯の振る舞いと、要素の中身。要素は作り物を使う。本当に開くこと、焦点、並びは、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { band } from "../../../scripts/build-band.mjs";
import { createHeaderBehavior, defineHeader } from "../../../public/components/header/header.js";

// ---- 振る舞い。頼まれたことを、起きた順に並べる ----
const setUp = ({ isOpen = false } = {}) => {
  const log = [], menu = { isOpen }, note = (name) => (...given) => { log.push([name, ...given]); };
  const header = createHeaderBehavior({
    drawStar: ({ mark, count, label }) => log.push([mark, count, label]), drawTheme: note("明るさ"),
    isMenuOpen: () => menu.isOpen, closeMenu: () => { menu.isOpen = false; log.push(["閉じる"]); }, focusMenu: note("焦点"), tell: note("知らせる") });
  return { header, log };
};

test("件数が在れば印を塗り、0 件は 0 と書く。読めないときは、0 件と言わない", () => {
  const { header, log } = setUp();
  for (const count of [null, 0, 1, 12]) header.setSavedCount(count, "字");
  assert.deepEqual(log, [["☆", "", "字"], ["☆", "0", "字"], ["★", "1", "字"], ["★", "12", "字"]]);
});

test("明るさは、知っている 3 つだけを知らせる。知らない値を渡されたら、端末に合わせると見せる", () => {
  const { header, log } = setUp();
  for (const theme of ["auto", "light", "dark", "sepia", null]) header.setTheme(theme);
  assert.deepEqual(log.splice(0).map(([, theme]) => theme), ["auto", "light", "dark", "auto", "auto"]);
  for (const theme of ["auto", "light", "dark", "sepia", ""]) header.chooseTheme(theme);
  assert.deepEqual(log, ["auto", "light", "dark"].map((value) => ["知らせる", "themechange", { value }]));
});

test("メニューを閉じても、焦点は、頼まれたときだけ戻す。閉じていれば、何もしない", () => {
  for (const [close, expected] of [[(header) => header.pressOutside(), [["閉じる"]]], [(header) => header.closeMenu(), [["閉じる"]]], [(header) => header.closeMenu({ isFocusReturned: true }), [["閉じる"], ["焦点"]]]]) {
    const { header, log } = setUp({ isOpen: true });
    close(header); close(header);
    assert.deepEqual(log, expected);
  }
});

// ---- 要素。作り物の HTMLElement の上に作る。中に在る物は、画面へ書く帯の字から読む ----
const createPart = (children = []) => ({
  listeners: new Map(), attributes: {}, textContent: "", hidden: true, open: false, isFocused: false,
  addEventListener(type, run, { signal }) { if (signal.aborted) return; this.listeners.set(type, run); signal.addEventListener("abort", () => this.listeners.delete(type)); },
  setAttribute(name, value) { this.attributes[name] = value; }, focus() { this.isFocused = true; },
  contains(other) { return other === this || children.includes(other); },
});
const defineInNode = (t) => {
  const defined = new Map(), html = band({ here: "./" });
  const button = createPart(), parts = new Map([[".menu__btn", button], [".menu", createPart([button])]]);
  class FakeElement {
    told = [];
    querySelector(selector) {
      if (!html.includes(selector.startsWith("#") ? `id="${selector.slice(1)}"` : `class="${selector.slice(1)}"`)) return null;
      if (!parts.has(selector)) parts.set(selector, createPart());
      return parts.get(selector);
    }
    dispatchEvent({ type, detail, bubbles }) { this.told.push([type, detail.value, bubbles]); }
  }
  const given = { HTMLElement: FakeElement, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } };
  Object.assign(globalThis, given); t.after(() => { for (const name of Object.keys(given)) delete globalThis[name]; });
  defineHeader(); defineHeader();
  const el = new (defined.get(html.match(/<(konjaku-[\w-]+)/)[1]))(); el.connectedCallback();
  const part = (selector) => el.querySelector(selector);
  return { el, part, choose: (value) => part("#themeSelect").listeners.get("change")?.({ target: { value } }) };
};

test("要素: 渡されるまで、HTML の字を替えず、明るさの口も出さない。渡されたら、帯の中の決まった所へ書く", (t) => {
  const { el, part } = defineInNode(t);
  assert.deepEqual([part("#starMark").textContent, part("#star").attributes, part("#theme").hidden], ["", {}, true]);
  el.setSavedCount(3, "3 件"); el.setTheme("dark");
  assert.deepEqual([part("#starMark").textContent, part("#starCount").textContent, part("#star").attributes], ["★", "3", { "aria-label": "3 件" }]);
  assert.deepEqual([part("#themeSelect").value, part("#theme").hidden], ["dark", false]);
});

test("要素: 明るさを選ぶと 1 回知らせる。イベントは親へ上がらない", (t) => {
  const { el, choose } = defineInNode(t);
  choose("light"); assert.deepEqual(el.told, [["themechange", "light", false]]);
});

test("要素: メニューの外が押されたら閉じ、中なら閉じない。頼まれれば、開いた口へ焦点を戻す", (t) => {
  const { el, part } = defineInNode(t), menu = part(".menu"), button = part(".menu__btn");
  menu.open = true; el.notePointerDown(button); assert.ok(el.isMenuOpen, "中を押したのに閉じた");
  el.notePointerDown(part("#star")); assert.deepEqual([el.isMenuOpen, button.isFocused], [false, false], "帯の中でも、メニューの外なら閉じる");
  menu.open = true; el.closeMenu({ isFocusReturned: true }); assert.deepEqual([el.isMenuOpen, button.isFocused], [false, true]);
});

test("要素: メニューを開いたまま外すと、何も知らせない。付け直すと、外を押して閉じ、明るさも 1 回だけ知らせる", (t) => {
  const { el, part, choose } = defineInNode(t);
  part(".menu").open = true; el.disconnectedCallback(); choose("light"); assert.deepEqual(el.told, []);
  el.connectedCallback(); assert.ok(el.isMenuOpen, "外して付けただけで閉じた");
  el.notePointerDown(part("#star")); assert.ok(!el.isMenuOpen, "付け直したあと、閉じない");
  choose("light"); assert.equal(el.told.length, 1);
});
