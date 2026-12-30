// 地図を押したことの見分け（public/tap.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const { 続けてか } = 読み込む("tap.js").KonjakuTap;
const 前 = { x: 100, y: 200, t: 1000 };

test("続けて 2 回: すぐ、近くを押したときだけ、2 回目とみなす", () => {
  for (const [名, x, y, t, 望み] of [
    ["同じ所をすぐ", 100, 200, 1150, true], ["指が少しずれた", 120, 215, 1300, true], ["ゆっくりめの 2 回", 100, 200, 1499, true],
    ["少し間を置いた", 100, 200, 1500, false], ["離れた所", 144, 200, 1150, false], ["ななめに離れた所", 135, 235, 1150, false],
  ]) assert.equal(続けてか(前, { x, y, t }), 望み, 名);
});

test("続けて 2 回: 初めの 1 回は、2 回目ではない", () => assert.equal(続けてか(null, 前), false));
