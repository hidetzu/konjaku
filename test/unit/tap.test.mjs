// 地図を押したことの見分けと、すべり。
import { test } from "node:test";
import assert from "node:assert/strict";
import { isRepeat, watchPress, watchKey, rest, identifyPress, arrowStep, NO_PRESS, startPress, touchMap, releaseMap, cancelTouch, rememberSpot, isClickTaken, decideCreditPress, holdArrow, releaseArrow } from "../../public/map/tap.js";

const before = { x: 100, y: 200, t: 1000 };

test("続けて 2 回: すぐ、近くを押したときだけ、2 回目とみなす", () => {
  for (const [name, x, y, t, expectation] of [
    ["同じ所をすぐ", 100, 200, 1150, true], ["指が少しずれた", 120, 215, 1300, true], ["ゆっくりめの 2 回", 100, 200, 1499, true],
    ["少し間を置いた", 100, 200, 1500, false], ["離れた所", 144, 200, 1150, false], ["ななめに離れた所", 135, 235, 1150, false],
  ]) assert.equal(isRepeat(before, { x, y, t }), expectation, name);
});

test("続けて 2 回: 初めの 1 回は、2 回目ではない", () => assert.equal(isRepeat(null, before), false));

test("続けて押す見張り: 見張る物の 2 回目は受けず、覚えも替えない。ほかの物を押したら忘れる", () => {
  const press = (last, more = {}) => watchPress(last, { isKeyboard: false, isWatched: true, ...before, ...more });
  assert.deepEqual(press(null), { last: before, shouldIgnore: false });
  assert.deepEqual(press(null, { isWatched: false }), { last: null, shouldIgnore: false });
  for (const isWatched of [true, false]) assert.deepEqual(press(before, { t: 1499, isWatched }), { last: before, shouldIgnore: true });
  assert.deepEqual(press(before, { t: 1500 }), { last: { ...before, t: 1500 }, shouldIgnore: false });
  assert.deepEqual(press(before, { x: 300, isWatched: false }), { last: null, shouldIgnore: false });
  // キーボードは、焦点が離れた所へ移っても、同じ所を押したと見る
  const { last } = press(null, { isKeyboard: true });
  assert.deepEqual(last, { x: 0, y: 0, t: 1000 });
  assert.equal(press(last, { isKeyboard: true, x: 300, y: 900, t: 1200 }).shouldIgnore, true);
});

test("続けて押す見張り: 押すキーの、見張る物での押したままだけを受けない。ほかのキーで忘れる", () => {
  const key = (name, isHeld, isWatched) => watchKey(before, { key: name, isHeld, isWatched });
  for (const name of ["Enter", " "]) for (const isHeld of [true, false]) for (const isWatched of [true, false])
    assert.deepEqual(key(name, isHeld, isWatched), { last: before, shouldIgnore: isHeld && isWatched });
  assert.deepEqual(key("Tab", true, true), { last: null, shouldIgnore: false });
});

test("すべり: 押したときは全部残り、0.2 秒で着く。戻らず、着いたあとは動かない", () => {
  assert.equal(rest(0), 1);
  assert.equal(rest(-5), 1);   // 時計が前後しても、行き過ぎない
  assert.equal(rest(200), 0);
  assert.equal(rest(9999), 0);
  const items = Array.from({ length: 21 }, (_, i) => rest(i * 10));
  assert.ok(items.every((v, i) => !i || v < items[i - 1]), items.join());
});

test("何を押したか: 44px の中の、いちばん近い印。外なら地面", () => {
  const monument = { id: "碑", x: 100, y: 100 }, numbering = { id: "番号", x: 130, y: 100 }, here = { id: "ここ", x: 100, y: 140, width: 24, height: 24 };
  for (const [name, x, y, expectation] of [
    ["真ん中", 100, 100, monument], ["広さの端", 78, 122, monument], ["端の外", 77, 100, null], ["離れた地面", 300, 300, null],
    ["重なる所の、碑に近い側", 114, 100, monument], ["重なる所の、番号に近い側", 116, 100, numbering],
    ["広さを決めた印の中", 100, 129, here], ["広さを決めた印の外", 100, 153, null], ["広さは重なるが、碑のほうが近い", 100, 119, monument],
  ]) for (const items of [[monument, numbering, here], [here, numbering, monument]]) assert.equal(identifyPress({ x, y }, items), expectation, name);
  assert.equal(identifyPress({ x: 0, y: 0 }, []), null);
});

test("矢印キー: 向きのとおりに同じ幅だけ動く。ほかのキーでは動かない", () => {
  const { x: size } = arrowStep("ArrowRight");
  assert.ok(size > 0);
  const toPair = (key) => { const r = arrowStep(key); return [r.x + 0, r.y + 0]; };
  assert.deepEqual(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map(toPair), [[-size, 0], [size, 0], [0, -size], [0, size]]);
  for (const key of ["Enter", "a", "", "toString"]) assert.equal(arrowStep(key), null, key);
});

