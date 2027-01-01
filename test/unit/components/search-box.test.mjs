// 検索欄の、開け閉め、キー、知らせ方。要素は作り物を使う。焦点、変換、幅は、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSearchBoxBehavior, defineSearchBox } from "../../../public/components/search-box/search-box.js";

const createElement = () => ({
  value: "", hidden: false, attributes: {}, children: [], listeners: {}, textContent: "", scrollTop: 0, clientHeight: 100, offsetTop: 0, offsetHeight: 44, blurred: 0,
  setAttribute(name, value) { this.attributes[name] = value; },
  removeAttribute(name) { delete this.attributes[name]; },
  addEventListener(type, run, { signal }) { this.listeners[type] = run; signal.addEventListener("abort", () => delete this.listeners[type]); },
  replaceChildren(...children) { this.children = children; children.forEach((child, i) => { child.offsetTop = i * 44; }); },
  closest() { return this; },
  blur() { this.blurred++; },
  set innerHTML(_) { assert.fail("字を HTML として入れた"); },
});
// 作り物の HTMLElement の上に作る。登録は 2 回しても、1 回と同じ
const defined = new Map();
class FakeElement {
  told = []; parts = { input: createElement(), message: createElement(), list: Object.assign(createElement(), { hidden: true }) };
  constructor() { Object.assign(this, { listeners: {}, addEventListener: createElement().addEventListener }); }
  querySelector(selector) { return this.parts[selector.replace(".search-box__", "")]; }
  contains(other) { return other === this || Object.values(this.parts).some((part) => part === other || part.children.includes(other)); }
  dispatchEvent({ type, detail, bubbles }) { assert.equal(bubbles, false, "親へ上がる"); this.told.push([type, ...Object.values(detail ?? {})]); }
}
Object.assign(globalThis, { document: { createElement }, HTMLElement: FakeElement, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } });
defineSearchBox(); defineSearchBox();

const setUp = (value = "") => {
  const box = new (defined.get("konjaku-search-box"))(), el = box, { told } = box, { input, message, list } = box.parts;
  input.value = value; box.connectedCallback();
  const send = (target, type, given = {}) => {
    const event = { isPrevented: false, isStopped: false, preventDefault() { this.isPrevented = true; }, stopPropagation() { this.isStopped = true; }, ...given };
    target.listeners[type](event); return event;
  };
  return { input, message, list, told, box,
    type: (text) => { input.value = text; send(input, "input"); },
    key: (key, given) => send(input, "keydown", { key, ...given }),
    enter: () => send(el, "submit"),
    press: (i) => send(list, "click", { target: list.children[i] }),
    // 開いている物と、選んでいる候補。読み上げに渡す属性からだけ読む
    look: () => {
      const active = list.children.find((row) => row.id === input.attributes["aria-activedescendant"]);
      assert.equal(input.attributes["aria-expanded"], String(!list.hidden && list.children.length > 0), "開いたことを言う印が、一覧と違う");
      assert.deepEqual(list.children.filter((row) => row.attributes["aria-selected"] === "true"), active ? [active] : [], "選んでいる印が、欄の指す物と違う");
      return { rows: list.hidden ? [] : list.children.map((row) => row.textContent), active: active?.textContent ?? null, message: message.textContent };
    } };
};
const candidates = (...keys) => keys.map((key) => ({ key, label: `<b>${key}</b>` }));
const CLOSED = { rows: [], active: null, message: "" };

test("Enter で、前後の空きを除いた字を渡す。前の候補と 1 行は、先に閉じる", () => {
  const { box, enter, type, told, look } = setUp();
  type("  豊洲　"); told.length = 0;
  box.render({ candidates: candidates("a"), message: "字" });
  assert.equal(enter().isPrevented, true, "ページを読み込み直してしまう");
  assert.deepEqual([told, look()], [[["ask", "豊洲"]], CLOSED]);
});

test("空のまま Enter を押すと、探さずに閉じる。閉じた物が在れば、画面へ知らせる", () => {
  for (const [content, expected] of [[{}, []], [{ candidates: candidates("a") }, [["edit"]]], [{ message: "字" }, [["edit"]]]]) {
    const { box, enter, told, look } = setUp("  ");
    box.render(content); enter();
    assert.deepEqual([told, look()], [expected, CLOSED], JSON.stringify(content));
  }
});

