// ボタンの並びの、出し入れ、押しの受け方、知らせ方。要素と時計は作り物を使う。本物の指は、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { defineModeBar } from "../../../public/components/mode-bar/mode-bar.js";

// 進めた分だけ動く時計
let now = 0, timers = new Map(), count = 0;
const proceed = (ms) => {
  const end = now + ms;
  for (;;) {
    const [id, next] = [...timers].filter(([, { at }]) => at <= end).sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
    if (!next) break;
    timers.delete(id); now = next.at; next.run();
  }
  now = end;
};
const page = { activeElement: null };
const createButton = (mode, i) => ({
  dataset: { mode }, hidden: false, attributes: { "aria-pressed": String(i === 0) }, captured: [],
  closest() { return this; },
  getAttribute(name) { return this.attributes[name]; },
  setAttribute(name, value) { this.attributes[name] = value; },
  getBoundingClientRect: () => ({ left: i * 100, right: i * 100 + 100, top: 0, bottom: 60 }),
  setPointerCapture(id) { this.captured.push(id); },
  focus() { assert.equal(this.hidden, false, "見えないボタンへ焦点を移した"); page.activeElement = this; },
});
const defined = new Map();
class FakeElement {
  listeners = {}; told = []; buttons = ["a", "b", "c", "d"].map(createButton); captured = [];
  closest() { return null; }
  setPointerCapture(id) { this.captured.push(id); }
  querySelectorAll() { return this.buttons; }
  addEventListener(type, run, { signal }) { if (signal.aborted) return; this.listeners[type] = run; signal.addEventListener("abort", () => delete this.listeners[type]); }
  dispatchEvent({ type, detail, bubbles }) { assert.equal(bubbles, false, "親へ上がる"); this.told.push([type, ...Object.values(detail)].join(" ")); }
}
Object.assign(globalThis, { document: page, HTMLElement: FakeElement, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } });
defineModeBar(); defineModeBar();

const setUp = (t, prepare = () => {}) => {
  now = 10000; timers = new Map(); page.activeElement = null;
  t.mock.method(performance, "now", () => now);
  t.mock.method(globalThis, "setTimeout", (run, ms) => { timers.set(++count, { at: now + ms, run }); return count; });
  t.mock.method(globalThis, "clearTimeout", (id) => timers.delete(id));
  const bar = new (defined.get("konjaku-mode-bar"))(), at = (i) => bar.buttons[i] ?? bar;
  const send = (type, event) => bar.listeners[type]?.(event);
  prepare(bar); bar.connectedCallback();
  return { bar, button: at,
    down: (i, given) => send("pointerdown", { button: 0, pointerId: 1, target: at(i), ...given }),
    up: (x, given) => send("pointerup", { pointerId: 1, clientX: x, clientY: 30, ...given }),
    cancel: () => send("pointercancel", { pointerId: 1 }),
    click: (i, detail) => send("click", { target: at(i), detail }),
    seats: () => bar.buttons.filter(({ hidden }) => !hidden).map(({ dataset }) => dataset.mode).join(""),
    take: () => bar.told.splice(0).join() };
};
const KNOWN = { a: "shown", b: "shown", c: "shown", d: "gone" };

test("全部分かったら、無い物だけを 1 回で外す。そのあとに無いと分かった物は、外さず、押したときに伝える", (t) => {
  const { bar, seats, take, click, down, up } = setUp(t);
  bar.reset(); bar.setStates({ a: "shown", b: "shown", d: "gone" });
  assert.equal(seats(), "abcd", "分からない物が在るのに外した");
  bar.setStates(KNOWN); assert.equal(seats(), "abc");
  bar.setStates({ ...KNOWN, b: "gone" }); assert.equal(seats(), "abc", "2 回外した");
  click(1, 0); click(2, 0); assert.equal(take(), "press b true,press c false");
  proceed(300); down(1); up(150); assert.deepEqual([take(), seats()], ["press b true", "abc"], "押したら外した");
});

