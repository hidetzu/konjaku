// ボタンの振る舞い。時計は手で進め、要素は作り物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createButton, FLASH_MS } from "../../../public/components/button/button.js";

const setUp = (onPress = () => {}) => {
  const listeners = [], attributes = {}, waits = [], mark = { textContent: "☆" }, text = { textContent: "共有" };
  const el = { textContent: "全体", hidden: false, isConnected: true, addEventListener: (type, run) => { assert.equal(type, "click"); listeners.push(run); }, setAttribute: (name, value) => { attributes[name] = value; } };
  const button = createButton(el, { onPress, markElement: mark, textElement: text,
    startWait: (run, ms) => { const wait = { run, ms }; waits.push(wait); return () => { waits.splice(waits.indexOf(wait), 1); }; } });
  return { el, attributes, waits, mark, text, button, press: () => Promise.all(listeners.map((run) => run())), pass: () => { for (const { run } of waits.splice(0)) run(); } };
};
const createGate = () => { let open, fail; const promise = new Promise((resolve, reject) => { open = resolve; fail = reject; }); return { promise, open, fail }; };

test("押すと、その場で 1 回走る。終わるまでの 2 度目は受けず、終わったら、また押せる", async () => {
  const gates = [createGate(), createGate()];
  let count = 0;
  const { press } = setUp(() => gates[count++].promise), first = press();
  assert.equal(count, 1, "押した時に始まっていない。待つと、共有や写しがブラウザに断られる");
  const ignored = [press(), press()];
  assert.equal(count, 1, "押しているあいだに、もう 1 回走った");
  await Promise.all(ignored);
  gates[0].open(); await first;
  const second = press();
  assert.equal(count, 2);
  gates[1].open(); await second;
});

test("待つ物の無い押しも、1 回ずつ走る", async () => {
  let count = 0;
  const { press } = setUp(() => { count++; });
  await press(); await press();
  assert.equal(count, 2);
});

for (const [name, fail] of [["その場で", () => { throw new Error("わざと"); }], ["待ったあとで", async () => { await null; throw new Error("わざと"); }]])
  test(`例外が${name}出ても、押せないまま残らない。例外は外へ出る`, async () => {
    let count = 0;
    const { press } = setUp(() => { count++; return fail(); });
    await assert.rejects(press(), /わざと/);
    await assert.rejects(press(), /わざと/);
    assert.equal(count, 2);
  });

test("押しているあいだも、disabled にも隠しもしない", async () => {
  const gate = createGate(), { el, attributes, press } = setUp(() => gate.promise), pressed = press();
  assert.deepEqual([el.disabled, el.hidden, attributes], [undefined, false, {}]);
  gate.open(); await pressed;
});

test("見た目: 渡した物だけが替わる。印と字は、渡した所だけ", () => {
  const { el, attributes, mark, text, button } = setUp(), look = () => [el.hidden, attributes["aria-pressed"], mark.textContent, text.textContent];
  assert.deepEqual(look(), [false, undefined, "☆", "共有"]);
  button.update({ isShown: false }); assert.deepEqual(look(), [true, undefined, "☆", "共有"]);
  button.update({ isPressed: true, mark: "★" }); assert.deepEqual(look(), [true, "true", "★", "共有"]);
  button.update({ isShown: true, isPressed: false, text: "" }); assert.deepEqual(look(), [false, "false", "★", ""]);
  button.update({}); assert.deepEqual(look(), [false, "false", "★", ""]);
  assert.equal(el.textContent, "全体");
});

test("字の所を渡さなければ、ボタンそのものの字を替える", () => {
  const el = { textContent: "受け取る", addEventListener() {} };
  createButton(el, { onPress() {} }).update({ text: "受け取っています" });
  assert.equal(el.textContent, "受け取っています");
});

test("少しの間だけ替えた字は、2.6 秒で元に戻る。続けて呼ぶと、あとの字になり、数え直し、元の字に戻る", () => {
  const { text, waits, button, pass } = setUp();
  button.flash("コピーしました");
  assert.deepEqual([text.textContent, waits.map(({ ms }) => ms), FLASH_MS], ["コピーしました", [2600], 2600]);
  button.flash("写せません");
  assert.deepEqual([text.textContent, waits.length], ["写せません", 1], "前の待ちが残っている");
  pass();
  assert.equal(text.textContent, "共有");
  button.flash("もう一度"); pass();
  assert.equal(text.textContent, "共有");
});

test("字を替えているあいだに update が来たら、替えた字は残り、戻るときに新しい字になる。印はすぐ替わる", () => {
  const { mark, text, button, pass } = setUp();
  button.flash("コピーしました");
  button.update({ text: "送る", mark: "★" });
  assert.deepEqual([text.textContent, mark.textContent], ["コピーしました", "★"]);
  pass();
  assert.equal(text.textContent, "送る");
  button.update({ text: "共有" });
  assert.equal(text.textContent, "共有");
});

test("待つあいだに画面から外れても、あとの字の戻しや update で落ちない。始めから要素が無ければ、作る時に落ちる", async () => {
  const gate = createGate(), { el, text, button, press, pass } = setUp(async () => { await gate.promise; button.flash("コピーしました"); }), pressed = press();
  el.isConnected = false;
  gate.open(); await pressed;
  button.update({ isShown: false }); pass();
  assert.equal(text.textContent, "共有");
  assert.throws(() => createButton(null, { onPress() {} }), TypeError);
});

test("時計を渡さなければ、本物の時計で戻る", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const el = { textContent: "元", addEventListener() {} }, button = createButton(el, { onPress() {} });
  button.flash("一"); t.mock.timers.tick(2000); button.flash("二"); t.mock.timers.tick(2599);
  assert.equal(el.textContent, "二");
  t.mock.timers.tick(1);
  assert.equal(el.textContent, "元");
});
