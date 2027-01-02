// お知らせの順番待ち、振る舞い、要素の中身。秒は外から進め、要素は作り物を使う。焦点、マウス、幅は、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNoticeBehavior, createNoticeQueue, defineNotice } from "../../../public/components/notice/notice.js";

const saved = { key: "save", text: "保存", action: { label: "見る", href: "./x" }, duration: 600 }, removed = { key: "save", text: "外した", action: { label: "戻す" }, duration: 1000 };
const here = { key: "here", text: "取れない", duration: 400 }, land = { key: "land", text: "読めない", duration: 400 }, guiding = { key: "guiding", text: "案内" };

// 画面の代わり。頼まれたとおりに聞き直しながら、時刻を進め、出た物を [時刻, 字] で並べる
const setUp = () => {
  const queue = createNoticeQueue(), log = [], fresh = [];
  let now = 0, isHeld = false, due = null, last = null;
  const sync = () => {
    const { shown, isNew, waitMs } = queue.read({ now, isHeld }), text = shown?.text ?? null;
    assert.ok(waitMs === null || waitMs > 0, `待つ時間が ${waitMs}`);
    if (isNew) fresh.push(text);
    if (text !== last) log.push([now, text]);
    last = text; due = waitMs === null ? null : now + waitMs;
  };
  return { log, fresh,
    act(run) { run(queue); sync(); }, hold(next) { isHeld = next; sync(); },
    pass(ms) { const end = now + ms; while (due !== null && due <= end) { now = due; sync(); } now = end; } };
};

test("渡された時間で閉じる。時間が無ければ、例外を出し、何も積まない", () => {
  for (const notice of [here, saved, removed]) {
    const { act, pass, log } = setUp();
    act((queue) => queue.push(notice)); pass(9000);
    assert.deepEqual(log, [[0, notice.text], [notice.duration, null]]);
  }
  const queue = createNoticeQueue();
  for (const duration of [undefined, 0, NaN]) assert.throws(() => queue.push({ ...here, duration }), /duration/);
  assert.equal(queue.read({ now: 0, isHeld: false }).shown, null);
});

test("続けて起きたら、起きた順に、前が閉じてから出す", () => {
  const { act, pass, log } = setUp();
  act((queue) => { queue.push(here); queue.push(saved); }); pass(100); act((queue) => queue.push(land)); pass(9000);
  assert.deepEqual(log, [[0, "取れない"], [400, "保存"], [1000, "読めない"], [1400, null]]);
});

test("同じ話は、待たずに替えて、初めから数え直す。待っている物なら、並びはそのまま", () => {
  const first = setUp();
  first.act((queue) => queue.push(saved)); first.pass(500); first.act((queue) => queue.push(removed)); first.pass(9000);
  assert.deepEqual(first.log, [[0, "保存"], [500, "外した"], [1500, null]]);
  const waiting = setUp();
  waiting.act((queue) => { queue.push(here); queue.push(saved); queue.push(land); }); waiting.pass(100); waiting.act((queue) => queue.push(removed)); waiting.pass(9000);
  assert.deepEqual(waiting.log, [[0, "取れない"], [400, "外した"], [1400, "読めない"], [1800, null]]);
});

test("すぐ出す物は、出ている物を捨てて替わる。待っていた物は、そのあとに順に出る", () => {
  const { act, pass, log } = setUp();
  act((queue) => { queue.push(here); queue.push(land); }); pass(300); act((queue) => queue.push(saved, { isImmediate: true })); pass(9000);
  assert.deepEqual(log, [[0, "取れない"], [300, "保存"], [900, "読めない"], [1300, null]]);
});

test("すぐ出す物は、待っていた同じ話を残さない。同じ話が出ていれば、替えて数え直す", () => {
  const waiting = setUp();
  waiting.act((queue) => { queue.push(here); queue.push(saved); queue.push(land); }); waiting.pass(100); waiting.act((queue) => queue.push(removed, { isImmediate: true })); waiting.pass(9000);
  assert.deepEqual(waiting.log, [[0, "取れない"], [100, "外した"], [1100, "読めない"], [1500, null]]);
  const shown = setUp();
  shown.act((queue) => { queue.push(saved); queue.push(land); }); shown.pass(500); shown.act((queue) => queue.push(removed, { isImmediate: true })); shown.pass(9000);
  assert.deepEqual(shown.log, [[0, "保存"], [500, "外した"], [1500, "読めない"], [1900, null]]);
});

