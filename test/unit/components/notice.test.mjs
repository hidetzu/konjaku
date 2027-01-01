// お知らせの順番待ちと、部品の中身。秒は外から進め、要素は作り物を使う。焦点、マウス、幅は、ブラウザで見る。
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNotice, createNoticeQueue } from "../../../public/components/notice/notice.js";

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

test("何も無ければ、何も出さず、聞き直しも要らない", () => {
  const queue = createNoticeQueue();
  queue.drop("save"); queue.clear();
  assert.deepEqual(queue.read({ now: 5, isHeld: false }), { shown: null, isNew: false, waitMs: null });
});

const createElement = (tagName) => ({
  tagName, hidden: false, children: [], listeners: {}, textContent: "", writes: 0,
  addEventListener(type, run) { this.listeners[type] = run; },
  replaceChildren(...children) { this.children = children; this.writes++; },
  contains(other) { return other === this || this.children.includes(other); },
  closest(selector) { return selector === this.tagName ? this : null; },
  set innerHTML(_) { assert.fail("字を HTML として入れた"); },
});
beforeEach(() => { globalThis.document = { createElement, activeElement: null }; });
afterEach(() => { delete globalThis.document; });
const setUpPart = () => {
  const el = createElement("p"), told = [];
  const notice = createNotice(el, { onAction: (key) => told.push(`押した ${key}`), onHold: (isHeld) => told.push(isHeld), onFocusLost: () => told.push("焦点が消えた") });
  return { el, told, notice, send: (type, given) => el.listeners[type](given),
    look: () => (el.hidden ? null : el.children.map(({ tagName, type, href, textContent }) => [tagName, type ?? href, textContent])) };
};

test("渡された 1 つを、字のまま出す。href が在ればリンク、無ければボタン。null なら隠れる", () => {
  const { notice, look } = setUpPart();
  assert.equal(look(), null, "渡す前から、空の黒い箱が出ている");
  notice.render({ key: "save", text: "<b>保存</b>", action: { label: "<i>見る</i>", href: "./x" }, duration: 1 });
  assert.deepEqual(look(), [["span", undefined, "<b>保存</b>"], ["a", "./x", "<i>見る</i>"]]);
  notice.render(removed); assert.deepEqual(look(), [["span", undefined, "外した"], ["button", "button", "戻す"]]);
  notice.render(guiding); assert.deepEqual(look(), [["span", undefined, "案内"]]);
  notice.render(null); assert.equal(look(), null);
});

test("中身が同じなら触らない。話か、字か、押せる物が違えば替える", () => {
  const { el, notice } = setUpPart();
  notice.render(removed); notice.render({ ...removed, action: { ...removed.action }, duration: 1 }); assert.equal(el.writes, 1);
  for (const change of [{ key: "x" }, { text: "x" }, { action: { label: "x" } }, { action: { label: "戻す", href: "./y" } }, { action: undefined }]) {
    const before = el.writes; notice.render({ ...removed, ...change }); assert.equal(el.writes, before + 1, JSON.stringify(change)); notice.render(removed);
  }
});

test("ボタンを押すと、いま出ている話を知らせる。字とリンクでは知らせない", () => {
  const { el, notice, send, told } = setUpPart();
  notice.render(removed); for (const target of el.children) send("click", { target });
  notice.render(saved); for (const target of el.children) send("click", { target });
  assert.deepEqual(told, ["押した save"]);
});

test("載せたと焦点は、合わせて 1 つの合図。両方が離れてから、離れたと言う。指は数えない", () => {
  const { el, notice, send, told } = setUpPart();
  notice.render(removed);
  send("pointerenter", { pointerType: "touch" }); assert.deepEqual(told, []);
  send("pointerenter", { pointerType: "mouse" }); send("focusin", {}); send("pointerleave", {}); assert.deepEqual(told, [true]);
  send("focusout", { relatedTarget: el.children[1] }); assert.deepEqual(told, [true]);
  send("focusout", { relatedTarget: null }); assert.deepEqual(told, [true, false]);
});

test("焦点の在る物が替わるか消えると、離れたと言ってから、焦点が消えたと言う。外に在れば言わない", () => {
  for (const next of [saved, null]) {
    const { el, notice, send, told } = setUpPart();
    notice.render(removed); globalThis.document.activeElement = el.children[1]; send("focusin", {});
    notice.render({ ...removed }); assert.deepEqual(told, [true]);
    notice.render(next); assert.deepEqual(told, [true, false, "焦点が消えた"]);
    globalThis.document.activeElement = null; notice.render(guiding); assert.equal(told.length, 3);
  }
});

test("載せたまま隠れたら、離れたと言う。載せたまま替わったら、載せたまま", () => {
  const { notice, send, told } = setUpPart();
  notice.render(removed); send("pointerenter", { pointerType: "mouse" });
  notice.render(here); assert.deepEqual(told, [true]);
  notice.render(null); assert.deepEqual(told, [true, false]);
});

test("載せたまま替わり、離れた合図が無いまま外の物に入っても、離れたと言い、時間で閉じる", () => {
  const { act, pass, hold, log } = setUp(), el = createElement("p"), told = [];
  const notice = createNotice(el, { onAction() {}, onHold: (isHeld) => { told.push(isHeld); hold(isHeld); }, onFocusLost() {} });
  const enter = (target) => notice.notePointerOver(target), outside = createElement("div");
  act((queue) => queue.push(saved)); notice.render(saved); enter(outside); assert.deepEqual(told, [], "載せていないのに、知らせた");
  el.listeners.pointerenter({ pointerType: "mouse" }); pass(1000);
  act((queue) => queue.push(removed)); notice.render(removed); enter(el.children[0]); enter(el); pass(5000);
  assert.deepEqual([told, log], [[true], [[0, "保存"], [1000, "外した"]]], "載せているのに、離れたと言ったか、閉じた");
  enter(outside); pass(9000);
  assert.deepEqual([told, log.slice(2)], [[true, false], [[7000, null]]], "外に入っても、離れたと言わないか、閉じない");
  enter(outside); el.listeners.pointerleave({}); assert.equal(told.length, 2, "離れたと、2 度言った");
});

test("部品が付ける class は、部品の CSS に在る", () => {
  const read = (end) => readFileSync(new URL(`../../../public/components/notice/notice.${end}`, import.meta.url), "utf8");
  const names = [...read("js").matchAll(/className = "([^"]+)"/g)].map(([, name]) => name);
  assert.ok(names.length, "class を読めていない（この検査は何も見ていない）");
  for (const name of ["notice", ...names]) assert.ok(read("css").includes(`.${name}{`), name);
});