test("打ち直すと閉じて知らせる。同じ字のままの合図では、何もしない", () => {
  const { box, type, enter, told, look } = setUp();
  type("豊洲"); enter(); told.length = 0;
  type("豊洲"); type("豊洲 ");
  assert.deepEqual(told, [], "変換を確定しただけで、待っている返事を捨てた");
  box.render({ candidates: candidates("a") }); type("豊洲");
  assert.deepEqual([told, look().rows], [[], ["<b>a</b>"]]);
  type("豊");
  assert.deepEqual([told, look()], [[["edit"]], CLOSED]);
  type(""); assert.deepEqual(told, [["edit"], ["edit"]], "× で消したことを知らせない");
});

test("画面が入れた字は、打ち直しと見ない。渡さなければ、欄の字は替わらない", () => {
  const { box, input, type, told } = setUp();
  type("豊洲"); told.length = 0;
  box.render({ message: "字" }); assert.equal(input.value, "豊洲");
  box.render({ text: "豊洲六丁目" }); assert.equal(input.value, "豊洲六丁目");
  type("豊洲六丁目"); assert.deepEqual(told, []);
  box.render({ text: "" }); assert.equal(input.value, "");
});

test("↓ ↑ は候補を 1 つずつ選び、端で回る。Enter で、選んだ物の key だけを渡す", () => {
  const { box, key, enter, told, look, input } = setUp("豊洲");
  box.render({ candidates: candidates("a", "b", "c") });
  const walk = (...keys) => keys.map((name) => { assert.equal(key(name).isPrevented, true, "欄の中の印が動く"); return look().active; });
  assert.deepEqual(walk("ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp"), ["<b>a</b>", "<b>b</b>", "<b>c</b>", "<b>a</b>", "<b>c</b>"]);
  enter();
  assert.deepEqual([told, look(), input.value, input.blurred], [[["choose", "c"]], CLOSED, "豊洲", 1]);
  box.render({ candidates: candidates("a", "b", "c") });
  assert.equal(look().active, null, "閉じる前に選んでいた候補が、次の一覧で選ばれたまま");
  assert.deepEqual(walk("ArrowUp"), ["<b>c</b>"], "↑ から始めると、いちばん下");
});

test("候補が無ければ、↓ ↑ はブラウザに任せる", () => {
  const { box, key } = setUp();
  box.render({ message: "字" });
  for (const name of ["ArrowDown", "ArrowUp"]) assert.equal(key(name).isPrevented, false);
});

test("選んでいる候補が、一覧の見える所に入るまで送る", () => {
  const { box, key, list } = setUp();
  box.render({ candidates: candidates("a", "b", "c", "d") });
  const tops = ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp", "ArrowUp"].map((name) => { key(name); return list.scrollTop; });
  assert.deepEqual(tops, [0, 0, 32, 76, 76, 44, 0]);
});

test("Esc は、開いていれば閉じるだけで、ほかへ渡さない。閉じていれば、ブラウザに任せる", () => {
  for (const content of [{ candidates: candidates("a") }, { message: "字" }, { candidates: candidates("a"), message: "字" }]) {
    const { box, key, told, look, input } = setUp("豊洲");
    box.render(content);
    const first = key("Escape");
    assert.deepEqual([first.isPrevented, first.isStopped, told, look(), input.value, input.blurred], [true, true, [["edit"]], CLOSED, "豊洲", 0]);
    const second = key("Escape");
    assert.deepEqual([second.isPrevented, second.isStopped, told.length], [false, false, 1]);
  }
});

test("変換に使われたキーは、受けない", () => {
  for (const given of [{ isComposing: true }, { keyCode: 229 }]) for (const name of ["ArrowDown", "ArrowUp", "Escape", "Enter"]) {
    const { box, key, told, look } = setUp("豊洲");
    box.render({ candidates: candidates("a", "b") });
    const event = key(name, given);
    assert.deepEqual([event.isPrevented, event.isStopped, told, look()], [false, false, [], { rows: ["<b>a</b>", "<b>b</b>"], active: null, message: "" }], `${name} ${JSON.stringify(given)}`);
  }
});

test("候補を押すと、閉じて、欄から焦点を外し、key だけを渡す", () => {
  const { box, press, told, look, input } = setUp("豊洲");
  box.render({ candidates: candidates("a", "b") });
  press(1);
  assert.deepEqual([told, look(), input.value, input.blurred], [[["choose", "b"]], CLOSED, "豊洲", 1]);
});

test("渡さない候補と 1 行は閉じる。描き直しても、選んでいる候補は、在れば残る", () => {
  const { box, key, look, told } = setUp();
  box.render({ candidates: candidates("a", "b"), message: "字" }); key("ArrowDown"); key("ArrowDown");
  box.render({ candidates: candidates("b", "c") });
  assert.deepEqual(look(), { rows: ["<b>b</b>", "<b>c</b>"], active: "<b>b</b>", message: "" });
  box.render({ candidates: candidates("c") }); assert.equal(look().active, null);
  box.render({}); assert.deepEqual([look(), told], [CLOSED, []], "画面が閉じたのに、画面へ知らせた");
});