test("すぐ出す物が来ても、まだ一度も出ていない先頭は捨てない。何も無ければ、ふつうに出る", () => {
  const { act, pass, log } = setUp();
  act((queue) => { queue.push(here); queue.push(saved, { isImmediate: true }); }); pass(9000);
  assert.deepEqual(log, [[0, "保存"], [600, "取れない"], [1000, null]]);
});

test("同じ字がまた起きても、数え直し、初めて出た物として言う", () => {
  const { act, pass, log, fresh } = setUp();
  act((queue) => queue.push(here)); pass(300); act((queue) => queue.push({ ...here })); pass(9000);
  assert.deepEqual([log, fresh], [[[0, "取れない"], [700, null]], ["取れない", "取れない"]]);
});

test("載せているあいだは閉じない。離れたら、初めから数え直す", () => {
  const { act, pass, hold, log } = setUp();
  act((queue) => { queue.push(here); queue.push(land); }); pass(399); hold(true); pass(10000); hold(false); pass(9000);
  assert.deepEqual(log, [[0, "取れない"], [10799, "読めない"], [11199, null]]);
});

test("載せたままでも、同じ話は替わり、外した物は消える。次に出た物も、離れるまで閉じない", () => {
  const { act, pass, hold, log } = setUp();
  act((queue) => { queue.push(saved); queue.push(here); }); hold(true); pass(1000);
  act((queue) => queue.push(removed)); pass(2000); act((queue) => queue.drop("save")); pass(3000);
  hold(false); pass(9000);
  assert.deepEqual(log, [[0, "保存"], [1000, "外した"], [3000, "取れない"], [6400, null]]);
});

test("時間を過ぎてから聞き直しても、1 つずつ進む。載せていれば、閉じない", () => {
  const queue = createNoticeQueue();
  queue.push(here); queue.push(land);
  queue.read({ now: 0, isHeld: false });
  assert.equal(queue.read({ now: 5000, isHeld: true }).shown, here);
  assert.deepEqual(queue.read({ now: 9000, isHeld: false }), { shown: here, isNew: false, waitMs: 400 });
  assert.deepEqual(queue.read({ now: 20000, isHeld: false }), { shown: land, isNew: true, waitMs: 400 }, "待っていた物まで、一度に捨てた");
});

test("場所を替えたら、出ている物も待っている物も捨てる。続いていることは残る", () => {
  const { act, pass, log } = setUp();
  act((queue) => { queue.setStatus(guiding); queue.push(here); queue.push(saved); }); pass(100); act((queue) => queue.clear());
  act((queue) => queue.push(land)); pass(9000);
  assert.deepEqual(log, [[0, "取れない"], [100, "案内"], [100, "読めない"], [500, "案内"]]);
  act((queue) => queue.push(here)); pass(100); act((queue) => { queue.clear(); queue.push(land); }); pass(9000);
  assert.deepEqual(log.slice(4), [[9100, "取れない"], [9200, "読めない"], [9600, "案内"]], "捨てたあとの物を、途中から数えた");
});

test("話を外すと、出ていればすぐ次へ、待っていれば列から抜ける。無い話なら、何も替わらない", () => {
  const shown = setUp();
  shown.act((queue) => { queue.push(here); queue.push(land); }); shown.pass(300); shown.act((queue) => queue.drop("here")); shown.pass(9000);
  assert.deepEqual(shown.log, [[0, "取れない"], [300, "読めない"], [700, null]]);
  const waiting = setUp();
  waiting.act((queue) => { queue.push(here); queue.push(land); }); waiting.pass(300); waiting.act((queue) => { queue.drop("land"); queue.drop("save"); }); waiting.pass(9000);
  assert.deepEqual(waiting.log, [[0, "取れない"], [400, null]]);
});

