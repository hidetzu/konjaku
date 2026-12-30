// 地図を押したことの見分けと、すべり（public/tap.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { 続けてか, 残り, 何を押したか, arrowStep } = loadScript("tap.js").KonjakuTap;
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

test("何を押したか: 44px の中の、いちばん近い印。外なら地面", () => {
  const 碑 = { id: "碑", x: 100, y: 100 }, 番号 = { id: "番号", x: 130, y: 100 }, ここ = { id: "ここ", x: 100, y: 140, 幅: 24, 高: 24 };
  for (const [名, x, y, 望み] of [
    ["真ん中", 100, 100, 碑], ["広さの端", 78, 122, 碑], ["端の外", 77, 100, null], ["離れた地面", 300, 300, null],
    ["重なる所の、碑に近い側", 114, 100, 碑], ["重なる所の、番号に近い側", 116, 100, 番号],
    ["広さを決めた印の中", 100, 129, ここ], ["広さを決めた印の外", 100, 153, null], ["広さは重なるが、碑のほうが近い", 100, 119, 碑],
  ]) for (const 並び of [[碑, 番号, ここ], [ここ, 番号, 碑]]) assert.equal(何を押したか({ x, y }, 並び), 望み, 名);
  assert.equal(何を押したか({ x: 0, y: 0 }, []), null);
});

test("矢印キー: 向きのとおりに同じ幅だけ動く。ほかのキーでは動かない", () => {
  const { x: size } = arrowStep("ArrowRight");
  assert.ok(size > 0);
  const toPair = (key) => { const r = arrowStep(key); return [r.x + 0, r.y + 0]; };
  assert.deepEqual(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map(toPair), [[-size, 0], [size, 0], [0, -size], [0, size]]);
  for (const key of ["Enter", "a", "", "toString"]) assert.equal(arrowStep(key), null, key);
});
