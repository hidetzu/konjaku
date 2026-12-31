// 地図を押したことの見分けと、すべり（public/map/tap.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { isRepeat, rest, identifyPress, arrowStep } = loadScript("map/tap.js").KonjakuTap;
const before = { x: 100, y: 200, t: 1000 };

test("続けて 2 回: すぐ、近くを押したときだけ、2 回目とみなす", () => {
  for (const [name, x, y, t, expectation] of [
    ["同じ所をすぐ", 100, 200, 1150, true], ["指が少しずれた", 120, 215, 1300, true], ["ゆっくりめの 2 回", 100, 200, 1499, true],
    ["少し間を置いた", 100, 200, 1500, false], ["離れた所", 144, 200, 1150, false], ["ななめに離れた所", 135, 235, 1150, false],
  ]) assert.equal(isRepeat(before, { x, y, t }), expectation, name);
});

test("続けて 2 回: 初めの 1 回は、2 回目ではない", () => assert.equal(isRepeat(null, before), false));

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
