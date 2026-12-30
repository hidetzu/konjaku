// 地図を押したことの見分けと、すべり（public/tap.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const { 続けてか, 残り } = 読み込む("tap.js").KonjakuTap;
const 前 = { x: 100, y: 200, t: 1000 };

test("続けて 2 回: すぐ、近くを押したときだけ、2 回目とみなす", () => {
  for (const [名, x, y, t, 望み] of [
    ["同じ所をすぐ", 100, 200, 1150, true], ["指が少しずれた", 120, 215, 1300, true], ["ゆっくりめの 2 回", 100, 200, 1499, true],
    ["少し間を置いた", 100, 200, 1500, false], ["離れた所", 144, 200, 1150, false], ["ななめに離れた所", 135, 235, 1150, false],
  ]) assert.equal(続けてか(前, { x, y, t }), 望み, 名);
});

test("続けて 2 回: 初めの 1 回は、2 回目ではない", () => assert.equal(続けてか(null, 前), false));

test("すべり: 押したときは全部残り、0.2 秒で着く。戻らず、着いたあとは動かない", () => {
  assert.equal(残り(0), 1);
  assert.equal(残り(-5), 1);   // 時計が前後しても、行き過ぎない
  assert.equal(残り(200), 0);
  assert.equal(残り(9999), 0);
  const 並び = Array.from({ length: 21 }, (_, i) => 残り(i * 10));
  assert.ok(並び.every((v, i) => !i || v < 並び[i - 1]), 並び.join());
});
