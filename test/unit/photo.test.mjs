// 空中写真が届いたかどうかと、帯の下の 1 行（public/photo.js）。字は words.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuWords } = loadScript("words.js");
const { 猶予, だめ, 全部出た, 届き } = loadScript("photo.js").KonjakuPhoto;
const 絵 = { 出た: { complete: true, naturalWidth: 256 }, だめ: { complete: true, naturalWidth: 0 }, まだ: { complete: false, naturalWidth: 0 } };
const 画面 = (名たち, 経過) => KonjakuWords.photoSay(届き(名たち.map((n) => 絵[n]), 経過));

test("届き方と字", () => {
  for (const [何, 名たち, 経過, 字] of [
    ["全部届いた", ["出た", "出た"], 0, ""],
    ["一部だけ届いた", ["だめ", "出た", "だめ"], 9999, ""],
    ["1 枚も届かない", ["だめ", "だめ"], 0, "この年代の写真を読み込めませんでした"],
    ["まだ分からない", ["だめ", "まだ"], 猶予 - 1, ""],
    ["遅い", ["だめ", "まだ"], 猶予, "この年代の写真は、まだ出ていません"],
  ]) assert.equal(画面(名たち, 経過), 字, 何);
});

test("絵の組をどう替えても、猶予を過ぎて 1 枚も届いていなければ、必ず言う", () => {
  const 名 = Object.keys(絵);
  for (let 枚数 = 0; 枚数 <= 6; 枚数++) for (let n = 0; n < 3 ** 枚数; n++) for (const 経過 of [0, 猶予 - 1, 猶予, 60000]) {
    const 組 = Array.from({ length: 枚数 }, (_, i) => 名[Math.floor(n / 3 ** i) % 3]), 並び = 組.map((k) => 絵[k]);
    const 訳 = `${組.join("・")} ${経過}ms`, 字 = 画面(組, 経過);
    if (組.includes("出た")) assert.equal(字, "", 訳);
    else if (経過 >= 猶予) assert.notEqual(字, "", 訳);
    // 「読み込めませんでした」と言うのは、全部の失敗を見たときだけ
    assert.equal(字.includes("読み込めませんでした"), 枚数 > 0 && 組.every((k) => k === "だめ"), 訳);
    assert.equal(全部出た(並び), 枚数 > 0 && 組.every((k) => k === "出た"), 訳);
  }
});

test("隠して取り直すのは、届かなかった絵だけ", () => {
  assert.deepEqual(Object.values(絵).map((e) => だめ(e)), [false, true, false]);
});

test("補足の無い年代では、かっこを付けない", () => {
  const { photoNow } = loadScript("answer.js").KonjakuAnswer;
  assert.equal(photoNow({ label: "2007–" }), "空中写真 2007–");
  assert.equal(photoNow({ label: "1974–78", sub: "カラー" }), "空中写真 1974–78（カラー）");
});
