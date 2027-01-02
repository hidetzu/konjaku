// くわしく画面の節。もう一度描いたとき、押して選んだ年代と、届いていないほうの中身が残ること。写真の枠が、地図の部品の知らせで替わること。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAroundSection } from "../../../public/pages/deep/around.js";
import { createPhotosSection } from "../../../public/pages/deep/photos.js";
import { createWhySection } from "../../../public/pages/deep/why.js";
import { createLandCoverMap, LAND_COVER, measureLandCover } from "../../../public/domain/land/land-cover.js";
import { createBoundsAround } from "../../../public/domain/point/bounds.js";
import { createHeightSection } from "../../../public/pages/deep/height.js";
import { createJumpRows } from "../../../public/pages/deep/jump.js";
import { createNearSection } from "../../../public/pages/deep/near.js";
import { createReadingWidth } from "../../../public/pages/deep/reading-width.js";
import { createAnswerLandProfile } from "../../../public/application/land/land-profile-graph.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createNearbyItem } from "../../../public/domain/nearby/nearby.js";

// 子の並びと、押したときの動きだけを持つ、偽の要素
class FakeElement {
  kids = []; parent = null; hidden = false; textContent = ""; attributes = {}; style = { setProperty(name, value) { this[name] = value; } }; dataset = {}; listeners = {}; found = {}; html = "";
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
  removeAttribute(name) { delete this.attributes[name]; }
  clear() { this.given = null; }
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
globalThis.getComputedStyle = () => ({ fontSize: "16px" });
globalThis.requestAnimationFrame = (draw) => draw();
globalThis.customElements = { get: () => true };   // 部品は、もう登録してある
/** width は、読み物の幅（px） */
const createRoot = (width = 0) => { const parts = {}; return { parts, clientWidth: width, ownerDocument: {}, querySelector: (selector) => (parts[selector] ??= new FakeElement()) }; };
// 幅を替えると、見張っている側へ知らせる、偽の幅
const createWidth = (root) => { let notify = null; return { readingWidth: createReadingWidth(root, { watchSize: (_root, changed) => { notify = changed; } }), resize: (width) => { root.clientWidth = width; notify(); } }; };
const say = (element, text) => { element.textContent = text; element.hidden = !text; };

const POINT = { lon: 139.7967, lat: 35.6553 };
const BASE = { name: "下地", zoom: 16 }, COLORS = { key: "landCover", zoom: 16 };
const MEIJI = { state: "ok", value: LAND_COVER.paddy, reason: null, evidence: { tile: "https://example.test/meiji.png", pixel: [58217, 25812, 100, 100] } };
const landCover = { state: "absent", value: null, reason: null, evidence: null };
const historyOf = (...remaining) => ({ eras: ["1961", "1974", "1984"].map((key) => ({ key, answer: remaining.includes(key)
  ? { state: "ok", value: true } : { state: "unreachable", value: null, reason: null } })) });
const createMap = (point, shown) => Object.assign(new FakeElement(), { point, given: shown });
const fold = (heading, contents) => { const d = new FakeElement(); d.textContent = heading; d.append(...contents); return d; };
const openPhotos = () => {
  const root = createRoot(), asked = [], renewed = [], readImage = async (url) => { asked.push(url); return url.endsWith("1984") ? { state: "unreachable" } : { state: "ok", value: url }; };
  const section = createPhotosSection(root, { photoImages: { of: (key) => ({ zoom: 16, urlAt: () => `example.test/${key}` }) }, readImage, layBase: () => BASE, renewBase: () => { renewed.push("読み直す"); }, meijiColors: COLORS, say, createMap });
  const at = (id) => root.parts[`#${id}`], strip = () => at("photoEras").children, buttons = () => strip().slice(0, -1), frame = () => at("photoThen"), win = () => frame().querySelector(".frame__win"), map = () => win().children[0];
  return { draw: (...remaining) => section.render({ point: POINT, landCover, photoHistory: historyOf(...remaining) }),
    drawMeiji: (...remaining) => section.render({ point: POINT, landCover: MEIJI, photoHistory: historyOf(...remaining) }), map, frame, win, at, asked, renewed, strip, retryNames: section.retryNames,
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

test("地名: 下地に字が無ければ、切り替えを止めて、読めなかったと言う。調べ直したら、読み直して、また動く", async () => {
  const { draw, at, map, nowMap, retryNames, renewed } = openPhotos(), names = at("names"), tell = (detail) => nowMap().listeners["base-change"]({ detail });
  names.checked = true; draw("1974");
  tell({ credit: "", hasLabels: false }); tell({ credit: "出典", hasLabels: true }); assert.equal(at("namesText").textContent, "いまの地名を重ねる");
  tell({ credit: "出典", hasLabels: false }); await null;
  assert.deepEqual([names.disabled, names.checked, at("namesText").textContent, map().given.base], [true, false, "いまの地名を、読み込めませんでした", null]);
  retryNames(); retryNames();
  assert.deepEqual([names.disabled, names.checked, at("namesText").textContent, map().given.base, renewed], [false, true, "いまの地名を重ねる", BASE, ["読み直す"]]);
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
  for (const [percent, ...rest] of [[100], [69, [null, 4]]]) {
    render(areaOf({ ok: 1 }, [paddy, 9], [levee, 1], ...rest), { landCoverClass: { name: "田", gloss: "水をはる耕地" } });
    const [lead, note] = texts();
    assert.ok(lead.endsWith(`${percent}% が 田 でした`), lead); assert.match(note, /^約 1.2km × 0.8km を数えた割合です。.*堤防も描かれています。線なので、割合に入れていません。/);
  }
  assert.match(at("shares").innerHTML, /^<li><i class="shares__blank"><\/i>.*色の付いていない所.*31%.*rgb\(251 247 176\).*田（ここ）.*69%/);
  assert.equal(at("aroundGloss").children[0].textContent, "明治期の区分「田」の説明");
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

const openWhy = () => {
  const root = createRoot(), section = createWhySection(root, { fold });
  return { ...section, rows: () => root.querySelector("#why").children, isHidden: () => root.querySelector("#whySec").hidden };
};

test("成り立ち: 節の見出しが言う名を、中で言わない。起こりうることは、中で名乗る。区分が無くなったら、節ごとしまう", () => {
  const { renderStory, rows, isHidden } = openWhy();
  renderStory({ value: "旧水部", why: "かつての水部", risk: "液状化", evidence: {}, artificial: null });
  assert.deepEqual(rows().map((row) => row.children.filter(({ className }) => className === "why__k").map(({ textContent }) => textContent)), [[], ["起こりうること"]]);
  renderStory({ value: null });
  assert.deepEqual([rows().length, isHidden()], [0, true]);
});

// ---- 土地の高さ、近く、節へ動く行。前の場所や向きの答えが混ざらないこと。言い切れないことを、黙らないこと ----

const OTHER = { lon: 136.6563, lat: 36.5613 }, WIDE = 1000, NARROW = 358;
const NONE = { errorCode: "notFound" }, BROKEN = { errorCode: "timeout" }, SEA = { reason: "noValue" };
// x（線の端からの m）から高さを決めて、線の答えを作る。計算は本物
const readLine = (heightAt, landform = "terrace") => {
  const early = [], toAnswer = (given) => createAnswer(typeof given === "object" ? given : { value: given });
  const answer = createAnswerLandProfile({ elevations: { findAlong: async (points) => points.map((_, i) => toAnswer(heightAt(i * 5))) },
    landforms: { findAlong: async (points) => points.map(() => createAnswer({ value: { key: landform } })) } })(POINT, { onHeights: (one) => early.push(one) });
  return answer.then((found) => ({ found, early: early[0] }));
};
const here = (value) => ({ ok: true, state: "ok", value, evidence: { source: "10mメッシュ" } });

const openHeight = (width = WIDE) => {
  const root = createRoot(width), { readingWidth, resize } = createWidth(root), waiting = [], at = (id) => root.querySelector(`#${id}`);
  const section = createHeightSection(root, { answerLandProfile: (point, options) => new Promise((done, fail) => { waiting.push({ point, ...options, done, fail }); }), layBase: () => BASE, readingWidth, say, createMap });
  const settle = () => new Promise(setImmediate);
  return { ...section, at, waiting, resize, settle, note: () => at("heightNote").textContent, lead: () => at("heightLead").textContent, map: () => at("heightMap").children[0], label: () => at("heightGraph").given?.label,
    press: (id) => at(id).click(), pressed: () => ["heightEastWest", "heightNorthSouth"].map((id) => at(id).attributes["aria-pressed"]).join() };
};
const flat = await readLine(() => 2), hill = await readLine((x) => (x < 900 ? 2 : x > 1000 ? 10 : 2 + (x - 900) * .08));

test("高さ: 言い切れる 1 文と、グラフの下の注。0m の線は、見えるときだけ言う", async () => {
  const { render, lead, note, label } = openHeight();
  render({ point: POINT, profile: flat.found, elevation: here(2) });
  assert.equal(lead(), "東西 1.4km は、ほぼ平らです");
  assert.equal(note(), "ここを通る東西の線の高さです。高さは強調しています。青い点線は、0m（海面の高さ）です。「ここ」は 2m。この 1 点だけの値です。");
  render({ point: POINT, profile: (await readLine(() => 100)).found, elevation: here(100) });
  assert.doesNotMatch(note(), /海面/); assert.match(label(), /^ここを通る、西から東への/);
  const jumpOf = (profile) => render({ point: POINT, profile, elevation: null }).key;
  assert.deepEqual([flat.found, hill.found, null].map(jumpOf), ["landProfile.flat", "landChange.up", "jump.land"]);
});

test("高さ: 変わり目を決められないことは、区分が届いてから言う。届く前に、無いとも、分からないとも言わない", async () => {
  const { render, lead, note } = openHeight(), { found, early } = await readLine((x) => (x < 300 ? SEA : 2 + (x > 1000 ? 9 : 0)));
  render({ point: POINT, profile: early, elevation: null });
  assert.equal(lead(), ""); assert.doesNotMatch(note(), /分かりません/); assert.match(note(), /西 700m から 西 400m までは、標高がありません/);
  render({ point: POINT, profile: found, elevation: null });
  assert.equal(lead(), ""); assert.match(note(), /地面の高さが大きく変わる所が在るかは、分かりません。$/);
});

test("高さ: 線に値が無ければ、グラフも切り替えも出さない。無いのか、読めないのかを分け、「ここ」の値が在れば言う", async () => {
  const { render, at, note } = openHeight(), none = (await readLine(() => NONE)).found, broken = (await readLine(() => BROKEN)).found;
  const OUTSIDE = "細かい標高のデータが無い場所です。", UNREAD = "標高を、うまく読み込めませんでした";
  for (const [profile, elevation, text] of [[none, here(12.3), `${OUTSIDE}「ここ」の標高は 12.3m（10mメッシュ）。この 1 点だけの値です。`], [none, { state: "absent" }, "この場所の標高は、記録されていません"],
    [none, { state: "unreachable" }, OUTSIDE + UNREAD], [broken, { state: "unreachable" }, UNREAD], [null, null, UNREAD]]) {
    render({ point: POINT, profile: flat.found, elevation: here(2) });
    render({ point: POINT, profile, elevation });
    assert.deepEqual([note(), at("heightFigure").hidden, at("heightTurn").hidden, at("heightSec").hidden], [text, true, true, false]);
  }
  render({ point: POINT, profile: (await readLine((x) => (x === 700 ? SEA : 2))).found, elevation: here(3) });
  assert.match(note(), /「ここ」の標高は 3m（10mメッシュ）/);
});

test("高さ: 南北は、押されてから頼む。待つあいだに東西へ戻すか、場所が替わったら、遅れて届いた答えを捨てる", async () => {
  const { render, press, waiting, settle, lead, note, pressed } = openHeight();
  render({ point: POINT, profile: flat.found, elevation: here(2) }); assert.equal(waiting.length, 0);
  press("heightNorthSouth"); press("heightEastWest");
  waiting[0].onHeights(hill.early); waiting[0].done(hill.found); await settle();
  assert.deepEqual([lead(), pressed()], ["東西 1.4km は、ほぼ平らです", "true,false"]);
  press("heightNorthSouth"); render({ point: OTHER, profile: flat.found, elevation: here(2) });
  press("heightNorthSouth"); assert.equal(waiting[2].point, OTHER);
  waiting[1].done(hill.found); await settle();
  assert.deepEqual([lead(), pressed()], ["東西 1.4km は、ほぼ平らです", "true,false"], "前の場所の南北が出た");
  waiting[2].done(hill.found); await settle();
  assert.equal(lead(), "北へ 200m ほどで、地面が高くなります"); assert.match(note(), /南北の線/);
  press("heightEastWest"); press("heightNorthSouth"); assert.equal(waiting.length, 3, "読めている南北を、また頼んだ");
  render({ point: OTHER, profile: flat.found, elevation: here(2) }); assert.match(note(), /南北の線/, "描き直しで、向きが戻った");
});

test("高さ: 南北の標高だけが届いて、区分を捨てたあとは、南北を押し直すと頼み直す。届いた区分は、遅れた標高で消えない", async () => {
  const { render, press, waiting, settle, note } = openHeight(), { found, early } = await readLine((x) => (x < 300 ? SEA : 2 + (x > 1000 ? 9 : 0)));
  const UNKNOWN = /地面の高さが大きく変わる所が在るかは、分かりません/;
  render({ point: POINT, profile: flat.found, elevation: here(2) });
  press("heightNorthSouth"); waiting[0].onHeights(early); press("heightEastWest"); waiting[0].done(found); await settle();
  press("heightNorthSouth"); assert.match(note(), /南北の線/, "届いている標高を、先に出していない"); assert.doesNotMatch(note(), UNKNOWN);
  assert.equal(waiting.length, 2, "標高だけの答えを、使い回した");
  waiting[1].onHeights(early); waiting[1].done(found); await settle(); assert.match(note(), UNKNOWN);
  waiting[1].onHeights(early); assert.match(note(), UNKNOWN, "区分まで届いた答えが、標高だけの答えに戻った");
});

test("高さ: 南北を読めなければ、そう言う。もう一度押すと、頼み直す", async () => {
  const { render, press, waiting, settle, note, at } = openHeight(); render({ point: POINT, profile: flat.found, elevation: here(2) });
  press("heightNorthSouth"); waiting[0].fail(new Error("切れた")); await settle();
  assert.deepEqual([note(), at("heightTurn").hidden], ["標高を、うまく読み込めませんでした", false]);
  press("heightNorthSouth"); assert.equal(waiting.length, 2);
});

test("高さの地図: 狭ければ横長、広ければ四角。どちらの向きでも、線の両端が入る。同じ所なら作り直さない", async () => {
  const pixels = 1400 / (2 * Math.PI * 6378137 * Math.cos(POINT.lat * Math.PI / 180) / 2 ** 16 / 256);
  for (const [width, ratio] of [[WIDE, 1], [NARROW, 16 / 9]]) {
    const { render, press, waiting, settle, map } = openHeight(width); render({ point: POINT, profile: flat.early, elevation: null });
    const first = map(), { span } = first.given; render({ point: POINT, profile: flat.found, elevation: here(2) });
    assert.equal(map(), first); assert.ok(span.width > pixels * 1.05 && Math.abs(span.width / span.height - ratio) < .01, JSON.stringify(span));
    press("heightNorthSouth"); waiting[0].done(hill.found); await settle();
    assert.ok(map().given.span.height > pixels * 1.05, JSON.stringify(map().given.span));
  }
});

test("高さの地図: 幅が替わって形が替わるときだけ、作り直す", () => {
  const { render, resize, map } = openHeight(NARROW); render({ point: POINT, profile: flat.found, elevation: here(2) });
  const first = map(); resize(NARROW + 40); assert.equal(map(), first);
  resize(WIDE); assert.ok(map() !== first && map().given.span.width === map().given.span.height, JSON.stringify(map().given.span));
});

const monumentAt = (name, meters) => createNearbyItem("monument", { id: name, name, point: { lon: POINT.lon, lat: POINT.lat + meters / 111320 }, disasterName: "高潮", disasterKind: "高潮", builtYear: 1794 }, POINT);
const border = createAnswer({ value: { point: { lon: POINT.lon, lat: POINT.lat + .0009 }, displacement: { distance: 100, direction: "N" }, from: { key: "formerWater" }, to: { key: "waterBody" } } });
const openNear = (width = WIDE) => {
  const root = createRoot(width), { readingWidth, resize } = createWidth(root), section = createNearSection(root, { layBase: () => BASE, readingWidth, say, createMap }), at = (id) => root.querySelector(`#${id}`);
  const render = (monuments, given = {}) => section.renderPlaces({ point: POINT, border, monuments: { ...createAnswer(monuments), asOf: "2026-08-31" }, radius: 5000, isLandformUnread: false, ...given });
  return { render, resize, at, map: () => at("nearMap").children, marks: () => at("nearMap").children.filter(({ className }) => className === "near__no").map(({ textContent }) => textContent).join(), names: () => at("nearItems").children.map(({ children }) => children.at(-1).children[0].textContent).join() };
};

test("近く: 地図は、いちばん近い碑が入るときだけ。引いたら、下地も 1 段引く。入らなくても、一覧は出す", () => {
  const { render, at, map, marks, names } = openNear();
  for (const [meters, zoom] of [[500, 16], [1500, 15]]) { render({ value: [monumentAt("碑", meters)] }); assert.deepEqual([at("nearMap").hidden, map()[0].given.base.zoom, marks()], [false, zoom, "境,1"]); }
  render({ value: [monumentAt("遠い碑", 4000)] });
  assert.deepEqual([at("nearMap").hidden, map().length, names(), at("nearLead").textContent], [true, 0, "遠い碑", "いちばん近い碑は、北へ 4.0km の「遠い碑」"]);
});

test("近く: 狭い幅では、横 4・縦 3 の地図に、遠い碑も全部が入るまで引く。一覧にも番号を付ける", () => {
  const { render, at, map, marks } = openNear(NARROW); render({ value: [monumentAt("碑", 500), monumentAt("遠い碑", 4000)] });
  const { span, base } = map()[0].given;
  assert.deepEqual([at("nearMap").hidden, span.width / span.height, at("nearMap").style.aspectRatio, base.zoom, marks()], [false, 4 / 3, `${span.width} / ${span.height}`, 13, "境,1,2"]);
  assert.deepEqual(at("nearItems").children.map(({ children: [first] }) => String(first.textContent)), ["1", "2"]);
});

test("近く: 幅が替わったら、形に合わせて描き直す。形が同じなら、地図は残し、印だけを置き直す", () => {
  const { render, resize, at, map, marks } = openNear(NARROW); render({ value: [monumentAt("碑", 500)] });
  const small = map()[0]; resize(NARROW + 40);
  assert.equal(map()[0], small); assert.equal(marks(), "境,1");
  resize(WIDE); const wide = map()[0];
  assert.ok(wide !== small && wide.given.span.width > wide.given.span.height * 2, JSON.stringify(wide.given.span)); assert.deepEqual([map().filter((one) => one.given).length, marks()], [1, "境,1"]);
  resize(NARROW); assert.deepEqual([map()[0].given.span, at("nearItems").children.length], [small.given.span, 1]);
});

test("近く: しまってあるあいだと、器が見えないあいだは、幅が替わっても描き直さない", () => {
  const { render, resize, at, map } = openNear(NARROW); render({ value: [monumentAt("碑", 500)] });
  const first = map()[0]; resize(0); assert.equal(map()[0], first);
  at("nearSec").hidden = true; resize(WIDE); assert.deepEqual([map()[0], at("nearSec").hidden], [first, true]);
});

test("近く: 一覧の番号は、地図に入った碑にだけ付ける", () => {
  const { render, at, marks } = openNear(); render({ value: [monumentAt("碑", 500), monumentAt("遠い碑", 4000)] });
  assert.deepEqual([marks(), at("nearItems").children.map(({ children: [first] }) => (first.className === "near__no" ? String(first.textContent) : null))], ["境,1", ["1", null]]);
});

test("近く: 街の立体が出ているあいだは、番号の地図も、最初の 1 文も出さず、碑の一覧は出す", () => {
  const { render, at, names } = openNear(); at("nearLead").textContent = "街の 1 文";
  assert.equal(render({ value: [monumentAt("碑", 500)] }, { hasTown: true }), null);
  assert.deepEqual([at("nearMap").hidden, at("nearLead").textContent, names()], [true, "街の 1 文", "碑"]);
});

test("近く: 碑が無い・読めない・境目が無い・読めないを、分けて言う。無い境目は、見出しごと黙る", () => {
  const { render, at } = openNear(), texts = (...ids) => ids.map((id) => (at(id).hidden ? null : at(id).textContent));
  render({ value: [monumentAt("碑", 500)] });
  assert.deepEqual(texts("monLead", "borderLine", "borderNote"), ["碑があっても、この場所が被災したとは限りません。", "北へ 100m に、「旧水部」と「水部」の境目があります。", "地図の上で区分が変わる場所です。現地の見た目が変わるとは限りません。"]);
  render({ reason: "noValue" }, { border: createAnswer({ reason: "noBorderWithin" }) });
  assert.deepEqual([...texts("nearLead", "borderLine"), at("borderPart").hidden, at("near").hidden], [null, null, true, true]); assert.match(at("monLead").textContent, /^5km以内に、.*ありません/);
  for (const given of [{ border: null }, { border: createAnswer(BROKEN) }, { border: createAnswer({ reason: "noLandformHere" }), isLandformUnread: true }]) {
    render(BROKEN, given); assert.deepEqual([...texts("borderNote", "borderLine"), at("borderPart").hidden], ["土地の境目を、うまく読み込めませんでした", null, false]); assert.match(at("monLead").textContent, /読み込めませんでした/);
  }
  assert.equal(at("streetLink").href, "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=35.6553,139.7967");
});

test("節へ動く行: 住所を替えずに、節の見出しへ動く。字が決まるまで、その行は見せない", () => {
  const root = createRoot(), at = (selector) => root.querySelector(selector), rows = createJumpRows(root), moved = [];
  Object.assign(at("#landSec > h2"), { scrollIntoView: () => moved.push("動いた"), focus: () => moved.push("焦点") });
  at("#jumpLand").listeners.click({ preventDefault: () => moved.push("止めた") });
  assert.deepEqual(moved, ["止めた", "動いた", "焦点"]);
  rows.show("near", { key: "jump.near.other" });
  assert.deepEqual([at("#jumpNear").className, at("#jumpNear span").textContent, at("#jumpLand").className], ["jump__row--ready", "碑と、土地の境目", ""]);
});
