// 「別の端末に共有」の板。どの段を出しているか、見出しの下で何を言うか、出した合言葉をまだ使えるか。
//   頼むこと、履歴、焦点、時計、字は、画面が持つ。時刻と、いまの中身（同じかどうかだけを見る字）は渡してもらう。
//   出した合言葉は、この値だけが覚える。端末には残さないので、読み込み直すと忘れる。
//
// 環境: ブラウザと Node。import で読む

import { classify, remainingSeconds, remember } from "../../domain/saved/share-code.js";

/**
 * @typedef {"expired" | "changed" | "reissued" | "tooManyForLink" | "tooManyForBoth" | "codeFailedNoLink" | "cannotIssue"} SheetNote
 * @typedef {{ step: "closed" | "ways" | "code", note: SheetNote | null, issued: object | null }} ShareSheet  ways は渡し方を選ぶ段、code は合言葉を出す段
 */

/** @returns {ShareSheet} */
const createShareSheet = () => ({ step: "closed", note: null, issued: null });

// 下の関数は、替わらないときは同じ物を返す。画面は、同じ物なら描き直さない

/** 渡し方の段を、断りの無い形で出す。板を開くときも、合言葉の段から戻るときも。渡す物が無ければ、開かない。 @returns {ShareSheet} */
const showWays = (sheet, placeCount) => (placeCount ? { ...sheet, step: "ways", note: null } : sheet);

/** 板を閉じる。出した合言葉は覚えておく。 @returns {ShareSheet} */
const closeSheet = (sheet) => (sheet.step === "closed" ? sheet : { ...sheet, step: "closed" });

/** 履歴を行き来した。板の印が付いた所なら板を出し、付いていなければ閉じる。 @returns {ShareSheet} */
const followHistory = (sheet, { hasMark, placeCount }) => {
  if (!hasMark) return closeSheet(sheet);
  return sheet.step === "closed" ? showWays(sheet, placeCount) : sheet;
};

/** 「合言葉で共有」を押した。まだ使える合言葉が在れば、送らずに同じ物を出す。
 *  @returns {{ sheet: ShareSheet, shouldIssue: boolean }} */
const pressIssue = (sheet, { content, now, placeCount }) => {
  if (!placeCount) return { sheet, shouldIssue: false };
  const isUsable = classify(sheet.issued, content, now) === "usable";
  return { sheet: { ...sheet, step: isUsable ? "code" : sheet.step, note: null }, shouldIssue: !isUsable };
};

/** 合言葉の返事が来た。待つあいだに閉じた人の前へ、板を出し直さない。次に押したとき、出した合言葉が出る。
 *  @param {ShareSheet} sheet
 *  @param {import("./share-places.js").CodeResult} result
 *  @param {{ content: string, pressed: number }} asked  押したときの中身と時刻
 *  @returns {ShareSheet} */
const receiveIssued = (sheet, result, { content, pressed }) => {
  const isWaiting = sheet.step === "ways";
  if (result.state !== "ok") return isWaiting ? { ...sheet, note: result.state } : sheet;
  const issued = remember({ word: result.code, ttlSeconds: result.lifetimeSeconds, pressed, content });
  if (!isWaiting) return { ...sheet, issued };
  // 前の合言葉が、保存が変わって使えなくなっていたときだけ、新しくしたわけを言う
  return { step: "code", note: classify(sheet.issued, content, pressed) === "changed" ? "reissued" : null, issued };
};

/** 時がたった、保存が変わった。使えなくなった合言葉は出したままにせず、渡し方の段へ戻して、わけを言う。
 *    勝手に出し直さない（出し直すと、押さずに送る）。
 *  @returns {{ sheet: ShareSheet, code: { word: string, seconds: number } | null }}  code は、いま出してよい合言葉と残り */
const checkCode = (sheet, { content, now }) => {
  if (sheet.step !== "code") return { sheet, code: null };
  const { issued } = sheet, status = classify(issued, content, now);
  if (status === "usable") return { sheet, code: { word: issued.word, seconds: remainingSeconds(issued, now) } };
  return { sheet: { ...sheet, step: "ways", note: status === "changed" ? "changed" : "expired" }, code: null };
};

const TOO_MANY = ["tooManyForLink", "tooManyForBoth", "codeFailedNoLink"];

/** リンクを作り始める。前に言った「多い」は、作るあいだ消す。同じことをもう一度言うときも、読み上げに届くように。 @returns {ShareSheet} */
const startLink = (sheet) => (TOO_MANY.includes(sheet.note) ? { ...sheet, note: null } : sheet);

/** リンクの返事が来た。 @param {import("./share-places.js").LinkResult} result @returns {ShareSheet} */
const receiveLink = (sheet, result) => (result.state === "ok" ? sheet : { ...sheet, note: result.state });

export { createShareSheet, showWays, closeSheet, followHistory, pressIssue, receiveIssued, checkCode, startLink, receiveLink };
globalThis.KonjakuShareSheet = { createShareSheet, showWays, closeSheet, followHistory, pressIssue, receiveIssued, checkCode, startLink, receiveLink };   // 検査が、import を外して読むための橋
