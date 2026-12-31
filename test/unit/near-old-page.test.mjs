// 前の画面を開いたままの人に、新しい「近く」の部品だけが届いたとき（public/near-mode.js）。
//   前の画面は domain/bounds.js を読まない。口が無ければ、near-late.js が「読み込めませんでした」と言う。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

test("範囲の部品が無い画面では、「近く」の口を出さない。在れば出す", () => {
  assert.equal(loadScript("near-mode.js").KonjakuNearbyView, undefined);
  assert.equal(typeof loadScript("near-mode.js", { KonjakuBounds: {} }).KonjakuNearbyView.作る, "function");
});
