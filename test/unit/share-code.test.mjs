import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const { 控える, 見分ける, 残りの字 } = 読み込む("share-code.js").KonjakuShareCode;
const 控え = 控える({ word: "ABCD2345", ttl秒: 300, 押した: 1000, 中身: "あ" });

test("合言葉: 使える間で、中身が同じときだけ、もう一度出せる", () => {
  assert.equal(見分ける(null, "あ", 1000), "無い");
  assert.equal(見分ける(控え, "あ", 1000), "使える");
  assert.equal(見分ける(控え, "あ", 300999), "使える");
  assert.equal(見分ける(控え, "あ", 301000), "切れた");
  assert.equal(見分ける(控え, "い", 2000), "変わった");
  assert.equal(見分ける(控え, "い", 301000), "切れた");
});

test("合言葉: 残りの時間は、使えるあいだ 0 秒と言わず、1 分を切ったら秒だけ", () => {
  assert.equal(残りの字(控え, 1000), "あと 5 分 0 秒使えます");
  assert.equal(残りの字(控え, 31000), "あと 4 分 30 秒使えます");
  assert.equal(残りの字(控え, 241000), "あと 1 分 0 秒使えます");
  assert.equal(残りの字(控え, 242000), "あと 59 秒使えます");
  assert.equal(残りの字(控え, 300999), "あと 1 秒使えます");
});
