// 空中写真が届いたかどうかと、帯の下の 1 行（public/map/photo.js）。字は words.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuWords } = loadScript("text/words.js");
const { grace, failed, isAllShown, arrival } = loadScript("map/photo.js").KonjakuPhoto;
const image = { "出た": { complete: true, naturalWidth: 256 }, "だめ": { complete: true, naturalWidth: 0 }, "まだ": { complete: false, naturalWidth: 0 } };
const screen = (nameList, elapsed) => KonjakuWords.photoSay(arrival(nameList.map((n) => image[n]), elapsed));

test("届き方と字", () => {
  for (const [caseName, nameList, elapsed, text] of [
    ["全部届いた", ["出た", "出た"], 0, ""],
    ["一部だけ届いた", ["だめ", "出た", "だめ"], 9999, ""],
    ["1 枚も届かない", ["だめ", "だめ"], 0, "この年代の写真を読み込めませんでした"],
    ["まだ分からない", ["だめ", "まだ"], grace - 1, ""],
    ["遅い", ["だめ", "まだ"], grace, "この年代の写真は、まだ出ていません"],
  ]) assert.equal(screen(nameList, elapsed), text, caseName);
});

test("絵の組をどう替えても、猶予を過ぎて 1 枚も届いていなければ、必ず言う", () => {
  const name = Object.keys(image);
  for (let totalTiles = 0; totalTiles <= 6; totalTiles++) for (let n = 0; n < 3 ** totalTiles; n++) for (const elapsed of [0, grace - 1, grace, 60000]) {
    const pairs = Array.from({ length: totalTiles }, (_, i) => name[Math.floor(n / 3 ** i) % 3]), items = pairs.map((k) => image[k]);
    const reasonText = `${pairs.join("・")} ${elapsed}ms`, text = screen(pairs, elapsed);
    if (pairs.includes("出た")) assert.equal(text, "", reasonText);
    else if (elapsed >= grace) assert.notEqual(text, "", reasonText);
    // 「読み込めませんでした」と言うのは、全部の失敗を見たときだけ
    assert.equal(text.includes("読み込めませんでした"), totalTiles > 0 && pairs.every((k) => k === "だめ"), reasonText);
    assert.equal(isAllShown(items), totalTiles > 0 && pairs.every((k) => k === "出た"), reasonText);
  }
});

test("隠して取り直すのは、届かなかった絵だけ", () => {
  assert.deepEqual(Object.values(image).map((e) => failed(e)), [false, true, false]);
});

test("補足の無い年代では、かっこを付けない", () => {
  const { photoNow } = loadScript("text/answer.js").KonjakuAnswer;
  assert.equal(photoNow({ label: "2007–" }), "空中写真 2007–");
  assert.equal(photoNow({ label: "1974–78", sub: "カラー" }), "空中写真 1974–78（カラー）");
});
