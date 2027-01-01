// くわしく画面の節を、もう一度描いたとき。押して選んだ年代と、届いていないほうの中身が残ること。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPhotosSection } from "../../../public/pages/deep/photos.js";
import { createWhySection } from "../../../public/pages/deep/why.js";

// 子の並びと、押したときの動きだけを持つ、偽の要素
class FakeElement {
  kids = []; parent = null; hidden = false; textContent = ""; attributes = {}; style = {}; listeners = {}; found = {}; html = "";
  classes = new Set();
  classList = { toggle() {}, add: (name) => this.classes.add(name), remove: (name) => this.classes.delete(name) };
  get className() { return [...this.classes].join(" "); }
  set className(names) { this.classes = new Set(names.split(" ").filter(Boolean)); }
  get innerHTML() { return this.html; }
  set innerHTML(html) { this.html = html; this.found = {}; this.kids = []; }   // 前の中身は、外れる
  querySelector(selector) { return (this.found[selector] ??= new FakeElement()); }
  insertAdjacentHTML(_at, html) { this.html += html; }
  moveTo(point) { this.point = point; }
  show(given) { this.given = given; }
  get children() { return this.kids; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  click() { this.listeners.click(); }
  querySelectorAll() { return []; }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((one) => one !== this); this.parent = null; }
  adopt(rows) { for (const row of rows) { row.remove?.(); row.parent = this; } return rows; }
  append(...rows) { this.kids = [...this.kids, ...this.adopt(rows)]; }
  prepend(...rows) { this.kids = [...this.adopt(rows), ...this.kids]; }
  replaceChildren(...rows) { this.kids = this.adopt(rows); }
}
globalThis.document = { createElement: () => new FakeElement() };
const createRoot = () => { const parts = {}; return { parts, querySelector: (selector) => (parts[selector] ??= new FakeElement()) }; };
const say = (element, text) => { element.textContent = text; element.hidden = !text; };

const POINT = { lon: 139.7967, lat: 35.6553 };
const landCover = { state: "absent", value: null, reason: null, evidence: null };
const historyOf = (...remaining) => ({ eras: ["1961", "1974", "1984"].map((key) => ({ key, answer: remaining.includes(key)
  ? { state: "ok", value: true } : { state: "unreachable", value: null, reason: null } })) });
const openPhotos = () => {
  const root = createRoot(), section = createPhotosSection(root, { photoImages: { of: (key) => ({ zoom: 16, urlAt: () => `example.test/${key}` }) }, say });
  const buttons = () => root.parts["#photoEras"].children, frame = () => root.parts["#photoThen"], win = () => frame().querySelector(".frame__win"), map = () => win().children[0];
  return { draw: (...remaining) => section.render({ point: POINT, landCover, photoHistory: historyOf(...remaining) }),
    press: (index) => buttons()[index].click(), shown: () => map().given.photo.key,
    pressed: () => buttons().map((button) => button.attributes["aria-pressed"]).join() };
};

test("写真: 押して選んだ年代は、もう一度描いても、増えた年代が前に入っても、そのまま", () => {
  const { draw, press, shown, pressed } = openPhotos();
  draw("1974", "1984");
  assert.equal(shown(), "1974");
  press(1);
  assert.equal(shown(), "1984");
  draw("1961", "1974", "1984");
  assert.deepEqual([shown(), pressed()], ["1984", "false,false,true,false"]);
});

test("写真: 押していなければ、はじめの 1 枚。選んだ年代が並びから消えたときも、はじめの 1 枚", () => {
  const { draw, press, shown } = openPhotos();
  draw("1974");
  draw("1961", "1974");
  assert.equal(shown(), "1961");
  press(1);
  draw("1961");
  assert.equal(shown(), "1961");
});

const story = { value: "台地・段丘", evidence: {}, artificial: null }, unread = { value: null };
const openWhy = () => {
  const root = createRoot(), section = createWhySection(root, { fold: (heading, contents) => { const d = new FakeElement(); d.textContent = heading; d.append(...contents); return d; } });
  return { ...section, rows: () => root.querySelector("#why").children, isHidden: () => root.querySelector("#whySec").hidden };
};
const height = { state: "ok", ok: true, value: 3.2, evidence: { source: "DEM" } }, gloss = { name: "田", gloss: "水をはる耕地" };

test("成り立ち: 片方を描き直しても、もう片方の要素は替わらず、成り立ちが上のまま", () => {
  const { renderStory, renderDetails, rows, isHidden } = openWhy();
  renderStory(unread);
  assert.equal(isHidden(), true);
  renderDetails({ landCoverClass: gloss, elevation: height });
  const [details] = rows();
  assert.deepEqual([rows().length, details.textContent, isHidden()], [1, "明治期の区分「田」の説明と、この地点の標高", false]);
  renderStory(story);
  const storyRows = rows().slice(0, -1);
  assert.ok(storyRows.length > 0, "成り立ちが出ていない（この検査が何も見ていない）");
  assert.equal(rows().at(-1), details);
  renderDetails({ landCoverClass: null, elevation: height });
  assert.deepEqual(rows().slice(0, -1), storyRows);
  assert.equal(rows().at(-1).textContent, "この地点の標高");
});

test("成り立ち: 標高を読めなかった字は、読めたあとに残らない", () => {
  const { renderDetails, rows } = openWhy();
  renderDetails({ landCoverClass: null, elevation: null });
  assert.match(rows()[0].innerHTML, /うまく読み込めませんでした/);
  renderDetails({ landCoverClass: null, elevation: height });
  assert.deepEqual(rows().map((row) => row.textContent), ["この地点の標高"]);
});