// 出来事を順に流して、することを並べる。離したときは、することの名。click は、下の物へ渡すか
const flow = (events) => {
  let press = NO_PRESS;
  return events.map(([kind, { id = 1, x = 200, t = 0, isOnMap = true, isToClose = false, isTap = true, isByKeyboard = false } = {}]) => {
    if (kind === "触れる") {
      press = startPress(press, { isPrimary: id === 1, isOnMap, spot: { x, y: 200, t } });
      if (isOnMap && id === 1) press = touchMap(press, { id, isToClose });
      return press.isSecond ? "2 回目" : "";
    }
    if (kind === "離す") { const { press: next, action } = releaseMap(press, { id, isTap }); press = next; return action; }
    if (kind === "引き終わる") { press = rememberSpot(press, []); return ""; }
    if (kind === "ボタンが消える") { press = rememberSpot(press, [{ x: 300, y: 200, t: 0 }, { x: 100, y: 200, t: 0 }]); return ""; }
    if (kind === "取り上げ") { const next = cancelTouch(press, id), isMine = next !== press; press = next; return isMine ? "止める" : ""; }
    return isClickTaken(press, { isByKeyboard }) ? "渡さない" : "渡す";
  });
};
const DOWN = ["触れる"], UP = ["離す"], CLICK = ["click"], BOARD = { isOnMap: false };
for (const [name, events, expected] of [
  ["1 回押す", [DOWN, UP, CLICK], ["", "select", "渡さない"]],
  ["同じ所を続けて 2 回押す", [DOWN, UP, CLICK, ["触れる", { t: 150 }], UP, CLICK], ["", "select", "渡さない", "2 回目", "none", "渡さない"]],
  ["続けて 3 回押す。3 回目は、1 回目から数える", [DOWN, UP, ["触れる", { t: 300 }], UP, ["触れる", { t: 600 }], UP], ["", "select", "2 回目", "none", "", "select"]],
  ["間を置いて 2 回押す", [DOWN, UP, ["触れる", { t: 600 }], UP], ["", "select", "", "select"]],
  ["2 本指", [DOWN, ["触れる", { id: 2 }], ["離す", { id: 2 }], UP, CLICK], ["", "", "none", "none", "渡す"]],
  ["2 本目が、板に触れる", [DOWN, ["触れる", { id: 2, ...BOARD }], UP], ["", "", "none"]],
  ["引く", [DOWN, ["離す", { isTap: false }], CLICK], ["", "none", "渡す"]],
  ["引いて、同じ所をすぐ押す", [DOWN, ["引き終わる"], ["離す", { isTap: false }], ["触れる", { t: 100 }], UP], ["", "", "none", "", "select"]],
  ["取り上げられる", [DOWN, ["取り上げ", { id: 2 }], ["取り上げ"], UP, CLICK], ["", "", "止める", "none", "渡す"]],
  ["離さず外れて、次を押す", [DOWN, ["触れる", { x: 100, t: 900 }], UP], ["", "", "select"]],
  ["見かたを替えて消えたボタンの所を、すぐ押す", [["ボタンが消える"], ["触れる", { x: 300, t: 100 }], UP, ["触れる", { x: 100, t: 400 }], UP, ["触れる", { x: 100, t: 600 }], UP], ["", "2 回目", "none", "2 回目", "none", "", "select"]],
  ["メニューか文字盤を閉じるために押す", [["触れる", { isToClose: true }], UP, CLICK], ["", "close", "渡さない"]],
  ["地図を押してすぐ、板の同じ所を押す", [DOWN, UP, ["触れる", { t: 100, ...BOARD }], CLICK], ["", "select", "2 回目", "渡さない"]],
  ["地図を押して、間を置いて板を押す", [DOWN, UP, ["触れる", { t: 600, ...BOARD }], CLICK], ["", "select", "", "渡す"]],
  ["板を押してすぐ、地図の同じ所を押す", [["触れる", BOARD], CLICK, ["触れる", { t: 100 }], UP], ["", "渡す", "", "select"]],
  ["地図を押したあとの、キーボードの押し", [DOWN, UP, ["click", { isByKeyboard: true }]], ["", "select", "渡す"]],
]) test(`押し: ${name}`, () => assert.deepEqual(flow(events), expected));

test("出典の札: 下に見えている印が在れば、出典を開かずに印を押す。キーボード、開いているとき、中の字は、出典のまま", () => {
  const given = { isByKeyboard: false, isOpen: false, isInBox: false };
  for (const [mark, expected] of [[null, "credit"], [{ kind: "stop" }, "number"], [{ kind: "ここ" }, "mark"]]) {
    assert.equal(decideCreditPress({ ...given, mark }), expected);
    for (const key of Object.keys(given)) assert.equal(decideCreditPress({ ...given, [key]: true, mark }), "credit", key);
  }
});

test("矢印キーの押し: 最後の 1 つを離したときに終わる。押し続けても増えない", () => {
  const on = { isOnMap: true, isNarrow: false, hasModifier: false };
  const left = holdArrow([], "ArrowLeft", on), again = holdArrow(left.held, "ArrowLeft", on), both = holdArrow(again.held, "ArrowUp", on);
  assert.deepEqual([left.step, again.held, both.held], [arrowStep("ArrowLeft"), ["ArrowLeft"], ["ArrowLeft", "ArrowUp"]]);
  assert.deepEqual(releaseArrow(both.held, "ArrowLeft"), { held: ["ArrowUp"], isEnd: false });
  assert.deepEqual(releaseArrow(["ArrowUp"], "ArrowUp"), { held: [], isEnd: true });
  assert.deepEqual(releaseArrow([], "ArrowUp"), { held: [], isEnd: false });
  for (const other of [{ isOnMap: false }, { isNarrow: true }, { hasModifier: true }]) assert.deepEqual(holdArrow(["ArrowUp"], "ArrowLeft", { ...on, ...other }), { held: ["ArrowUp"], step: null });
  assert.deepEqual(holdArrow([], "Enter", on), { held: [], step: null });
});