test("続いていることは、お知らせが無いあいだだけ出て、時間では消えない。終わっていれば、戻らない", () => {
  const { act, pass, log } = setUp();
  act((queue) => queue.setStatus(guiding)); pass(10000);
  act((queue) => queue.push(here)); pass(5000);
  act((queue) => queue.push(land)); act((queue) => queue.setStatus(null)); pass(5000);
  assert.deepEqual(log, [[0, "案内"], [10000, "取れない"], [10400, "案内"], [15000, "読めない"], [15400, null]]);
});

test("初めて出たと言うのは、1 つにつき 1 回。続いていることが戻ったとき、同じ物を渡し直したときは言わない", () => {
  const { act, pass, hold, fresh } = setUp();
  act((queue) => queue.setStatus({ ...guiding })); act((queue) => queue.setStatus({ ...guiding }));
  act((queue) => queue.push(here)); hold(true); hold(false); pass(9000);
  assert.deepEqual(fresh, ["案内", "取れない"]);
  act((queue) => queue.setStatus({ ...guiding, text: "調べています" })); act((queue) => queue.setStatus(null)); act((queue) => queue.setStatus({ ...guiding }));
  assert.deepEqual(fresh.slice(2), ["調べています", "案内"]);
});

test("続いていることにも、押せる物を付けられる。時間では閉じず、押しても消さない。字が同じでも、押せる物が替われば出し直す", () => {
  const { notice, pass, log, told } = setUpBehavior(), line = { key: "save", text: "外した", action: { label: "戻す" } };
  notice.setStatus(line); pass(9000); notice.press(); pass(9000);
  assert.deepEqual([log, told.filter(([type]) => type === "press")], [[[0, "外した"]], [["press", "save"]]]);
  notice.setStatus({ key: "save", text: "外した" }); notice.setStatus({ key: "save", text: "外した" });
  assert.equal(log.length, 2);
});

test("何も無ければ、何も出さず、聞き直しも要らない", () => {
  const queue = createNoticeQueue();
  queue.drop("save"); queue.clear();
  assert.deepEqual(queue.read({ now: 5, isHeld: false }), { shown: null, isNew: false, waitMs: null });
});

// ---- 振る舞い。要素の代わりに、描いた字を [時刻, 字] で並べる ----
const setUpClock = () => {
  let now = 0, job = null;
  return { now: () => now, after: (ms, run) => (job = { at: now + ms, run }), cancel: (timer) => { if (job === timer) job = null; }, isWaiting: () => job !== null,
    pass(ms) { const end = now + ms; while (job && job.at <= end) { const { at, run } = job; job = null; now = at; run(); } now = end; } };
};
const setUpBehavior = ({ isStarted = true } = {}) => {
  const clock = setUpClock(), log = [], told = [], focus = { isInside: false };
  const notice = createNoticeBehavior({ clock, tell: (type, detail) => told.push([type, detail?.key]),
    draw: (next) => { log.push([clock.now(), next?.text ?? null]); const isLost = focus.isInside; focus.isInside = false; return isLost; } });
  if (isStarted) notice.start();
  log.length = 0;
  return { ...clock, notice, log, told, focusInside() { focus.isInside = true; notice.moveFocus(true); } };
};

test("出して、時間で閉じる。初めて出たときに 1 回だけ言う", () => {
  const { notice, pass, log, told } = setUpBehavior();
  notice.setStatus(guiding); notice.push(here); notice.push(saved); pass(9000);
  assert.deepEqual([log, told], [[[0, "案内"], [0, "取れない"], [400, "保存"], [1000, "案内"]], [["appear", "guiding"], ["appear", "here"], ["appear", "save"]]]);
  notice.push(land); notice.push(removed, { isImmediate: true }); notice.drop("save"); notice.clear(); notice.setStatus(null);
  assert.deepEqual(log.slice(4), [[9000, "読めない"], [9000, "外した"], [9000, "案内"], [9000, null]]);
});

test("中身が同じなら描き直さず、数え直しだけする。話か、字か、押せる物が違えば描く", () => {
  const { notice, pass, log } = setUpBehavior();
  notice.push(removed); pass(900); notice.push({ ...removed, action: { ...removed.action } }); pass(999);
  assert.deepEqual(log, [[0, "外した"]]);
  for (const change of [{ key: "x" }, { text: "x" }, { action: { label: "x" } }, { action: { label: "戻す", href: "./y" } }, { action: undefined }]) {
    const before = log.length; notice.push({ ...removed, ...change }, { isImmediate: true }); assert.equal(log.length, before + 1, JSON.stringify(change)); notice.push(removed, { isImmediate: true });
  }
});

