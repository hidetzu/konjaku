// 地図画面の昔の写真。年代の帯、地図に敷く写真、届いたかの 1 行が、選んだ年代とずれないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPastPhotos } from "../../../public/pages/top/past-photos.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";

class FakeElement {
  hidden = true; textContent = ""; html = ""; children = []; attributes = {}; dataset = {}; listeners = {}; style = { setProperty() {} }; parentElement = { clientWidth: 400 };
  set innerHTML(html) { this.html = html; this.children = [...html.matchAll(/data-era="([^"]+)"/g)].map(([, key]) => Object.assign(new FakeElement(), { dataset: { era: key } })); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  querySelectorAll() { return this.children; }
  querySelector() { return null; }
}
globalThis.getComputedStyle = () => ({ paddingLeft: "0", paddingRight: "0" });
const [FIRST, SECOND, UNREAD] = ERA_KEYS;
const HISTORY = { eras: ERA_KEYS.map((key) => ({ key, answer: key === UNREAD ? { state: "unreachable" } : [FIRST, SECOND].includes(key) ? { state: "ok", value: true } : { state: "absent" } })) };

const open = (context, { isMeiji = () => false } = {}) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const parts = {}, map = Object.assign(new FakeElement(), { calls: [], show({ photo }) { this.calls.push(photo?.key ?? null); }, reloadPhoto() { this.calls.push("頼み直す"); } }), pressed = [], said = [];
  const photos = createPastPhotos({ querySelector: (id) => (parts[id] ??= new FakeElement()) }, { map, photoImages: { of: () => ({}) }, isOpen: () => true, isMeiji, readTextSize: () => 16,
    onPress: (one) => pressed.push(one), onChange() {}, announce: (text) => said.push(text) });
  const arrive = (key, counts) => map.listeners["photo-arrive"]({ detail: { key, loaded: 0, failed: 0, total: 4, ...counts } });
  return { photos, map, pressed, said, arrive, bar: parts["#eras"], unread: parts["#erasMiss"], note: parts["#eraNote"] };
};
const current = (bar) => bar.children.filter(({ attributes }) => attributes["aria-pressed"] === "true").map(({ dataset }) => dataset.era);
const ERA = { key: FIRST, label: "1936" }, NEXT = { key: SECOND, label: "1945" };

test("昔の写真の帯: 明治期と、残っている年代だけを並べ、読めなかった数を言う。押すと、その年代を渡す。無ければ帯ごと隠す", (context) => {
  const { photos, pressed, bar, unread } = open(context);
  photos.renderBar({ photoHistory: HISTORY, hasMeiji: true });
  assert.deepEqual([bar.hidden, bar.children.map(({ dataset }) => dataset.era), photos.hasChoices()], [false, ["meiji", FIRST, SECOND], true]);
  assert.match(unread.textContent, /1/);
  for (const button of bar.children) button.listeners.click();
  assert.deepEqual(pressed.map(({ key, era }) => [key, era?.key ?? null]), [["meiji", null], [FIRST, FIRST], [SECOND, SECOND]]);
  photos.renderBar({ photoHistory: null, hasMeiji: false });
  assert.deepEqual([bar.hidden, unread.hidden, photos.hasChoices()], [true, true, false]);
});

test("昔の写真の帯: 印は、出している年代か、明治期に付く", (context) => {
  let isMeiji = false;
  const { photos, bar } = open(context, { isMeiji: () => isMeiji });
  photos.renderBar({ photoHistory: HISTORY, hasMeiji: true });
  photos.select(NEXT);
  assert.deepEqual(current(bar), [SECOND]);
  isMeiji = true; photos.select(null);
  assert.deepEqual(current(bar), ["meiji"]);
});

test("昔の写真: 年代を替えたら、前の写真をしまってから敷く。同じ年代の描き直しでは敷き直さず、選び直したら頼み直す", (context) => {
  const { photos, map } = open(context);
  photos.lay();   // まだ年代が決まっていない
  photos.select(ERA); photos.refresh(); photos.lay(); photos.dropOld(); photos.lay();
  assert.deepEqual(map.calls.splice(0), [FIRST]);
  photos.select(NEXT); photos.refresh(); photos.dropOld(); photos.lay();
  assert.deepEqual(map.calls.splice(0), [null, SECOND]);
  photos.select(NEXT); photos.refresh();
  assert.deepEqual(map.calls, ["頼み直す"]);
});

test("昔の写真の 1 行: 遅れたら言い、届いたら消す。ほかの年代の返事では替えない。写真をやめたら、遅れたと言わない", (context) => {
  const { photos, said, arrive, note } = open(context), wait = () => context.mock.timers.tick(1200);
  photos.select(ERA); photos.refresh(); photos.lay();
  assert.equal(note.hidden, true);
  wait();
  const late = note.textContent;
  assert.deepEqual([note.hidden, late !== "", said], [false, true, [late]]);
  arrive(SECOND, { loaded: 4 });
  assert.deepEqual([note.textContent, photos.arrival().loaded], [late, 0]);
  arrive(FIRST, { failed: 4 });
  assert.ok(note.textContent && note.textContent !== late);
  arrive(FIRST, { loaded: 1, failed: 3 });
  assert.deepEqual([note.hidden, photos.arrival().loaded], [true, 1]);
  photos.select(NEXT); photos.select(null); photos.refresh(); said.length = 0;
  wait();
  assert.deepEqual([note.hidden, said, photos.arrival().total], [true, [], 0]);
});