test("同じ 1 行のまま描き直しても、読み上げ直さない。閉じてから出せば、また読み上げる", () => {
  const { box, message } = setUp(), written = [];
  let text = "";
  Object.defineProperty(message, "textContent", { get: () => text, set(next) { text = next; written.push(next); } });
  for (const content of [{ message: "字" }, { message: "字", candidates: candidates("a") }, {}, { message: "字" }]) box.render(content);
  assert.deepEqual(written, ["字", "", "字"]);
});

test("欄が 2 つ在っても、一覧と候補の id は重ならない", () => {
  const boxes = [setUp(), setUp()];
  for (const { box } of boxes) box.render({ candidates: candidates("a", "b") });
  const ids = boxes.flatMap(({ list }) => [list.id, ...list.children.map((row) => row.id)]);
  assert.equal(new Set(ids).size, 6);
  for (const { input, list } of boxes) assert.equal(input.attributes["aria-controls"], list.id);
});

test("外を押したと渡されたら、知らせずに閉じる。欄か候補の中なら、閉じない", () => {
  const { box, input, list, told, look } = setUp("豊洲");
  box.render({ candidates: candidates("a"), message: "字" });
  for (const target of [box, input, list, list.children[0]]) box.notePointerDown(target);
  assert.equal(look().rows.length, 1, "中を押したのに閉じた");
  box.notePointerDown(createElement()); assert.deepEqual([look(), told], [CLOSED, []]);
});

test("候補を選びかけ、打ちかけのまま外しても、聞き手が残らない。付け直すと、続きから動く", () => {
  const { box, input, list, key, enter, type, told, look } = setUp();
  type("豊洲"); box.render({ candidates: candidates("a", "b"), message: "字" }); key("ArrowDown"); told.length = 0;
  box.disconnectedCallback(); assert.deepEqual([box, input, list].map(({ listeners }) => Object.keys(listeners)), [[], [], []]);
  const { id } = list; box.connectedCallback();
  assert.deepEqual([look(), list.id], [{ rows: ["<b>a</b>", "<b>b</b>"], active: "<b>a</b>", message: "字" }, id]);
  type("豊洲"); assert.deepEqual(told, [], "付け直しただけで、打ち直しと見た");
  key("ArrowDown"); enter(); assert.deepEqual([told, look()], [[["choose", "b"]], CLOSED]);
  type("豊"); assert.deepEqual(told.slice(1), [["edit"]]);
});

test("振る舞いは、DOM が無くても動く。描く物と知らせる物を、この順に渡す", () => {
  const log = [], box = createSearchBoxBehavior({ tell: (type, detail) => log.push([type, detail]), view: {
    draw: ({ candidates, message }) => log.push(["描く", candidates.length, message]), drawActive: (at) => log.push(["選ぶ", at]), setText: (text) => log.push(["字", text]), blur: () => log.push(["外す"]) } });
  const take = () => log.splice(0);
  box.start(" 豊洲 "); box.edit("豊洲"); assert.deepEqual(take(), []);
  box.render({ text: "深川", candidates: candidates("a", "b") }); assert.deepEqual(take(), [["字", "深川"], ["描く", 2, ""], ["選ぶ", -1]]);
  assert.deepEqual([box.pressKey({ key: "ArrowUp", isConverting: false }), take()], [{ isTaken: true, isStopped: false }, [["選ぶ", 1]]]);
  box.pressRow(5); box.pressRow(-1); assert.deepEqual(take(), [], "無い候補を選んだ");
  box.submit("深川"); assert.deepEqual(take(), [["描く", 0, ""], ["選ぶ", -1], ["外す"], ["choose", { key: "b" }]]);
  box.submit(" 深川 "); assert.deepEqual(take(), [["描く", 0, ""], ["選ぶ", -1], ["ask", { text: "深川" }]]);
});

test("部品が探す class と、付ける class は、部品の CSS に在る", () => {
  const read = (end) => readFileSync(new URL(`../../../public/components/search-box/search-box.${end}`, import.meta.url), "utf8");
  for (const name of ["search-box", ...["input", "message", "list", "item"].map((part) => `search-box__${part}`)]) {
    assert.match(read("css"), new RegExp(`^\\.${name}[{,]`, "m"), name);
  }
});
