// Esc で閉じる物の順と、焦点の戻り先。
import { test } from "node:test";
import assert from "node:assert/strict";
import { findEscape } from "../../public/pages/escape-key.js";

// 開いている物, 焦点の在る所, 閉じる物, 焦点を戻す物, ブラウザの動きを止めるか
const TABLE = [
  ["", null, "", null, false],
  ["", "search", "", null, false],
  ["credit", null, "credit", "credit", false],
  ["menu", null, "menu", "menu", false],
  ["menu", "search", "menu", "menu", false],
  ["credit menu", "credit", "credit menu", "menu", false],
  // 色の一覧。中に居た人だけを戻す
  ["classList", "classList", "classList", "classList", true],
  ["classList", null, "classList", null, true],
  ["classList", "search", "classList", null, true],
  ["credit classList", "classList", "credit classList", "credit", true],
  ["menu classList", "classList", "menu classList", "menu", true],
  ["credit menu classList", "classList", "credit menu classList", "menu", true],
  // 上げた説明。色の一覧と検索に譲る
  ["panel", null, "panel", "panel", false],
  ["panel", "panel", "panel", "panel", false],
  ["panel", "search", "", null, false],
  ["panel candidates", null, "", null, false],
  ["classList panel", "classList", "classList", "classList", true],
  ["classList panel", "panel", "classList", null, true],
  ["credit panel", null, "credit panel", "panel", false],
  ["menu panel", "menu", "menu panel", "panel", false],
  ["menu panel", "search", "menu", "menu", false],
  ["credit menu panel", null, "credit menu panel", "panel", false],
  ["menu panel candidates", null, "menu", "menu", false],
  // 候補は、Esc では閉じない
  ["candidates", null, "", null, false],
  ["candidates", "search", "", null, false],
];

test("開いている物と焦点の組ごとに、閉じる物と、焦点の戻り先が決まる", () => {
  for (const [open, focused, close, focus, preventsDefault] of TABLE) {
    const layers = open ? open.split(" ") : [], expected = { close: close ? close.split(" ") : [], focus, preventsDefault }, where = `${open || "何も無い"}（焦点 ${focused}）`;
    assert.deepEqual(findEscape({ open: layers, focused }), expected, where);
    assert.deepEqual(findEscape({ open: layers.toReversed(), focused }), expected, `${where}: 渡す順では替わらない`);
  }
});

test("知らない名は、黙って見落とさない", () => {
  assert.throws(() => findEscape({ open: ["menu", "sheet"], focused: null }), /知らない物: sheet/);
});
