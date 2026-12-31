// 答えの見出しと、それに付ける名（public/text/headline.js・answer.js・words.js）がそろっている。
//   結び は、画面が見出しの終わりから切り離して折らずに置く。見出しの終わりと違うと、出る字が壊れる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHeadlineAnswers, loadScript } from "./lib.mjs";

const { KonjakuWords } = loadScript("text/words.js"), { KonjakuAnswer: A } = loadScript("text/answer.js", { KonjakuWords }), loaded = loadScript(["domain/answer.js", "domain/land/land-cover.js", "text/headline.js"]), H = loaded.KonjakuHeadline, toHeadlineAnswers = createHeadlineAnswers(loaded);
const headlineOf = (given, options) => H.composeHeadline(toHeadlineAnswers(given), options);
const arrived = [{ kind: "area", value: "田" }, { kind: "structure", value: "堤防" },
  ...[...Object.keys(A.MEIJI_NONE), "知らない"].map((reason) => ({ kind: "none", reason }))];
const meiji = [null, ...arrived];   // null は、まだ届いていない

test("答えの 結び は、いつも見出しの終わりと同じ字で、「でした」で終わる見出しには必ず付く", () => {
  const answer = [
    ...arrived.flatMap((meiji) => ["知らない区分", "旧水部", "低地"].flatMap((landform) => [true, false].map((shouldIncludeClassName) => headlineOf({ landform, meiji }, { shouldIncludeClassName })))),
    ...meiji.map((m) => A.meijiLines(m)),
    ...["absent", "unread"].flatMap((gap) => [A.landformGap(gap), ...arrived.map((meiji) => headlineOf({ cannotIssue: gap, meiji }))]),
    ...[0, 3].flatMap((remaining) => [null, 0, 2].map((failedCount) => KonjakuWords.photo({ remaining, failedCount }))).map((x) => ({ head: x.heading, ending: x.ending })),
  ];
  assert.ok(answer.filter((x) => x.ending).length > 10, "結び の付いた答えが無い（この検査は何も見ていない）");
  for (const { head, ending = "" } of answer) {
    assert.ok(head.endsWith(ending), `「${head}」の終わりが「${ending}」ではない`);
    assert.equal(!!ending, head.endsWith("でした"), head);
  }
});

test("明治期の答えの 読めない は、凡例の断りと同じ字を見出しに出しているときだけ付く", () => {
  for (const m of meiji) {
    const r = A.meijiLines(m);
    assert.equal(!!r.failed, r.head === A.meijiGapNote(false), r.head);
  }
});

// 地形 3 × 明治期 3。明治期を言えないときは、読めなかった資料の名だけを言う
const NO_LANDFORM = "この場所の地形は、まだ分類できていません", LANDFORM_UNREAD = "地形分類を、うまく読み込めませんでした",
  MEIJI_UNREAD = "明治期の地図を、うまく読み込めませんでした", BOTH_UNREAD = "昔の土地の資料を、うまく読み込めませんでした", RICE = "ここは 田 でした";
const rice = { kind: "area", value: "田" }, unread = { kind: "none", reason: "unreachable" };
// 明治期を言えないが、読めなかったのではないもの
const known = arrived.filter((m) => m.kind !== "area" && m.reason !== "unreachable");
const headAndNote = (landform, meiji) => {
  const r = headlineOf(landform === "read" ? { landform: "低地", meiji } : { cannotIssue: landform, meiji });
  return [r.head, r.note];
};
test("地形（読めた・無い・読めない）と明治期（読めた・無い・読めない）の 9 とおりで、見出しと断りが合う", () => {
  const groundHead = `ここは、${KonjakuWords.groundGloss("低地")}`;
  assert.deepEqual(headAndNote("read", rice), [RICE, ""]);
  assert.deepEqual(headAndNote("read", unread), [groundHead, MEIJI_UNREAD]);
  assert.deepEqual(headAndNote("absent", rice), [RICE, NO_LANDFORM]);
  assert.deepEqual(headAndNote("absent", unread), [NO_LANDFORM, MEIJI_UNREAD]);
  assert.deepEqual(headAndNote("unread", rice), [RICE, LANDFORM_UNREAD]);
  assert.deepEqual(headAndNote("unread", unread), [BOTH_UNREAD, ""]);
  assert.ok(known.length >= 4, "明治期の「無い」が足りない（この検査は何も見ていない）");
  for (const meiji of known) {
    const [head, note] = headAndNote("read", meiji);
    assert.equal(head, groundHead); assert.ok(!note.includes("読み込めません"), note);
    assert.deepEqual(headAndNote("absent", meiji), [NO_LANDFORM, ""]);
    assert.deepEqual(headAndNote("unread", meiji), [LANDFORM_UNREAD, ""]);
  }
});

test("いまの地形を言えないときの 読めない は、色の説明の断りと同じ字を見出しに出しているときだけ付く", () => {
  for (const gap of ["absent", "unread"]) for (const r of [A.landformGap(gap), ...arrived.map((meiji) => headlineOf({ cannotIssue: gap, meiji }))])
    assert.equal(!!r.failed, r.head === A.landformUnread(false), r.head);
});

test("地形か明治期のどちらかがまだ届いていなければ、見出しを作らない", () => {
  for (const waiting of [{ meiji: rice }, { landform: "低地" }, { cannotIssue: "absent" }, { cannotIssue: "unread", meiji: null }, {}]) assert.equal(headlineOf(waiting), null, JSON.stringify(waiting));
});
