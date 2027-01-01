// 保存した場所の一覧に、何を出すか。消した・戻したあとの断りの替わり方と、控えから並べる物を、値で返す。
//   控えの読み書き、行の作り方、画面の字は持たない。
//
// 環境: ブラウザと Node。import で読む

import { putBack } from "../../domain/saved/saved-places.js";
import { afterRemove, afterRestore, toOutcome } from "./saved-notice.js";

/**
 * @typedef {import("./saved-notice.js").Removed} Removed
 * @typedef {{ removed: Removed | null, failedAt: string | null }} ListNotice
 *   removed は、消した直後の 1 件。戻せるのは最後に消した物だけ。failedAt は、消せなかった行の名。別の行に、同時に出ることがある
 * @typedef {{ ok: boolean, list: object[] | null }} ChangeResult  控えを変えた返り
 */

/** @type {ListNotice} */
const NO_NOTICE = Object.freeze({ removed: null, failedAt: null });

/** 消し終えた。消せなくても、前に消した 1 件は戻せるまま。
 *  @param {ListNotice} notice  いまの断り（待つ前の物ではない）
 *  @param {{ result: ChangeResult, place: object, undo: object | null, rowName: string }} removal  undo が null なのは、ほかのタブで先に外されていたとき
 *  @returns {{ notice: ListNotice, isRemoved: boolean }} */
const finishRemoving = (notice, { result, place, undo, rowName }) => {
  const after = afterRemove({ outcome: toOutcome(result), point: place, undo }), isRemoved = after.kind === "removed";
  return { notice: { removed: isRemoved ? after : notice.removed, failedAt: after.reason === "cannotRemove" ? rowName : null }, isRemoved };
};

/** 戻し終えた。控えが壊れていたら、行では言わず、ページ全体の断りに任せる。
 *  @param {ListNotice} notice  いまの断り（待つ前の物ではない）
 *  @param {{ result: ChangeResult, started: Removed }} restoring  started は、押したときの 1 件
 *  @returns {ListNotice} */
const finishRestoring = (notice, { result, started }) => {
  const outcome = toOutcome(result);
  if (outcome === "written") return NO_NOTICE;
  return { removed: outcome === "unwritable" ? afterRestore({ outcome, started, current: notice.removed }) : notice.removed, failedAt: null };
};

/**
 * 控えと断りから、並べる物を決める。消した 1 件は、戻る所に入れて並べる。
 *   ほかのタブで、同じ場所がもう保存されていれば、戻す物は無いので、消した断りをやめる。
 * @param {{ ok: boolean, canWrite: boolean, list: object[] }} loaded  読んだ控え
 * @param {ListNotice} notice
 * @param {boolean} canUse  端末の置き場に触れるか
 * @returns {{ notice: ListNotice, shown: object[], count: number, isEmpty: boolean, emptyReason: "absent" | "unreadable" | "unusable", canTake: boolean }}
 *   count は、いま保存してある数（消した 1 件は入れない）。0 なら、渡す物も無い
 *   emptyReason は、並ぶ物が無いときに言うこと。控えが壊れている（unreadable）のは、端末の設定（unusable）のせいではない
 *   canTake は、受け取り口へ誘ってよいか。書けないときは、受け取っても残らない
 */
const arrangeList = (loaded, notice, canUse) => {
  const { list, canWrite } = loaded, undo = notice.removed?.undo;
  const shown = canWrite && undo ? putBack(list, undo.rec, undo.next) : list;
  return {
    notice: canWrite && shown === list ? { ...notice, removed: null } : notice,
    shown, count: list.length, isEmpty: shown.length === 0,
    emptyReason: loaded.ok ? "absent" : canUse ? "unreadable" : "unusable",
    canTake: canWrite,
  };
};

export { NO_NOTICE, finishRemoving, finishRestoring, arrangeList };
globalThis.KonjakuSavedList = { NO_NOTICE, finishRemoving, finishRestoring, arrangeList };   // 検査が、import を外して読むための橋
