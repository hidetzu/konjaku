// 選ぶ列の、1 つの幅の計算と、押しの知らせ方。要素は作り物を使う。並べ替えと送りは、ブラウザで見る。
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createChoice, itemWidth } from "../../../public/components/choice/choice.js";

const visibleOf = (given) => given.width / itemWidth(given);
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual}（${expected} のはず）`);

test("幅: 全部入るなら等分し、いちばん広い幅で止める。ちょうど入るときも、切らない", () => {
  assert.equal(itemWidth({ width: 308, count: 7, min: 44, max: 56 }), 44);
  assert.equal(itemWidth({ width: 350, count: 7, min: 44, max: 56 }), 50);
  assert.equal(itemWidth({ width: 350, count: 3, min: 44, max: 56 }), 56);
  assert.equal(itemWidth({ width: 912, count: 8, min: 44, max: 80 }), 80);
});

test("幅: 入らないときは、端の 1 つがちょうど半分見える", () => {
  for (const [width, count, min, expected] of [[286, 9, 44, 6.5], [356, 9, 44, 7.5], [307, 7, 44, 6.5], [308, 7, 83.2, 3.5], [286, 9, 83.2, 2.5]])
    near(visibleOf({ width, count, min, max: 56 }), expected, `${width} に ${count} 個、min ${min}`);
});

test("幅: どの組でも、min を割らない。入らないときは、必ず続きが在る", () => {
  let cut = 0;
  for (let width = 40; width <= 960; width += 0.5) for (const count of [1, 2, 3, 7, 9]) for (const min of [44, 83.2]) for (const max of [56, 80]) {
    const item = itemWidth({ width, count, min, max }), label = JSON.stringify({ width, count, min, max, item });
    assert.ok(item >= min - 1e-9, `min を割った: ${label}`);
    assert.equal(item * count > width + 1e-9, count * min > width, `入るかどうかが違う: ${label}`);
    if (count * min > width && width >= min * 1.5) { near(width / item % 1, 0.5, label); cut++; }
  }
  assert.ok(cut > 100, "入らない組を見ていない（この検査は何も見ていない）");
});

const createElement = () => ({
  hidden: false, dataset: {}, attributes: {}, children: [], listeners: {}, clientWidth: 0, offsetWidth: 0,
  append(...added) { this.children = [...this.children.filter((child) => !added.includes(child)), ...added]; },
  setAttribute(name, value) { this.attributes[name] = value; },
  addEventListener(type, run) { this.listeners[type] = run; },
  closest() { return this; },
  set innerHTML(_) { assert.fail("字を HTML として入れた"); },
});
beforeEach(() => {
  globalThis.document = { createElement, activeElement: null };
  globalThis.ResizeObserver = class { observe() {} };
  globalThis.getComputedStyle = () => ({ paddingLeft: "0px", paddingRight: "0px" });
});
afterEach(() => { for (const name of ["document", "ResizeObserver", "getComputedStyle"]) delete globalThis[name]; });

const setUp = () => {
  const el = Object.assign(createElement(), { parentElement: createElement() }), told = [];
  const choice = createChoice(el, { onSelect: (key) => told.push(key) });
  return { el, told, choice, press: (key) => el.listeners.click({ target: el.children.find((button) => button.dataset.key === key) }),
    pressed: () => el.children.filter((button) => button.attributes["aria-pressed"] === "true").map((button) => button.dataset.key),
    shown: () => el.children.filter((button) => !button.hidden).map((button) => button.dataset.key) };
};
const items = (...keys) => keys.map((key) => ({ key, label: `<b>${key}</b>` }));

test("押すと知らせるだけで、選択は替えない。選んでいる物を押し直しても知らせる", () => {
  const { told, choice, press, pressed } = setUp();
  choice.render({ items: items("a", "b"), selected: "a" });
  press("b"); press("a");
  assert.deepEqual([told, pressed()], [["b", "a"], ["a"]]);
  choice.render({ items: items("a", "b"), selected: "b" }); assert.deepEqual(pressed(), ["b"]);
  for (const selected of [null, "z"]) { choice.render({ items: items("a", "b"), selected }); assert.deepEqual(pressed(), [], String(selected)); }
});

test("items に無い物は隠し、また渡せば同じボタンが出る。空なら、列ごと隠す", () => {
  const { el, choice, shown } = setUp();
  choice.render({ items: items("a", "b", "c"), selected: "b" });
  const first = [...el.children];
  choice.render({ items: items("a", "c"), selected: "b" }); assert.deepEqual(shown(), ["a", "c"]);
  choice.render({ items: [], selected: null }); assert.equal(el.hidden, true);
  choice.render({ items: items("a", "b", "c"), selected: null });
  assert.deepEqual([shown(), el.hidden, el.children.every((button) => first.includes(button))], [["a", "b", "c"], false, true]);
});

test("字は、渡された物をそのまま出し、渡し直せば替わる。2 行目が無ければ、その行を隠す", () => {
  const { el, choice } = setUp(), read = () => el.children[0].children.map((line) => line.hidden ? null : line.textContent);
  choice.render({ items: [{ key: "a", label: "<b>1936</b>", subLabel: "–42" }], selected: null }); assert.deepEqual(read(), ["<b>1936</b>", "–42"]);
  choice.render({ items: [{ key: "a", label: "1945" }], selected: null }); assert.deepEqual(read(), ["1945", null]);
});
