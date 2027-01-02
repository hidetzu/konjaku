// 地図に触る手。どの合図で地図が動き、いつ場所を選び、すべりがどこへ着くか。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHand } from "../../public/map/hand.js";

// 時計と描く時は、手で進める。center は地図の真ん中、seen は画面の真ん中に見えている所
const setUp = () => {
  const calls = [], center = { x: 0, y: 0 };
  let time = 0, frames = new Map(), count = 0, isSliding = false;
  const hand = createHand({
    now: () => time,
    requestFrame: (run) => { frames.set(++count, run); return count; }, cancelFrame: (frame) => { frames.delete(frame); },
    moveCenter: ({ x, y }) => { center.x += x; center.y += y; },
    redraw: () => calls.push("描く"), hold: () => calls.push("待たせる"), resume: () => calls.push("待ち直す"), endDrag: () => calls.push("引き終わり"),
    showSliding: (v) => { isSliding = v; },
  });
  const wait = (ms) => { time += ms; };   // 描く時が来ないまま、時間だけ過ぎる
  const pass = (ms) => { wait(ms); const due = frames; frames = new Map(); for (const run of due.values()) run(); };
  const round = (v) => Math.round(v * 1e6) / 1e6 + 0;
  return {
    hand, wait, pass, center: () => [round(center.x), round(center.y)],
    seen: () => { const { x, y } = hand.offset(); return [round(center.x + x), round(center.y + y)]; },
    // 押した所へ。真ん中を先に移し、戻る分をすべらせる
    glide: (x, y) => { center.x += x; center.y += y; hand.glideTo({ x: -x, y: -y }); },
    calls: () => calls.splice(0), isSliding: () => isSliding, waitingFrames: () => frames.size,
  };
};
const at = (clientX, clientY, more = {}) => ({ pointerId: 1, pointerType: "touch", clientX, clientY, ...more });
const mouse = { pointerType: "mouse" }, other = { pointerId: 2 };
const near = (actual, expected, message) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-5, `${message}: ${actual}（${expected} のはず）`));

test("置いて離すと、押したと知らせる。地図は動かさず、場所も選ばない", () => {
  const { hand, center, calls } = setUp();
  hand.press(at(100, 100)); assert.equal(hand.release(at(103, 104)), true);
  assert.deepEqual([center(), calls()], [[0, 0], []]);
  assert.equal(hand.release(at(100, 100)), false, "離したあとに、もう 1 度離した");
});

test("引いたと見なすのは、指は 10px、マウスは 4px から。超えたら、触った所からの分をまとめて動かす", () => {
  for (const [name, more, distance, isDrag] of [["指 9px", {}, 9, false], ["指 10px", {}, 10, true], ["マウス 3px", mouse, 3, false], ["マウス 4px", mouse, 4, true]]) {
    const { hand, center, calls } = setUp();
    hand.press(at(100, 100, more)); hand.move(at(100 + distance, 100, more));
    assert.deepEqual([center(), calls()], isDrag ? [[-distance, 0], ["描く"]] : [[0, 0], []], name);
  }
});

test("引くと指に付いてきて、離したら 1 回だけ選ぶ。押したとは知らせない", () => {
  const { hand, center, calls } = setUp();
  hand.press(at(100, 100)); hand.move(at(130, 100)); hand.move(at(130, 80));
  assert.equal(hand.release(at(120, 80)), false);
  assert.deepEqual([center(), calls()], [[-20, 20], ["描く", "描く", "描く", "引き終わり"]]);
  hand.move(at(300, 300)); assert.deepEqual([center(), calls()], [[-20, 20], []], "離したあとの動きで、地図が動いた");
});

test("離すまで動きが届かなくても、離した所までを引いた分にする", () => {
  const { hand, center, calls } = setUp();
  hand.press(at(100, 100)); assert.equal(hand.release(at(160, 100)), false);
  assert.deepEqual([center(), calls()], [[-60, 0], ["描く", "引き終わり"]]);
});

