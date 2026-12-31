// 待っている間に出た姿のうち、許さない物を、いつからいつまで出ていたかと一緒に言うこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { findStrays, tellStrays } from "../render/watch-drawn.mjs";

const at = (top) => ({ save: top === null ? null : { left: 10, top, width: 56, height: 56, text: "☆保存", image: null } });
const isRight = ({ save }) => save?.top === 100;
const taken = (...steps) => ({ log: steps.map(([from, top]) => ({ at: from, seen: at(top) })), now: 2000 });

test("ずっと正しい所なら、何も返さない", () => { assert.deepEqual(findStrays(taken([0, 100]), isRight), []); });
test("いっときずれて戻った分だけを、いつからいつまでと、どこにで言う", () => {
  const strays = findStrays(taken([0, 100], [300, 160], [1300, 100]), isRight);
  assert.equal(tellStrays(strays), "300〜1300 ミリ秒に save 左 10・上 160・幅 56・高さ 56「☆保存」");
});
test("見たい要素が同じままなら、ほかの要素が動いても 1 つにまとめる。ほかの要素は、所だけ言う", () => {
  const seen = (tabsTop) => ({ ...at(160), tabs: { left: 0, top: tabsTop, width: 390, height: 56, text: "地図", image: null } });
  const strays = findStrays({ log: [{ at: 0, seen: seen(500) }, { at: 40, seen: seen(520) }], now: 90 }, isRight);
  assert.equal(tellStrays(strays), "0〜90 ミリ秒に save 左 10・上 160・幅 56・高さ 56「☆保存」（tabs 左 0・上 500）");
});
test("ずれたまま、または出ていないままなら、見た時まで続いていたと言う", () => {
  assert.equal(tellStrays(findStrays(taken([0, 100], [500, null]), isRight)), "500〜2000 ミリ秒に save 出ていない");
});
test("多いときは 3 つだけ言い、残りは数で言う", () => {
  assert.match(tellStrays(findStrays(taken([0, 1], [1, 2], [2, 3], [3, 4], [4, 5]), isRight)), /／ ほか 2 回$/);
});
test("自分で書いた読み方なら、読んだ物をそのまま言う", () => {
  const strays = findStrays({ log: [{ at: 0, seen: { isPressable: true } }, { at: 100, seen: { isPressable: false } }, { at: 350, seen: { isPressable: true } }], now: 900 }, (seen) => seen.isPressable);
  assert.equal(tellStrays(strays), '100〜350 ミリ秒に {"isPressable":false}');
});