test("2 秒たったら、分かった分だけ外す。途中で reset すると、前の様子も期限も使わない", (t) => {
  const { bar, seats } = setUp(t);
  bar.reset(); bar.setStates({ a: "shown", d: "gone" });
  proceed(1990); assert.equal(seats(), "abcd"); proceed(20); assert.equal(seats(), "abc");
  bar.reset(); assert.equal(seats(), "abcd", "次の中身で、全部を出していない");
  bar.setStates({ d: "gone" }); proceed(1000); bar.reset(); assert.equal(timers.size, 1, "前の時計が残った");
  proceed(2010); assert.equal(seats(), "abcd", "前の様子で外した");
  bar.reset(); proceed(1000); bar.reset(); bar.setStates({ d: "gone" });
  proceed(1990); assert.equal(seats(), "abcd", "前の期限で外した"); proceed(20); assert.equal(seats(), "abc");
});

test("選んでいる物が無いと分かったら、外すときでも、外し終えたあとでも伝える。印は、画面が付ける", (t) => {
  const { bar, seats, take, button } = setUp(t), marks = () => bar.buttons.map(({ attributes }) => attributes["aria-pressed"]).join();
  bar.select("d"); assert.equal(marks(), "false,false,false,true");
  bar.reset(); assert.equal(take(), ""); bar.setStates(KNOWN);
  assert.deepEqual([take(), seats(), button(3).attributes["aria-pressed"]], ["lose d", "abc", "true"]);
  bar.select("a"); bar.setStates(KNOWN); assert.equal(take(), "");
  bar.setStates({ ...KNOWN, a: "gone" }); assert.equal(take(), "lose a");
});

test("初めに選んでいる物と隠れている物は、HTML から読む", (t) => {
  const { bar, take, seats } = setUp(t, ({ buttons }) => { buttons[3].hidden = true; });
  bar.reset(); assert.equal(seats(), "abcd"); bar.setStates({ ...KNOWN, a: "gone", d: "shown" }); assert.equal(take(), "lose a");
});

test("並びが変わってから 300ms は、指の押しを受けない。変わらなければ、すぐ受ける", (t) => {
  const { bar, down, up, take } = setUp(t), press = (ms = 0) => { down(1); proceed(ms); up(150); return take(); };
  bar.reset(); assert.equal(press(), "press b false");
  bar.setStates(KNOWN); proceed(280); assert.equal(press(), ""); assert.equal(press(30), "", "離した時刻で決めた"); assert.equal(press(), "press b false");
});

test("指が触れている間は外さず、触れたボタンとして受けてから外す", (t) => {
  for (const [name, finish, expected] of [["離す", ({ up }) => up(350), "press d true"], ["取り上げられる", ({ cancel }) => cancel(), ""]]) {
    const one = setUp(t); one.bar.reset(); one.down(3); one.bar.setStates(KNOWN); proceed(2100);
    assert.equal(one.seats(), "abcd", `${name}: 触れているのに外した`);
    finish(one); assert.deepEqual([one.take(), one.seats()], [expected, "abc"], name);
    t.mock.restoreAll();
  }
});

test("触れた指をつかまえる。触れたボタンの外で離したら、押したことにしない。2 本目の指と、左でないボタンは見ない", (t) => {
  const { down, up, take, button, bar } = setUp(t);
  down(1); assert.deepEqual(button(1).captured, [1]);
  up(250); assert.equal(take(), "", "隣で離したのに押した");
  down(1); up(150, { clientY: 90 }); assert.equal(take(), "", "下で離したのに押した");
  down(1); down(2, { pointerId: 2 }); up(250, { pointerId: 2 }); assert.equal(take(), ""); up(150); assert.equal(take(), "press b false");
  down(1, { button: 2 }); up(150); assert.equal(take(), "");
  down(9); assert.deepEqual(bar.captured, [1]); up(150); assert.equal(take(), "", "ボタンの無い所を押した");
});

test("離したあとに届く click は、同じ押しと見る。キーボードの押しは、いつでも受ける", (t) => {
  const { down, up, click, take } = setUp(t);
  down(1); up(150); click(1, 1); assert.equal(take(), "press b false", "1 回の押しを 2 回受けた");
  down(1); up(250); click(1, 1); assert.equal(take(), "", "外で離した押しを、click で受けた");
  click(1, 0); assert.equal(take(), "press b false");
  proceed(700); click(2, 1); click(9, 0); assert.equal(take(), "press c false", "読み上げの押しを受けないか、ボタンの外を受けた");
});

