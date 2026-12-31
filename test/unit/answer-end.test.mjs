// 答えの見出しと、それに付ける名（public/answer.js・words.js）がそろっている。
//   結び は、画面が見出しの終わりから切り離して折らずに置く。見出しの終わりと違うと、出る字が壊れる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuWords } = loadScript("words.js"), { KonjakuAnswer: A } = loadScript("answer.js", { KonjakuWords });
const 明治期 = [null, { kind: "area", value: "田" }, { kind: "structure", value: "堤防" },
  ...[...Object.keys(A.MEIJI_NONE), "知らない"].map((reason) => ({ kind: "none", reason }))];

test("答えの 結び は、いつも見出しの終わりと同じ字で、「でした」で終わる見出しには必ず付く", () => {
  const 答え = [
    ...明治期.flatMap((meiji) => [null, "旧水部", "低地"].flatMap((terrain) => [true, false].map((区分名を添える) => A.lines({ terrain, meiji }, { 区分名を添える })))),
    ...明治期.map(A.meijiLines),
    ...[0, 3].flatMap((残る) => [null, 0, 2].map((読めず) => KonjakuWords.写真({ 残る, 読めず }))).map((x) => ({ head: x.見出し, 結び: x.結び })),
  ];
  assert.ok(答え.filter((x) => x.結び).length > 10, "結び の付いた答えが無い（この検査は何も見ていない）");
  for (const { head, 結び = "" } of 答え) {
    assert.ok(head.endsWith(結び), `「${head}」の終わりが「${結び}」ではない`);
    assert.equal(!!結び, head.endsWith("でした"), head);
  }
});

test("明治期の答えの 読めない は、凡例の断りと同じ字を見出しに出しているときだけ付く", () => {
  for (const m of 明治期) {
    const r = A.meijiLines(m);
    assert.equal(!!r.読めない, r.head === A.明治期の欠け(false), r.head);
  }
});

test("地形の区分が無い所の見出しは、明治期の区分。言い切れないときは、地形が無いと言う", () => {
  const none = A.MAP.地形が無い, unread = A.MAP.読めない;
  const found = A.linesWithoutTerrain(none, { kind: "area", value: "田" });
  assert.deepEqual([found.head, found.sub, found.断り, found.label], ["ここは 田 でした", "", none, A.SOURCE.meiji]);
  assert.deepEqual([A.linesWithoutTerrain(unread, { kind: "area", value: "田" })].map((x) => [x.head, x.断り]), [["ここは 田 でした", "地形分類を、うまく読み込めませんでした"]]);
  for (const meiji of 明治期.filter((m) => m?.kind !== "area")) {
    assert.equal(A.linesWithoutTerrain(none, meiji).head, none);
    assert.equal(A.linesWithoutTerrain(unread, meiji).head, unread);
  }
});
