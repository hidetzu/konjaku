// くわしく画面の、土地の高さと、近くと、節へ動く行。前の場所や向きの答えが混ざらないこと。言い切れないことを、黙らないこと。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, FakeElement, say } from "./fake-element.mjs";
import { createHeightSection } from "../../../public/pages/deep/height.js";
import { createJumpRows } from "../../../public/pages/deep/jump.js";
import { createNearSection } from "../../../public/pages/deep/near.js";
import { createAnswerLandProfile } from "../../../public/application/land/land-profile-graph.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createNearbyItem } from "../../../public/domain/nearby/nearby.js";

const POINT = { lon: 139.7967, lat: 35.6553 }, OTHER = { lon: 136.6563, lat: 36.5613 }, WIDE = 1000, NARROW = 358;
const BASE = { zoom: 16 }, createMap = (point, shown) => Object.assign(new FakeElement(), { point, given: shown });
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
  const root = createRoot(width), waiting = [], at = (id) => root.querySelector(`#${id}`);
  const section = createHeightSection(root, { answerLandProfile: (point, options) => new Promise((done, fail) => { waiting.push({ point, ...options, done, fail }); }), layBase: () => BASE, say, createMap });
  const settle = () => new Promise(setImmediate);
  return { ...section, at, waiting, settle, note: () => at("heightNote").textContent, lead: () => at("heightLead").textContent, map: () => at("heightMap").children[0], label: () => at("heightGraph").given?.label,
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
  const OUTSIDE = "この場所は、細かい標高の資料の外です。", UNREAD = "標高を、うまく読み込めませんでした";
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
  waiting[1].done(hill.found); await settle();
  assert.deepEqual([lead(), pressed()], ["東西 1.4km は、ほぼ平らです", "true,false"]);
  press("heightNorthSouth"); assert.equal(waiting[2].point, OTHER);
  waiting[2].done(hill.found); await settle();
  assert.equal(lead(), "北へ 200m ほどで、地面が高くなります"); assert.match(note(), /南北の線/);
  press("heightEastWest"); press("heightNorthSouth"); assert.equal(waiting.length, 3, "読めている南北を、また頼んだ");
  render({ point: OTHER, profile: flat.found, elevation: here(2) }); assert.match(note(), /南北の線/, "描き直しで、向きが戻った");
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

const monumentAt = (name, meters) => createNearbyItem("monument", { id: name, name, point: { lon: POINT.lon, lat: POINT.lat + meters / 111320 }, disasterName: "高潮", disasterKind: "高潮", builtYear: 1794 }, POINT);
const border = createAnswer({ value: { point: { lon: POINT.lon, lat: POINT.lat + .0009 }, displacement: { distance: 100, direction: "N" }, from: { key: "formerWater" }, to: { key: "waterBody" } } });
const openNear = (width = WIDE) => {
  const root = createRoot(width), section = createNearSection(root, { layBase: () => BASE, say, createMap }), at = (id) => root.querySelector(`#${id}`);
  const render = (monuments, given = {}) => section.renderPlaces({ point: POINT, border, monuments: { ...createAnswer(monuments), asOf: "2026-08-31" }, radius: 5000, isLandformUnread: false, ...given });
  return { render, at, map: () => at("nearMap").children, marks: () => at("nearMap").children.filter(({ className }) => className === "near__no").map(({ textContent }) => textContent).join(), names: () => at("nearItems").children.map(({ children }) => children.at(-1).children[0].textContent).join() };
};

test("近く: 地図は、いちばん近い碑が入るときだけ。引いたら、下地も 1 段引く。狭い幅では出さず、一覧は出す", () => {
  const { render, at, map, marks, names } = openNear();
  for (const [meters, zoom] of [[500, 16], [1500, 15]]) { render({ value: [monumentAt("碑", meters)] }); assert.deepEqual([at("nearMap").hidden, map()[0].given.base.zoom, marks()], [false, zoom, "境,1"]); }
  render({ value: [monumentAt("遠い碑", 4000)] });
  assert.deepEqual([at("nearMap").hidden, map().length, names(), at("nearLead").textContent], [true, 0, "遠い碑", "いちばん近い碑は、北へ 4.0km の「遠い碑」"]);
  const narrow = openNear(NARROW); narrow.render({ value: [monumentAt("碑", 500)] });
  assert.deepEqual([narrow.at("nearMap").hidden, narrow.names()], [true, "碑"]);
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
