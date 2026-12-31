// 答えの形。取得先を読む所（infra/）と、答えを組み立てる所（application/）が、これで返す。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuAnswerType

import * as KonjakuErrorCode from "./error-code.js";

const { ERROR_CODE, toAnswerState } = KonjakuErrorCode;

/**
 * @template T
 * @typedef {object} Answer
 * @property {"ok" | "empty" | "absent" | "unreachable" | "partial"} state
 *   ok: 在る。value が必ず在る ／ empty: 読めた。当てはまる物が無い ／ absent: 取得先に無い
 *   unreachable: 届かなかったか、届いたが読み取れなかった ／ partial: 一部だけ読めた
 * @property {T | null} value
 * @property {string | null} reason  文を選ぶためのわけ
 * @property {import("./error-code.js").ErrorCode | null} [errorCode]  値が無いか欠けているわけが、外の返事に在るとき。読めなかったかは、これでなく state で見る
 * @property {string | null} source
 * @property {string | null} asOf
 * @property {"measured" | "estimated"} basis
 * @property {object | null} evidence  読んだ所の記録。画面の判断に使わず、計測に入れない
 */

// state は、渡した物から決まる。呼ぶ側が両方を書いて、食い違うことが無いように
const stateOf = ({ value, reason, errorCode }) => {
  if (reason !== null && (value !== null || errorCode !== null)) throw new TypeError("reason must stand alone");
  if (errorCode === null) {
    if (value === null && reason === null) throw new TypeError("value, reason or errorCode is required");
    return value === null ? "empty" : "ok";
  }
  const state = toAnswerState(errorCode);
  if (value === null) return state;
  if (state === "absent") throw new TypeError("value cannot come with notFound");
  return "partial";
};

/**
 * 渡さなかった欄を埋める。value だけなら ok、reason だけなら empty、errorCode だけなら absent か unreachable、value と errorCode なら partial。
 * state を渡す前の形も、しばらく受ける。その返りには errorCode の欄を足さない（端末の控えに、そのまま入るため）。
 */
const createAnswer = (given) => {
  const { value = null, reason = null, source = null, asOf = null, basis = "measured", evidence = null } = given;
  if ("state" in given) {
    if ("errorCode" in given) throw new TypeError("state and errorCode cannot come together");
    return { state: given.state, value, reason, source, asOf, basis, evidence };
  }
  // 名を書き間違えると undefined が来る。渡さなかったことにしない
  const errorCode = "errorCode" in given ? given.errorCode : null;
  return { state: stateOf({ value, reason, errorCode }), value, reason, errorCode, source, asOf, basis, evidence };
};

/** もう一度読めば、変わりうるか。変わりうる答えは控えない。 */
const canRetry = ({ state }) => state === "unreachable" || state === "partial";

// 混ざったとき、どれを上げるか。待ってほしい物が先。つながらないと言うのは、読めなかった物が全部そうだったときだけ
const PRIORITY = [ERROR_CODE.tooManyRequests, ERROR_CODE.refused, ERROR_CODE.serverError, ERROR_CODE.timeout, ERROR_CODE.badResponse, ERROR_CODE.noConnection];

/**
 * 何枚も読んだ物を、1 つにまとめる。「無い」と言うのは、読めない物が 1 つも無く、全部が無いときだけ。
 * 1 枚でも無いと言い切れなくなる物（境目など）には使わない。1 つも渡さなければ null。
 * @param {Answer<unknown>[]} answers  errorCode で作った答え
 * @returns {{ state: "ok" | "absent" | "partial" | "unreachable", errorCode: import("./error-code.js").ErrorCode | null } | null}
 */
const summarizeReads = (answers) => {
  if (!answers.length) return null;
  const unread = answers.filter(canRetry), hasRead = answers.some(({ state }) => state !== "absent" && state !== "unreachable");
  if (!unread.length) return hasRead ? { state: "ok", errorCode: null } : { state: "absent", errorCode: ERROR_CODE.notFound };
  const errorCode = PRIORITY.find((code) => unread.some((answer) => answer.errorCode === code));
  if (!errorCode) throw new TypeError("unread answer without errorCode");
  return { state: hasRead ? "partial" : "unreachable", errorCode };
};

/**
 * 取得先の名。答えの source と、字を引く名に使う。canBeAbsent は、その取得先が「無い」と答えうるか。
 * pastLand は取得先ではなく、いまの地形と明治期の地図の両方が読めないときに、まとめて言う名。
 */
const DATA_SOURCE = Object.freeze({
  landform: { canBeAbsent: true },
  landCover: { canBeAbsent: true },
  photos: { canBeAbsent: true },
  elevation: { canBeAbsent: true },
  addressSearch: { canBeAbsent: false },
  monuments: { canBeAbsent: false },
  walks: { canBeAbsent: false },
  border: { canBeAbsent: false },
  soil: { canBeAbsent: true },
  forecast: { canBeAbsent: true },
  pastLand: { canBeAbsent: false },
});

export { createAnswer, canRetry, summarizeReads, DATA_SOURCE };
globalThis.KonjakuAnswerType = { createAnswer, canRetry, summarizeReads, DATA_SOURCE };   // まだ import していない側のための橋
