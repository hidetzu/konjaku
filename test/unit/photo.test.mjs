// 空中写真が届いたかどうかと、帯の下の 1 行（public/photo.js）。字は words.js と answer.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const { KonjakuWords } = 読み込む("words.js"), { KonjakuAnswer } = 読み込む("answer.js");
const { 猶予, だめ, 全部出た, 届き, 言う字 } = 読み込む("photo.js", { KonjakuWords, KonjakuAnswer }).KonjakuPhoto;
const 絵 = { 出た: { complete: true, naturalWidth: 256 }, だめ: { complete: true, naturalWidth: 0 }, まだ: { complete: false, naturalWidth: 0 } };
const 年代 = { label: "1974–78", sub: "カラー" }, 消した = "地形の色は消しています";
const 画面 = (名たち, 経過, 狭い) => 言う字(届き(名たち.map((n) => 絵[n]), 経過), 年代, 狭い);

test("届き方と、幅 2 通りの字", () => {
  const 出している = `空中写真 1974–78（カラー）。${消した}`;
  for (const [何, 名たち, 経過, 広い幅, 狭い幅] of [
    ["全部届いた", ["出た", "出た"], 0, 出している, ""],
    ["一部だけ届いた", ["だめ", "出た", "だめ"], 9999, 出している, ""],
    ["1 枚も届かない", ["だめ", "だめ"], 0, `この年代の写真を読み込めませんでした。${消した}`, "この年代の写真を読み込めませんでした"],
    ["まだ分からない", ["だめ", "まだ"], 猶予 - 1, 消した, ""],
    ["遅い", ["だめ", "まだ"], 猶予, `この年代の写真は、まだ出ていません。${消した}`, "この年代の写真は、まだ出ていません"],
  ]) {
    assert.equal(画面(名たち, 経過, false), 広い幅, 何);
    assert.equal(画面(名たち, 経過, true), 狭い幅, 何);
  }
});

test("絵の組をどう替えても、1 枚も届いていないのに、写真が出ていると言わない", () => {
  const 名 = Object.keys(絵);
  for (let 枚数 = 0; 枚数 <= 6; 枚数++) for (let n = 0; n < 3 ** 枚数; n++) for (const 経過 of [0, 猶予 - 1, 猶予, 60000]) {
    const 組 = Array.from({ length: 枚数 }, (_, i) => 名[Math.floor(n / 3 ** i) % 3]), 並び = 組.map((k) => 絵[k]);
    const 訳 = `${組.join("・")} ${経過}ms`, 広 = 画面(組, 経過, false), 狭 = 画面(組, 経過, true);
    assert.equal(広.includes("空中写真 1974–78"), 組.includes("出た"), 訳);
    // 「読み込めませんでした」と言うのは、全部の失敗を見たときだけ
    for (const 字 of [広, 狭]) assert.equal(字.includes("読み込めませんでした"), 枚数 > 0 && 組.every((k) => k === "だめ"), 訳);
    assert.ok(広.endsWith(消した) && !狭.includes("地形の色"), 訳);
    assert.equal(全部出た(並び), 枚数 > 0 && 組.every((k) => k === "出た"), 訳);
  }
});

test("隠して取り直すのは、届かなかった絵だけ", () => {
  assert.deepEqual(Object.values(絵).map((e) => だめ(e)), [false, true, false]);
});

test("補足の無い年代では、かっこを付けない", () => {
  assert.equal(言う字("ok", { label: "2007–" }, false), `空中写真 2007–。${消した}`);
});
