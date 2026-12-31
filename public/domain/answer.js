// 答えの形。資料を読む所（source/）と、答えを組み立てる所（application/）が、これで返す。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuAnswerType

/**
 * @template T
 * @typedef {object} Answer
 * @property {"ok" | "empty" | "absent" | "unreachable" | "partial"} state
 *   ok: 在る。value が必ず在る ／ empty: 読めた。当てはまる物が無い ／ absent: 資料が無い
 *   unreachable: 届かなかったか、届いたが読み取れなかった ／ partial: 一部だけ読めた
 * @property {T | null} value
 * @property {string | null} reason  文を選ぶためのわけ
 * @property {string | null} source
 * @property {string | null} asOf
 * @property {"measured" | "estimated"} basis
 * @property {object | null} evidence  読んだ所の記録。画面の判断に使わず、計測に入れない
 */

/** 渡さなかった欄を埋める。state は必ず渡す。 */
const createAnswer = ({ state, value = null, reason = null, source = null, asOf = null, basis = "measured", evidence = null }) =>
  ({ state, value, reason, source, asOf, basis, evidence });

/** もう一度読めば、変わりうるか。変わりうる答えは控えない。 */
const canRetry = ({ state }) => state === "unreachable" || state === "partial";

export { createAnswer, canRetry };
globalThis.KonjakuAnswerType = { createAnswer, canRetry };   // まだ import していない側のための橋
