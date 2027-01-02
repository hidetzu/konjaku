// 地図画面の答えの板。渡した答えのとおりに、全部を描き直すこと。共有で、何が起きたかを言うこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerCard } from "../../../public/pages/top/answer-card.js";
import { COPY } from "../../../public/text/answer.js";

class FakeElement {
  hidden = false; textContent = ""; innerHTML = ""; href = ""; dataset = { short: "共有" }; classes = new Set(); listeners = {};
  classList = { toggle: (name, isOn) => { isOn ? this.classes.add(name) : this.classes.delete(name); } };
  addEventListener(type, listener) { this.listeners[type] = listener; }
  replaceChildren(...pieces) { this.textContent = pieces.map((piece) => piece.textContent ?? piece).join(""); }
}
globalThis.document = { createElement: () => new FakeElement() };
// 板の段は、1 つの要素が id と段の class の両方を持つ
const SLOTS = { ".card__label": "#glossSrc", ".card__title": "#gloss", ".card__text": "#sub", ".card__note": "#glossNote", ".card__detail": "#edgeText" };
const open = (ports) => {
  const parts = {}, find = (selector) => (parts[SLOTS[selector] ?? selector] ??= new FakeElement());
  find("#shareText").textContent = "この場所を共有";
  return { parts, card: createAnswerCard({ querySelector: find }, { takeShareUrl: () => "https://example.test/", announce() {}, ...ports }) };
};

const TEXT = { label: "明治期の地図", title: ["ここは 田", "でした"], text: "2 行目", note: "断り", detail: "北へ 120m に境目", canTruncate: true,
  story: [{ heading: "成り立ち", sentence: "<b>", provider: "国土地理院" }], sources: { landform: { name: "旧水部", text: "の字" }, landCover: { text: "無い", isMissing: true }, photo: null } };
const VIEW = { canShare: true, canExpand: true, link: { lon: 139.7967, lat: 35.6553 } };
const EMPTY = [{ label: "", title: ["この場所を調べています"], text: "", note: "", detail: "", canTruncate: false, story: [], sources: { landform: null, landCover: null, photo: null } }, { canShare: false, canExpand: false, link: null }];
const read = (parts) => [["#glossSrc", "#gloss", "#sub", "#glossNote", "#edgeText"].map((id) => parts[id].textContent), ["#edge", "#meijiRow", "#photoRow", "#share", "#tall", "#deepLink"].filter((id) => parts[id].hidden), ["#story", "#name", "#meiji", "#photo"].map((id) => parts[id].innerHTML), [...parts["#gloss"].classes]];

test("答えの板: 渡した答えを全部描き、外から来た字は HTML にしない。次に空を渡すと、前の字もリンクも残らない", () => {
  const { parts, card } = open();
  card.render(TEXT, VIEW);
  assert.deepEqual(read(parts), [["明治期の地図", "ここは 田でした", "2 行目", "断り", "北へ 120m に境目"], ["#photoRow"],
    ["<h2>成り立ち</h2><p>&lt;b&gt;<span>— 国土地理院</span></p>", "<b>旧水部</b>の字", `<span class="none">無い</span>`, ""], ["ans--cut"]]);
  assert.match(parts["#deepLink"].href, /^\.\/deep\?.*35\.65530,139\.79670/);
  card.render(...EMPTY);
  assert.deepEqual(read(parts), [["", "この場所を調べています", "", "", ""], ["#edge", "#meijiRow", "#photoRow", "#share", "#tall", "#deepLink"], ["", "", "", ""], []]);
});

for (const [name, device, url, said] of [
  ["写せたら、写したと言う", { clipboard: { writeText: async () => {} } }, "https://example.test/", COPY.done],
  ["写せなければ、写せなかったと言う", {}, "https://example.test/", COPY.failed],
  ["共有をやめただけなら、何も言わない", { share: async () => { throw Object.assign(new Error(), { name: "AbortError" }); } }, "https://example.test/", null],
  ["送る URL が無ければ、何も言わない", {}, null, null],
]) test(`答えの板の共有: ${name}。字は、少したつと元に戻り、そのあいだに板が替わっていれば短い字になる`, async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  context.mock.getter(globalThis, "navigator", () => device);
  const announced = [], { parts, card } = open({ takeShareUrl: () => url, announce: (text) => announced.push(text) });
  await parts["#share"].listeners.click();
  assert.deepEqual([parts["#shareText"].textContent, announced], [said ?? "この場所を共有", said ? [said] : []]);
  card.shortenShare(true);
  context.mock.timers.tick(2600);
  assert.equal(parts["#shareText"].textContent, "共有");
});