test("押されたら、いま出ている話を言う。閉じるのは、画面が外したとき", () => {
  const { notice, log, told } = setUpBehavior();
  notice.push(removed); notice.press();
  assert.deepEqual([log, told], [[[0, "外した"]], [["appear", "save"], ["press", "save"]]]);
});

test("載せているか、焦点が在るか、ページが裏に在るあいだは閉じない。すべて離れてから、初めから数える。指は数えない", () => {
  const { notice, pass, log } = setUpBehavior();
  notice.push(here); notice.enter("touch"); pass(400); assert.deepEqual(log, [[0, "取れない"], [400, null]], "指で、止まった");
  notice.push(here); pass(300); notice.enter("mouse"); notice.moveFocus(true); notice.hidePage(true); pass(5000);
  notice.leave(); pass(5000); notice.moveFocus(false); pass(5000); notice.hidePage(false); pass(9000);
  assert.deepEqual(log.slice(2), [[400, "取れない"], [16100, null]]);
});

test("焦点の在る物が替わるか消えると、焦点が消えたと言い、次は時間で閉じる。中身が同じか、外に在れば言わない", () => {
  for (const replace of [(notice) => notice.push(here, { isImmediate: true }), (notice) => { notice.push(here); notice.drop("save"); }]) {
    const { notice, pass, log, told, focusInside } = setUpBehavior();
    notice.push(removed); focusInside(); notice.push({ ...removed }); pass(5000); told.length = 0;
    replace(notice); assert.deepEqual(told, [["focuslost", undefined], ["appear", "here"]]);
    pass(9000); assert.deepEqual([log, told.length], [[[0, "外した"], [5000, "取れない"], [5400, null]], 2]);
  }
});

test("載せたまま隠れたら、離れたことにする。載せたまま替わったら、載せたまま", () => {
  const { notice, pass, log } = setUpBehavior();
  notice.push(removed); notice.enter("mouse"); notice.push({ ...here, key: "save" }); pass(5000); notice.drop("save");
  notice.push(land); pass(9000);
  assert.deepEqual(log, [[0, "外した"], [0, "取れない"], [5000, null], [5000, "読めない"], [5400, null]]);
});

test("付く前に積んだ物は、付いてから出る。外れたら時計を残さず、付け直すと、初めから数え直す", () => {
  const { notice, pass, log, told, isWaiting } = setUpBehavior({ isStarted: false });
  notice.push(here); pass(5000); assert.deepEqual([log, told, isWaiting()], [[], [], false]);
  notice.start(); pass(300); notice.enter("mouse"); notice.leave(); notice.stop(); assert.equal(isWaiting(), false);
  notice.push(land); pass(5000); notice.start(); pass(9000);
  assert.deepEqual([log, told], [[[5000, "取れない"], [10700, "読めない"], [11100, null]], [["appear", "here"], ["appear", "land"]]]);
});

// ---- 要素。作り物の HTMLElement の上に作る ----
const createPart = (tagName) => ({ tagName, textContent: "", closest(selector) { return selector === this.tagName ? this : null; }, set innerHTML(_) { assert.fail("字を HTML として入れた"); } });
const defineInNode = (t) => {
  const defined = new Map();
  class FakeElement {
    hidden = false; children = []; listeners = new Map(); told = []; hasFocus = false;
    addEventListener(type, run, { signal }) { this.listeners.set(type, run); signal.addEventListener("abort", () => this.listeners.delete(type)); }
    replaceChildren(...children) { this.children = children; this.hasFocus = false; }
    contains(other) { return other === this || this.children.includes(other); }
    matches(selector) { assert.equal(selector, ":focus-within"); return this.hasFocus; }
    dispatchEvent({ type, detail, bubbles }) { this.told.push([type, detail?.key, bubbles]); }
    send(type, given = {}) { this.listeners.get(type)?.(given); }
  }
  const given = { HTMLElement: FakeElement, document: { createElement: createPart }, customElements: { get: (tag) => defined.get(tag), define: (tag, one) => { assert.ok(!defined.has(tag)); defined.set(tag, one); } } };
  Object.assign(globalThis, given); t.after(() => { for (const name of Object.keys(given)) delete globalThis[name]; });
  let now = 0; t.mock.timers.enable({ apis: ["setTimeout"] }); t.mock.method(performance, "now", () => now);
  defineNotice(); defineNotice();
  const el = new (defined.get("konjaku-notice"))(); el.connectedCallback(); t.after(() => el.disconnectedCallback());
  return { el, pass: (ms) => { now += ms; t.mock.timers.tick(ms); }, look: () => (el.hidden ? null : el.children.map(({ tagName, type, href, textContent }) => [tagName, type ?? href, textContent])) };
};

