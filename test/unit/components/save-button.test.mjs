// 残すボタンの、印の見せ方と、押しの知らせ方。要素は作り物を使う。焦点と、置いた所での並びは、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSaveButtonBehavior, defineSaveButton } from "../../../public/components/save-button/save-button.js";

test("出すときだけ、印を渡す。隠すときは、印を前のまま残す。押しは、そのつど 1 回知らせる", () => {
  const log = [], behavior = createSaveButtonBehavior({ view: { show: (isShown) => log.push(isShown), drawSaved: (look) => log.push(look) }, tell: (type) => log.push(type) });
  behavior.render({ isShown: true, isSaved: true, mark: "A" }); behavior.render({ isShown: false, isSaved: false, mark: "B" }); behavior.press(); behavior.press();
  assert.deepEqual(log, [true, { isSaved: true, mark: "A" }, false, "press", "press"]);
});

test("要素: 中のボタンの隠す・押した形・印だけを替え、字には触らない。外すと聞くのをやめ、付け直すと 1 回ずつ知らせる", () => {
  const given = [], mark = { textContent: "B" }, attributes = {}, before = [globalThis.HTMLElement, globalThis.customElements], registered = new Map();
  const button = { hidden: true, focus: (how) => given.push(how), setAttribute: (name, value) => { attributes[name] = value; }, querySelector: (selector) => (selector === "[aria-hidden]" ? mark : null) };
  globalThis.HTMLElement = class extends globalThis.EventTarget { querySelector(selector) { return selector === "button" ? button : null; } };
  globalThis.customElements = { get: (tag) => registered.get(tag), define: (tag, made) => { assert.ok(!registered.has(tag)); registered.set(tag, made); } };
  try {
    defineSaveButton(); defineSaveButton();
    const el = new (registered.get("konjaku-save-button"))(), told = [];
    const click = (isOnButton) => { const event = new globalThis.Event("click"); Object.defineProperty(event, "target", { value: { closest: () => (isOnButton ? button : null) } }); el.dispatchEvent(event); };
    el.addEventListener("press", ({ bubbles }) => told.push(bubbles));
    el.connectedCallback(); el.render({ isShown: true, isSaved: true, mark: "A" }); el.focus();
    assert.deepEqual([button.hidden, attributes, mark.textContent, given], [false, { "aria-pressed": "true" }, "A", [{ preventScroll: true }]]);
    click(true); click(false); assert.deepEqual(told, [false]);
    el.disconnectedCallback(); click(true); assert.equal(told.length, 1);
    el.connectedCallback(); click(true); assert.equal(told.length, 2);
  } finally { [globalThis.HTMLElement, globalThis.customElements] = before; }
});
