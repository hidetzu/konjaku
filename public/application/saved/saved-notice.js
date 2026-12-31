// 保存した・外したあとの 1 行と、「元に戻す」。いま何を言うかを、値で返す。
//   控えの読み書きも、画面の字も持たない。書いているあいだかどうかも、画面が持つ。
//   値は作り直す。待ったあとは、待つ前の値ではなく、いまの値を渡す。
//
// 環境: ブラウザと Node。import で読む

import { isSamePoint } from "../../domain/point/point.js";

/**
 * @typedef {import("../../domain/point/point.js").Point} Point
 * @typedef {{ readonly rec: object, readonly next: object | null }} Undo  外した 1 件と、そのすぐ後ろに在った物
 * @typedef {"written" | "unwritable" | "unreadable"} Outcome  unreadable は、在る控えが壊れていて、書かなかった
 *
 * @typedef {{ kind: "removed", point: Point, undo: Undo, note: "removed" | "cannotSave" | "failed" }} Removed  note は、戻せなかったら替わる
 * @typedef { { kind: "quiet" } | { kind: "saved", point: Point } | Removed
 *   | { kind: "refused", point: Point, reason: "cannotSave" | "cannotRemove" | "failed" } } SavedNotice
 */

const QUIET = Object.freeze({ kind: "quiet" });

/** 控えを変えた返りを、3 つに分ける。 @returns {Outcome} */
const toOutcome = ({ ok, list }) => (!list ? "unreadable" : ok ? "written" : "unwritable");

const refuse = (point, outcome, unwritable) => ({ kind: "refused", point, reason: outcome === "unreadable" ? "failed" : unwritable });

/** 保存したあと。 @returns {SavedNotice} */
const afterSave = ({ outcome, point }) => (outcome === "written" ? { kind: "saved", point } : refuse(point, outcome, "cannotSave"));

/** 外したあと。undo が無ければ、ほかのタブで先に外されていた。 @returns {SavedNotice} */
const afterRemove = ({ outcome, point, undo }) => {
  if (outcome !== "written") return refuse(point, outcome, "cannotRemove");
  return undo ? { kind: "removed", point, undo, note: "removed" } : QUIET;
};

const isSameRemoval = (started, current) => current?.kind === "removed" && isSamePoint(current.undo.rec, started.undo.rec);

/** 書く番が来たときに戻す物。待つあいだに名前が届いていれば、それも戻す。1 行が先に消えていても、押した物は戻す。
 *  @param {Removed} started  押したときの値
 *  @param {SavedNotice | null} current  いまの値
 *  @returns {Undo} */
const undoToRestore = (started, current) => (isSameRemoval(started, current) ? current : started).undo;

/** 戻したあと。戻せなければ、控えは持ったままで、もう一度押せる。current は、書き終えたあとの値。 */
const afterRestore = ({ outcome, started, current }) => {
  if (outcome === "written") return QUIET;
  return isSameRemoval(started, current) ? { ...current, note: outcome === "unreadable" ? "failed" : "cannotSave" } : current;
};

/** いまの控えと食い違った 1 行を消す。ほかのタブで外された、保存された、読めるようになった。
 *  @param {SavedNotice} notice
 *  @param {{ isSaved: boolean, isUndoSaved: boolean, canRead: boolean }} now  isUndoSaved は、外した場所が、また控えに在るか */
const dropIfStale = (notice, { isSaved, isUndoSaved, canRead }) => {
  const said = notice.kind === "removed" ? notice.note : notice.kind === "refused" ? notice.reason : notice.kind;
  const isGone = notice.kind === "removed" ? !isUndoSaved : !isSaved;
  const isTrue = { quiet: true, saved: isSaved, removed: isGone, cannotSave: isGone, cannotRemove: isSaved, failed: !canRead };
  return isTrue[said] ? notice : QUIET;
};

/** あとから届いた名前や区分を、その場所の 1 件に書き足す。もう在る物は替えない。足す物が無ければ、渡した物をそのまま返す。 */
const fillRecord = (rec, point, more) => {
  const missing = isSamePoint(rec, point) ? Object.entries(more).filter(([key]) => !rec[key]) : [];
  return missing.length ? { ...rec, ...Object.fromEntries(missing) } : rec;
};

/** 外しているあいだに届いた物を、戻すほうに書き足す。足さないと、戻したときに名前が無い。 */
const fillUndo = (notice, point, more) => {
  if (notice?.kind !== "removed") return notice;
  const rec = fillRecord(notice.undo.rec, point, more);
  return rec === notice.undo.rec ? notice : { ...notice, undo: { ...notice.undo, rec } };
};

export { QUIET, toOutcome, afterSave, afterRemove, undoToRestore, afterRestore, dropIfStale, fillRecord, fillUndo };
globalThis.KonjakuSavedNotice = { QUIET, toOutcome, afterSave, afterRemove, undoToRestore, afterRestore, dropIfStale, fillRecord, fillUndo };   // 検査が、import を外して読むための橋
