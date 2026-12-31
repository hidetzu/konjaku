// escape-html.js が届かなかったときの代わり（answer.js の withoutMarkup）。escape-html.js が替える字を、すべて取り除く。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { withoutMarkup } = loadScript("text/answer.js").KonjakuAnswer;
const { esc } = loadScript("text/escape-html.js").KonjakuEsc;

test("escape-html.js が替える字を、どれも残さない。ほかの字は変えない", () => {
  const all = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i)), replaced = all.filter((c) => esc(c) !== c);
  assert.ok(replaced.length >= 5, "escape-html.js が替える字を読めていない");
  for (const c of all) assert.equal(withoutMarkup(c), replaced.includes(c) ? "" : c, JSON.stringify(c));
  assert.equal(withoutMarkup("盛土･埋立地（1 丁目）"), "盛土･埋立地（1 丁目）");
});

test("字でない物は、escape-html.js と同じに扱う", () => {
  for (const v of [null, undefined, 0, 1985]) assert.equal(withoutMarkup(v), esc(v));
});
