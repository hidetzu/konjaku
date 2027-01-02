// くわしく画面の節。もう一度描いたとき、押して選んだ年代と、届いていないほうの中身が残ること。写真の枠が、地図の部品の知らせで替わること。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAroundSection } from "../../../public/pages/deep/around.js";
import { createPhotosSection } from "../../../public/pages/deep/photos.js";
import { createWhySection } from "../../../public/pages/deep/why.js";
import { createLandCoverMap, LAND_COVER, measureLandCover } from "../../../public/domain/land/land-cover.js";
import { createBoundsAround } from "../../../public/domain/point/bounds.js";

// 子の並びと、押したときの動きだけを持つ、偽の要素
class FakeElement {
  kids = []; parent = null; hidden = false; textContent = ""; attributes = {}; style = {}; dataset = {}; listeners = {}; found = {}; html = "";
  classes = new Set();
  classList = { toggle() {}, add: (name) => this.classes.add(name), remove: (name) => this.classes.delete(name) };
  get className() { return [...this.classes].join(" "); }
  set className(names) { this.classes = new Set(names.split(" ").filter(Boolean)); }
  get innerHTML() { return this.html; }
  set innerHTML(html) { this.html = html; this.found = {}; this.kids = []; }   // 前の中身は、外れる
  querySelector(selector) { return (this.found[selector] ??= new FakeElement()); }
  insertAdjacentHTML(_at, html) { this.html += html; }
  show(given) { this.given = { ...this.given, ...given }; }
  getContext() { return { drawImage: (...given) => { this.drawn = given; } }; }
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
globalThis.matchMedia = () => ({ matches: true });
globalThis.document = { createElement: () => new FakeElement() };
const createRoot = () => { const parts = {}; return { parts, querySelector: (selector) => (parts[selector] ??= new FakeElement()) }; };
const say = (element, text) => { element.textContent = text; element.hidden = !text; };

const POINT = { lon: 139.7967, lat: 35.6553 };
const BASE = { name: "下地" }, COLORS = { key: "landCover", zoom: 16 };
const MEIJI = { state: "ok", value: LAND_COVER.paddy, reason: null, evidence: { tile: "https://example.test/meiji.png", pixel: [58217, 25812, 100, 100] } };
const landCover = { state: "absent", value: null, reason: null, evidence: null };
const historyOf = (...remaining) => ({ eras: ["1961", "1974", "1984"].map((key) => ({ key, answer: remaining.includes(key)
  ? { state: "ok", value: true } : { state: "unreachable", value: null, reason: null } })) });
const createMap = (point, shown) => Object.assign(new FakeElement(), { point, given: shown });
const fold = (heading, contents) => { const d = new FakeElement(); d.textContent = heading; d.append(...contents); return d; };
const openPhotos = () => {
  const root = createRoot(), asked = [], readImage = async (url) => { asked.push(url); return url.endsWith("1984") ? { state: "unreachable" } : { state: "ok", value: url }; };
  const section = createPhotosSection(root, { photoImages: { of: (key) => ({ zoom: 16, urlAt: () => `example.test/${key}` }) }, readImage, layBase: () => BASE, meijiColors: COLORS, say, createMap });
  const at = (id) => root.parts[`#${id}`], strip = () => at("photoEras").children, buttons = () => strip().slice(0, -1), frame = () => at("photoThen"), win = () => frame().querySelector(".frame__win"), map = () => win().children[0];
  return { draw: (...remaining) => section.render({ point: POINT, landCover, photoHistory: historyOf(...remaining) }),
    drawMeiji: (...remaining) => section.render({ point: POINT, landCover: MEIJI, photoHistory: historyOf(...remaining) }), map, frame, win, at, asked, strip,
    nowMap: () => at("photoNow").querySelector(".frame__win").children[0],
    tell: (center, rest = {}) => map().listeners["photo-arrive"]({ detail: { loaded: 0, failed: 0, total: 4, center, ...rest } }),
    tellColors: (detail) => map().listeners["colors-arrive"]({ detail }),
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
  assert.deepEqual([shown(), pressed()], ["1984", "false,false,true"]);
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

test("写真の枠: 地点の 1 枚が届くまでは絵の無い枠。まわりの枚が読めなくても、枠を替えず、字も出さない", () => {
  const { draw, tell, frame, win, map } = openPhotos(); draw("1974");
  assert.equal(frame().className, "frame frame--none"); assert.deepEqual([map().point, map().given.span], [POINT, { width: 320, height: 240 }]);
  tell("pending", { loaded: 3 }); assert.equal(frame().className, "frame frame--none", "まわりの枚だけで、届いたと言った");
  tell("loaded", { loaded: 3, failed: 1 }); assert.equal(frame().className, "frame");
  assert.deepEqual([win().children.length, win().innerHTML], [1, ""]);
});

for (const [name, open, fail] of [["写真", ({ draw }) => draw("1974"), ({ tell }) => tell("failed", { loaded: 3, failed: 1 })],
  ["明治期の地図", ({ drawMeiji }) => drawMeiji(), ({ tellColors }) => tellColors({ state: "done", loaded: 0, failed: 4 })]])
  test(`写真の枠: ${name}を読めなければ、年を残して地図を外し、読めなかったと言う`, () => {
    const opened = openPhotos(), { frame, win } = opened; open(opened); fail(opened);
    assert.deepEqual([frame().className, win().children.length], ["frame frame--none frame--unread", 0]);
    assert.match(win().innerHTML, /読み込めませんでした/); assert.match(frame().innerHTML, name === "写真" ? /1974/ : /明治期/);
  });

test("写真の枠: 明治期の地図は、いまの地図に、色を重ねる。一部の枚だけ読めなければ、字で言う", () => {
  const { drawMeiji, map, tellColors, frame } = openPhotos(); drawMeiji();
  assert.deepEqual([map().given.base, map().given.colors, map().given.photo], [BASE, COLORS, undefined]);
  tellColors({ state: "pending", loaded: 1, failed: 0 }); assert.equal(frame().className, "frame frame--none");
  tellColors({ state: "done", loaded: 3, failed: 1 });
  assert.equal(frame().className, "frame"); assert.match(frame().querySelector(".frame__t").textContent, /読み込めませんでした/);
});

test("帯: 並びは、明治期、残っている年代、いま。明治期は、答えに添えた 1 枚から切り取る。絵が届かなければ、そう言う", async () => {
  const { drawMeiji, strip, asked } = openPhotos(); drawMeiji("1974", "1984");
  assert.deepEqual(strip().map(({ dataset }) => dataset.key), ["landCover", "1974", "1984", "latest"]);
  assert.deepEqual(asked, ["https://example.test/meiji.png", "example.test/1974", "example.test/1984", "example.test/latest"]);
  await new Promise(setImmediate);
  assert.deepEqual(strip().map((cell) => /読み込めませんでした/.test(cell.querySelector(".photo__thumb").innerHTML)), [false, false, true, false]);
  assert.equal(strip()[0].querySelector("canvas").drawn[0], asked[0]);
});

test("地名: 切り替えは、出ている 2 枚の写真だけに効く。明治期の地図の下地は、外さない", () => {
  const { drawMeiji, at, map, nowMap, press } = openPhotos(), names = at("names"), toggle = (checked) => { names.checked = checked; names.listeners.change(); };
  names.checked = true; drawMeiji("1974");
  assert.deepEqual([map().given.base, nowMap().given.base], [BASE, BASE]);
  toggle(false); assert.deepEqual([map().given.base, nowMap().given.base], [null, null]);
  press(0); toggle(true); toggle(false); assert.deepEqual([map().given.base, nowMap().given.base], [BASE, null]);
});

test("地名: 下地に字が無ければ、切り替えを止めて、読めなかったと言う", async () => {
  const { draw, at, map, nowMap } = openPhotos(), names = at("names"), tell = (detail) => nowMap().listeners["base-change"]({ detail });
  names.checked = true; draw("1974");
  tell({ credit: "", hasLabels: false }); tell({ credit: "出典", hasLabels: true }); assert.equal(at("namesText").textContent, "いまの地名を重ねる");
  tell({ credit: "出典", hasLabels: false }); await null;
  assert.deepEqual([names.disabled, names.checked, at("namesText").textContent, map().given.base], [true, false, "いまの地名を、読み込めませんでした", null]);
});

const openAround = () => {
  const root = createRoot(), section = createAroundSection(root, { layBase: () => BASE, meijiColors: COLORS, say, fold, createMap }), at = (id) => root.querySelector(`#${id}`);
  const areaOf = (tiles, ...runs) => {
    const pixels = runs.flatMap(([color, count]) => Array.from({ length: count }, () => (color ? [color.color.red, color.color.green, color.color.blue, 255] : [0, 0, 0, 0])));
    return { ...measureLandCover([{ map: createLandCoverMap(pixels.flat(), pixels.length), left: 0, top: 0 }], { width: pixels.length, height: 1 }), tiles: { ok: 0, absent: 0, unreachable: 0, ...tiles } };
  };
  const render = (area, given = {}) => section.render({ point: POINT, bounds: createBoundsAround(POINT, { eastWest: 600, northSouth: 400 }), area, landCover: MEIJI, landCoverClass: null, ...given });
  return { at, render, areaOf, texts: () => ["aroundLead", "aroundNote", "aroundMiss"].map((id) => at(id).textContent), isHidden: () => [at("aroundHead").hidden, at("around").hidden] };
};

test("まわり: 割合を言う 1 文には、分母と、堤防を除いたという断りが、いつも一緒に出る", () => {
  const { render, areaOf, texts, at } = openAround(), { paddy, levee } = LAND_COVER;
  for (const rest of [[], [[null, 4]]]) {
    render(areaOf({ ok: 1 }, [paddy, 9], [levee, 1], ...rest), { landCoverClass: { name: "田", gloss: "水をはる耕地" } });
    const [lead, note] = texts();
    assert.match(lead, /100% が 田 でした$/); assert.match(note, /9 画素の割合です。.*堤防も描かれています。線なので、割合に入れていません。/);
  }
  assert.match(at("shares").innerHTML, /田（ここ）.*100%/); assert.equal(at("aroundGloss").children[0].textContent, "明治期の区分「田」の説明");
});

test("まわり: 調べ直して読めなくなったら、前の割合を残さない。わけが、ここと同じなら、くり返さない", () => {
  const { render, areaOf, texts, isHidden, at } = openAround(); render(areaOf({ ok: 1 }, [LAND_COVER.paddy, 1]));
  assert.deepEqual(isHidden(), [false, false]);
  render(areaOf({ unreachable: 1 }, [null, 1]));
  assert.deepEqual([isHidden(), texts().slice(0, 2), at("shares").children.length], [[false, true], ["", ""], 0]); assert.match(texts()[2], /読み込めませんでした/);
  for (const [area, given] of [[areaOf({ unreachable: 1 }, [null, 1]), { landCover: { state: "unreachable", value: null, reason: null } }], [null, {}]]) {
    render(area, given); assert.deepEqual([isHidden(), texts()], [[true, true], ["", "", ""]]);
  }
});

const story = { value: "台地・段丘", evidence: {}, artificial: null }, unread = { value: null };
const openWhy = () => {
  const root = createRoot(), section = createWhySection(root, { fold });
  return { ...section, rows: () => root.querySelector("#why").children, isHidden: () => root.querySelector("#whySec").hidden };
};
const height = { state: "ok", ok: true, value: 3.2, evidence: { source: "DEM" } };

test("成り立ち: 片方を描き直しても、もう片方の要素は替わらず、成り立ちが上のまま", () => {
  const { renderStory, renderElevation, rows, isHidden } = openWhy();
  renderStory(unread);
  assert.equal(isHidden(), true);
  renderElevation(height);
  const [details] = rows();
  assert.deepEqual([rows().length, details.textContent, isHidden()], [1, "この地点の標高", false]);
  renderStory(story);
  const storyRows = rows().slice(0, -1);
  assert.ok(storyRows.length > 0, "成り立ちが出ていない（この検査が何も見ていない）");
  assert.equal(rows().at(-1), details);
  renderElevation(height);
  assert.deepEqual(rows().slice(0, -1), storyRows);
  assert.equal(rows().at(-1).textContent, "この地点の標高");
});

test("成り立ち: 節の見出しが言う名を、中で言わない。起こりうることは、中で名乗る", () => {
  const { renderStory, rows } = openWhy();
  renderStory({ value: "旧水部", why: "かつての水部", risk: "液状化", evidence: {}, artificial: null });
  assert.deepEqual(rows().map((row) => row.children.filter(({ className }) => className === "why__k").map(({ textContent }) => textContent)), [[], ["起こりうること"]]);
});

test("成り立ち: 標高を読めなかった字は、読めたあとに残らない", () => {
  const { renderElevation, rows } = openWhy();
  renderElevation(null);
  assert.match(rows()[0].innerHTML, /うまく読み込めませんでした/);
  renderElevation(height);
  assert.deepEqual(rows().map((row) => row.textContent), ["この地点の標高"]);
});