test("要素: 1 つを、字のまま出す。href が在ればリンク、無ければボタン。無ければ隠れる", (t) => {
  const { el, look } = defineInNode(t);
  assert.equal(look(), null, "積む前から、空の黒い箱が出ている");
  el.push({ key: "save", text: "<b>保存</b>", action: { label: "<i>見る</i>", href: "./x" }, duration: 9 });
  assert.deepEqual(look(), [["span", undefined, "<b>保存</b>"], ["a", "./x", "<i>見る</i>"]]);
  el.push(removed); assert.deepEqual(look(), [["span", undefined, "外した"], ["button", "button", "戻す"]]);
  el.setStatus(guiding); el.drop("save"); assert.deepEqual(look(), [["span", undefined, "案内"]]);
  el.setStatus(null); assert.equal(look(), null);
});

test("要素: ボタンを押したときだけ、押したと言う。字とリンクでは言わない。イベントは親へ上がらない", (t) => {
  const { el } = defineInNode(t);
  el.push(saved); for (const target of el.children) el.send("click", { target });
  el.push(removed); for (const target of el.children) el.send("click", { target });
  assert.deepEqual(el.told, [["appear", "save", false], ["appear", "save", false], ["press", "save", false]]);
});

test("要素: 焦点が中で移っても、離れたことにしない。焦点の在る物が替わると、焦点が消えたと言う", (t) => {
  const { el, pass, look } = defineInNode(t);
  el.push(removed); el.hasFocus = true; el.send("focusin"); el.send("focusout", { relatedTarget: el.children[1] });
  pass(5000); assert.ok(look(), "焦点が在るのに閉じた");
  el.push(here, { isImmediate: true }); assert.deepEqual(el.told.slice(1), [["focuslost", undefined, false], ["appear", "here", false]]);
  el.send("focusin"); el.send("focusout", { relatedTarget: null }); el.notePageHidden(true); pass(5000); assert.ok(look(), "ページが裏に在るのに閉じた");
  el.notePageHidden(false); pass(here.duration); assert.equal(look(), null, "戻っても閉じない");
});

test("要素: 載せたまま替わり、離れた合図が無くても、外の物に入ったと渡されれば閉じる", (t) => {
  const { el, pass, look } = defineInNode(t), outside = createPart("div");
  el.push(saved); el.send("pointerenter", { pointerType: "mouse" }); el.push(removed);
  el.notePointerOver(el.children[0]); el.notePointerOver(el); pass(5000); assert.ok(look(), "載せているのに閉じた");
  el.notePointerOver(outside); pass(removed.duration); assert.equal(look(), null, "外に入っても閉じない");
  el.push(here); el.disconnectedCallback(); pass(5000); assert.deepEqual([look().length, el.listeners.size], [1, 0], "外れたのに、時計か聞き手が残った");
  el.connectedCallback(); pass(here.duration); assert.equal(look(), null, "付け直しても、動かない");
});

test("部品が付ける class は、部品の CSS に在る", () => {
  const read = (end) => readFileSync(new URL(`../../../public/components/notice/notice.${end}`, import.meta.url), "utf8");
  const names = [...read("js").matchAll(/className = "([^"]+)"/g)].map(([, name]) => name);
  assert.ok(names.length, "class を読めていない（この検査は何も見ていない）");
  for (const name of ["notice", ...names]) assert.ok(read("css").includes(`.${name}{`), name);
});