test("取り上げられるか 2 本目が触れたら、引いた所を選んで終わる。引いていなければ、何も選ばない", () => {
  const dragged = setUp();
  dragged.hand.press(at(100, 100)); dragged.hand.move(at(140, 100)); dragged.hand.stop();
  assert.deepEqual([dragged.center(), dragged.calls()], [[-40, 0], ["描く", "引き終わり"]]);
  const pressed = setUp();
  pressed.hand.press(at(100, 100)); pressed.hand.stop();
  for (const { hand, calls, center } of [dragged, pressed]) {
    const before = center(); hand.move(at(300, 300)); hand.stop();
    assert.deepEqual([hand.release(at(300, 300)), center(), calls()], [false, before, []], "終わったあとの同じ指が、まだ効いている");
  }
});

test("ほかの指の動きと、離したことは、受けない", () => {
  const { hand, center, calls } = setUp();
  hand.press(at(100, 100)); hand.move(at(300, 300, other));
  assert.deepEqual([hand.release(at(300, 300, other)), center(), calls()], [false, [0, 0], []]);
  assert.equal(hand.release(at(100, 100)), true, "ほかの指が動いたら、引いたことになった");
  hand.press(at(100, 100));
  hand.move(at(120, 100)); hand.move(at(300, 300, other)); hand.release(at(300, 300, other));
  assert.deepEqual([center(), calls()], [[-20, 0], ["描く"]]);
  hand.release(at(120, 100)); assert.deepEqual(calls(), ["描く", "引き終わり"]);
});

test("離した合図が来ないまま次に触れたら、前の分を終えてから始める", () => {
  const { hand, center, calls } = setUp();
  hand.press(at(100, 100)); hand.move(at(130, 100)); hand.press(at(200, 200, other));
  assert.deepEqual([center(), calls()], [[-30, 0], ["描く", "引き終わり"]]);
  hand.move(at(220, 200, other)); assert.deepEqual(center(), [-50, 0]);
});

test("すべり: 見えている所から始まり、着いたら終わる。着いたあとは描かない", () => {
  const { hand, pass, glide, center, seen, calls, isSliding, waitingFrames } = setUp();
  glide(100, -60);
  assert.deepEqual([center(), seen(), isSliding()], [[100, -60], [0, 0], true]);
  pass(50); const [x, y] = seen(); assert.ok(x > 0 && x < 100 && y < 0 && y > -60, `途中に居ない: ${x}, ${y}`);
  pass(150); assert.deepEqual([seen(), isSliding(), waitingFrames()], [[100, -60], false, 0]);
  assert.deepEqual(calls(), ["描く", "描く"]);
  hand.stop(); assert.deepEqual([center(), calls()], [[100, -60], []]);
});

test("すべりの途中で触ると、そこで止まる。引くと、止まった所から指に付いてくる", () => {
  const { hand, pass, glide, seen, center, calls, isSliding, waitingFrames } = setUp();
  glide(100, -60); pass(50); const stopped = seen(); calls();
  hand.press(at(10, 10)); assert.deepEqual([calls(), waitingFrames(), isSliding()], [["待たせる", "描く"], 0, true]);
  pass(500); near(seen(), stopped, "触っているのに動いた");
  hand.move(at(40, 10)); near(seen(), [stopped[0] - 30, stopped[1]], "止まった所から動いていない");
  assert.deepEqual([isSliding(), seen()], [false, center()]);
  hand.release(at(40, 10)); pass(500); near(seen(), [stopped[0] - 30, stopped[1]], "離したら、また動いた");
  assert.deepEqual(calls(), ["描く", "描く", "引き終わり"]);
});

test("すべりの途中で触って、引かずに離れたら、続きをすべって同じ所に着く（離した・取り上げられた）", () => {
  for (const [name, end, isPressed] of [["離した", (hand) => hand.release(at(10, 10)), true], ["取り上げられた", (hand) => hand.stop(), undefined]]) {
    const { hand, pass, glide, seen, calls, isSliding } = setUp();
    glide(100, -60); pass(50); const stopped = seen();
    hand.press(at(10, 10)); pass(500); calls();
    assert.equal(end(hand), isPressed, name);
    assert.deepEqual(calls(), ["待ち直す"], name); near(seen(), stopped, `${name}: 離したとたんに、とんだ`);
    pass(200); assert.deepEqual([seen(), isSliding()], [[100, -60], false], name);
  }
});

