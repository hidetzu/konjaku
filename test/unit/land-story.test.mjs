// 区分の成り立ちと、起こりうることの文（public/text/answer.js の landStory）。
//   文の無い区分で黙ると、「起こりうることは無い」と読める。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const { KonjakuWords } = loadScript("text/words.js"), { KonjakuAnswer } = loadScript("text/answer.js", { KonjakuWords });
const NO_RISK = "この区分には、起こりうることが書かれていません", NO_STORY = "この区分には、成り立ちの説明が書かれていません";
// 画面に出る順の文と、そのうち国土地理院の名を付けた文
const read = (land) => {
  const rows = [...KonjakuAnswer.landStory(land)];
  return { texts: rows.map((row) => row["sentence"]), quoted: rows.filter((row) => row["provider"] === "国土地理院").map((row) => row["sentence"]) };
};

test("区分の説明: 起こりうることの文が無い区分では、「書かれていません」と言う", () => {
  for (const risk of [undefined, null, ""]) {
    assert.deepEqual(read({ why: "成り立ちの文", risk }), { texts: ["成り立ちの文", NO_RISK], quoted: ["成り立ちの文"] });
    assert.deepEqual(read({ why: "", risk }), { texts: [NO_STORY], quoted: [] });
  }
});

test("区分の説明: 起こりうることの文が在るときは、そのまま出し、「書かれていません」と言わない", () => {
  assert.deepEqual(read({ why: "成り立ちの文", risk: "危なさの文" }).texts, ["成り立ちの文", "危なさの文"]);
  assert.deepEqual(read({ why: "", risk: "危なさの文" }).texts, ["危なさの文"]);
});

test("区分の説明: 人の手が入った土地の説明が在っても、もとの区分に文が無いことを言う", () => {
  const land = { why: "成り立ちの文", artificial: "盛土地・埋立地", artificialWhy: "人工の文", artificialRisk: "人工の危なさ" };
  assert.deepEqual(read(land), { texts: ["成り立ちの文", "人工の文", "人工の危なさ", NO_RISK], quoted: ["成り立ちの文", "人工の文", "人工の危なさ"] });
});

test("区分の説明: 人の手が入った土地を読めなかったときは、そう言う。読めて無かったときは言わない", () => {
  const unread = KonjakuWords.ARTIFICIAL_UNREAD;
  assert.ok(unread);
  assert.deepEqual(read({ why: "成り立ちの文", risk: "危なさの文", artificialUnread: true }).texts, ["成り立ちの文", "危なさの文", unread]);
  assert.deepEqual(read({ why: "成り立ちの文", artificialUnread: true }).texts, ["成り立ちの文", unread, NO_RISK]);
  assert.ok(!read({ why: "成り立ちの文", risk: "危なさの文" }).texts.includes(unread));
});

test("区分の説明: 配っている区分の表のどれでも、起こりうることの文が在るか、無いと言うか、どちらかになる", () => {
  const { classes } = JSON.parse(readFileSync(new URL("../../public/data/landform.json", import.meta.url), "utf8")), rows = Object.entries(classes);
  let missing = 0;
  for (const [name, { why, risk }] of rows) {
    const { texts } = read({ why, risk });
    assert.equal(texts.includes(NO_RISK) || texts.includes(NO_STORY), !risk, name);
    if (!risk) missing++;
  }
  assert.ok(rows.length > 10 && missing > 0 && missing < rows.length, `文の在る区分と無い区分の、両方を見ていない（${missing}/${rows.length}）`);
});