test("焦点の在ったボタンが外れたら、残る先頭へ移し、300ms は Enter も受けない。残るボタンに居れば、すぐ効く", (t) => {
  const { bar, button, click, take } = setUp(t);
  button(3).focus(); bar.reset(); bar.setStates(KNOWN);
  assert.equal(page.activeElement, button(0)); click(0, 0); assert.equal(take(), "");
  proceed(310); click(0, 0); assert.equal(take(), "press a false");
  button(1).focus(); bar.reset(); bar.setStates(KNOWN);
  assert.equal(page.activeElement, button(1)); click(1, 0); assert.equal(take(), "press b false");
});

test("外すと、聞き手も時計も残らない。付け直すと、2 秒の残りと様子が続く", (t) => {
  const { bar, seats, take, click } = setUp(t);
  bar.select("d"); bar.reset(); bar.setStates({ a: "shown", d: "gone" }); proceed(1500);
  bar.disconnectedCallback(); assert.deepEqual([Object.keys(bar.listeners), timers.size], [[], 0]);
  proceed(300); bar.connectedCallback();
  proceed(190); assert.deepEqual([seats(), take()], ["abcd", ""], "待ちを短くした"); proceed(20); assert.deepEqual([seats(), take()], ["abc", "lose d"], "待ち直したか、様子を忘れた");
  click(1, 0); assert.equal(take(), "press b false");
});

test("外れている間に 2 秒が過ぎたか、全部分かったら、付いたときには外し終えている", (t) => {
  for (const [name, act] of [["過ぎた", () => proceed(3000)], ["分かった", (bar) => bar.setStates(KNOWN)]]) {
    const { bar, seats, take } = setUp(t);
    bar.reset(); bar.setStates({ d: "gone" }); bar.disconnectedCallback(); act(bar); bar.connectedCallback();
    assert.deepEqual([seats(), take(), timers.size], ["abc", "", 0], name);
    t.mock.restoreAll();
  }
});

test("外れている間に reset しても時計は動かず、付いてから待つ", (t) => {
  const { bar, seats } = setUp(t);
  bar.disconnectedCallback(); bar.reset(); bar.setStates({ d: "gone" }); assert.equal(timers.size, 0);
  bar.connectedCallback(); proceed(1990); assert.equal(seats(), "abcd"); proceed(20); assert.equal(seats(), "abc");
});

test("触れかけのまま外したら、その指は捨てる。あとで離しても click が届いても受けず、次の押しは受ける", (t) => {
  const { bar, down, up, click, seats, take } = setUp(t);
  bar.reset(); down(1); bar.setStates(KNOWN); bar.disconnectedCallback(); bar.connectedCallback();
  assert.equal(seats(), "abc", "捨てた指が、まだ触れていることになっている"); proceed(400);
  click(1, 1); up(150); click(1, 1); assert.equal(take(), "");
  proceed(700); click(1, 1); assert.equal(take(), "press b false", "離したのに、まだ待っている");
  down(1); bar.disconnectedCallback(); bar.connectedCallback();
  down(1); up(150); assert.equal(take(), "press b false", "離したことが届かないと、次が効かない");
});

test("触れかけのまま付け直し、外で離したことが届かなくても、click を捨てるのは 0.7 秒だけ。あとで並びの中で離したら、その分は 2 回にしない", (t) => {
  const { bar, down, up, click, take } = setUp(t);
  down(1); bar.disconnectedCallback(); bar.connectedCallback();
  proceed(690); click(1, 1); assert.equal(take(), ""); proceed(10); click(2, 1); assert.equal(take(), "press c false", "読み上げの押しを捨て続けた");
  down(1); bar.disconnectedCallback(); bar.connectedCallback(); proceed(5000);
  up(150); click(1, 1); assert.equal(take(), "", "捨てた指の click を受けた");
});