test("すべりの途中で、もう 1 回押す: 止まった所から、新しい所へすべる。前の行き先へは行かない", () => {
  const { hand, pass, glide, seen, center, calls, waitingFrames } = setUp();
  glide(100, 0); pass(50); const stopped = seen();
  hand.press(at(10, 10)); assert.equal(hand.release(at(10, 10)), true);
  // 使う側は、押したと聞いてから、止まった所を真ん中にして、次の所へ移す
  hand.settle(); near(center(), stopped, "止まった所が、真ん中になっていない");
  glide(0, 80); near(seen(), stopped, "次を始めたら、とんだ");
  assert.equal(waitingFrames(), 1, "前のすべりが残っている");
  calls(); pass(100); assert.deepEqual(calls(), ["描く"]);
  pass(100); near(seen(), [stopped[0], 80], "新しい所に着いていない");
});

test("すべっている途中に、指で触らずに次へ替わっても、すべりは 1 つだけ", () => {
  const { hand, pass, glide, seen, waitingFrames } = setUp();
  glide(100, 0); pass(50); hand.settle(); const from = seen();
  glide(50, 0); glide(0, 30); assert.equal(waitingFrames(), 1);
  pass(200); near(seen(), [from[0] + 50, 30], "着く所が違う"); assert.equal(waitingFrames(), 0);
});

test("すべりの途中で、続けて押した 2 回目を使う側が取り合わなくても、初めの所に着く", () => {
  const { hand, pass, glide, seen } = setUp();
  glide(100, 0);
  for (let i = 0; i < 3; i++) { pass(30); hand.press(at(10, 10)); pass(30); hand.release(at(10, 10)); }
  pass(200); assert.deepEqual(seen(), [100, 0]);
});

test("触れているあいだに画面の大きさや板の高さが替わる: 止めたすべりが在れば地面はとばず、引いても離しても続きが合う", () => {
  for (const dy of [40, -40]) {
    const { hand, pass, glide, seen } = setUp();
    glide(100, -60); pass(50); const [x, y] = seen();
    hand.press(at(10, 10)); hand.shift(dy);
    near(seen(), [x, y + dy], "印が動いた分だけ、ずらしていない");
    hand.move(at(40, 10)); near(seen(), [x - 30, y + dy], "引き始めに、とんだ");
    hand.shift(dy); near(seen(), [x - 30, y + dy], "引いているあいだは、指に付いたまま");
    const released = setUp();
    released.glide(100, -60); released.pass(50); released.hand.press(at(10, 10)); released.hand.shift(dy); released.hand.release(at(10, 10));
    near(released.seen(), [x, y + dy], "離したとたんに、とんだ");
    released.pass(200); assert.deepEqual(released.seen(), [100, -60], "着く所が替わった");
  }
});

test("すべりが無いときに高さが替わっても、触れている指の始まりと、地図の真ん中は替わらない", () => {
  const { hand, center, seen, calls } = setUp();
  hand.shift(40); hand.press(at(100, 100)); hand.shift(40);
  assert.deepEqual([center(), seen(), calls()], [[0, 0], [0, 0], []]);
  hand.move(at(109, 100)); assert.deepEqual(center(), [0, 0]);
  hand.move(at(115, 100)); assert.deepEqual(center(), [-15, 0]);
});

test("すべっている途中に高さが替わっても地面はとばず、着く所は同じ。着く間際でも、行き過ぎない", () => {
  for (const ms of [0, 50, 199]) {
    const { hand, pass, glide, seen } = setUp();
    glide(100, -60); pass(ms); const [x, y] = seen();
    hand.shift(40); near(seen(), [x, y + 40], `${ms}ms`);
    pass(200); assert.deepEqual(seen(), [100, -60], `${ms}ms`);
  }
  const { hand, pass, glide, seen } = setUp();
  glide(100, -60); hand.press(at(10, 10)); hand.stop(); pass(200); hand.shift(40); assert.deepEqual(seen(), [100, -60]);
});

test("着いているのに、まだ描いていないときに触っても、着いた所のまま", () => {
  const { hand, wait, glide, seen } = setUp();
  glide(100, 0); wait(300); hand.press(at(10, 10)); hand.shift(40); assert.deepEqual(seen(), [100, 0]);
  hand.move(at(40, 10)); assert.deepEqual(seen(), [70, 0]);
});

test("settle は見えている所で、drop は着く所で終える。どちらも、触れている指は効いたまま", () => {
  for (const isTouching of [false, true]) for (const way of ["settle", "drop"]) {
    const name = `${way}・${isTouching ? "触れている" : "すべる"}`, { hand, pass, glide, seen, center, calls, isSliding, waitingFrames } = setUp();
    glide(100, -60); pass(50); const middle = seen();
    if (isTouching) hand.press(at(10, 10));
    calls(); hand[way]();
    near(center(), way === "settle" ? middle : [100, -60], name);
    assert.deepEqual([seen(), isSliding(), waitingFrames(), calls()], [center(), false, 0, []], name);
    const [x, y] = center();
    if (isTouching) { hand.move(at(30, 10)); near(center(), [x - 20, y], `${name}: 指が効かない`); }
    else { pass(500); near(seen(), [x, y], `${name}: まだすべっている`); }
  }
  const { hand, center, calls } = setUp();
  hand.settle(); hand.drop(); hand.press(at(0, 0)); hand.move(at(20, 0)); calls(); hand.settle(); hand.drop();
  assert.deepEqual([center(), calls()], [[-20, 0], []], "すべっていないのに、動いた");
});

test("触れているあいだに、ほかからすべらせる: すべらずに、すぐ着く。離しても、そこのまま", () => {
  const { hand, pass, glide, center, seen, isSliding, waitingFrames, calls } = setUp();
  hand.press(at(10, 10)); glide(100, 0);
  assert.deepEqual([seen(), isSliding(), waitingFrames()], [[100, 0], false, 0]);
  assert.equal(hand.release(at(10, 10)), true, "押したことは、いつもと同じく知らせる");
  pass(500); assert.deepEqual([center(), seen(), calls()], [[100, 0], [100, 0], []]);
});

test("触って止めたすべりが在るときも、ほかからすべらせたら、新しい所へすぐ着く。止めた残りは捨てる", () => {
  const { hand, pass, glide, seen, isSliding, waitingFrames } = setUp();
  glide(80, 0); pass(60); hand.press(at(10, 10)); glide(100, 0);
  assert.deepEqual([seen(), isSliding()], [[180, 0], false]);
  hand.release(at(10, 10)); pass(500);
  assert.deepEqual([seen(), waitingFrames()], [[180, 0], 0]);
});

test("触れているあいだに着いたあとも、引けば指に付いてくる。引いているあいだに着いたときも同じ", () => {
  const { hand, glide, seen, waitingFrames } = setUp();
  hand.press(at(10, 10)); glide(100, 0); hand.move(at(30, 10)); assert.deepEqual(seen(), [80, 0]);
  glide(100, 0); assert.deepEqual([seen(), waitingFrames()], [[180, 0], 0]);
  hand.move(at(40, 10)); assert.deepEqual(seen(), [170, 0]);
});

test("矢印キー: 押すたびに同じ幅だけ動き、最後の 1 つを離したときだけ、引き終わりになる。ほかのキーは受けない", () => {
  const { hand, center, calls } = setUp(), press = (key, hasModifier = false) => hand.pressKey(key, { hasModifier });
  assert.deepEqual([press("ArrowRight"), press("ArrowRight"), press("ArrowDown"), press("a"), press("ArrowUp", true)], [true, true, true, false, false]);
  assert.deepEqual([center(), calls()], [[64, 32], ["待たせる", "描く", "待たせる", "描く", "待たせる", "描く"]]);
  hand.releaseKey("ArrowRight"); hand.releaseKey("a"); assert.deepEqual(calls(), []);
  hand.releaseKey("ArrowDown"); assert.deepEqual(calls(), ["引き終わり"]);
  press("ArrowLeft"); press("ArrowUp"); calls(); hand.releaseKeys(); hand.releaseKeys(); assert.deepEqual(calls(), ["引き終わり"]);
});

test("すべっている途中に矢印キーを押すと、見えている所から動く", () => {
  const { hand, center, seen, glide, wait } = setUp();
  glide(100, 0); wait(100); const [x] = seen();
  hand.pressKey("ArrowRight", { hasModifier: false });
  near(center(), [x + 32, 0], "止まった所からでない");
});
