// 外から取れなかったわけを、画面に出す字に替える。取得先が何でも、ここ 1 つ。
//   読めたが当てはまる物が無いときの字は、持たない。もう一度読めるかも、返さない。
//
// 環境: ブラウザと Node。import で読む

import { ERROR_CODE, toAnswerState } from "../domain/error-code.js";
import { DATA_SOURCE } from "../domain/answer.js";
import { formatMessage } from "./format-message.js";

const LANGUAGE = "ja";

/**
 * 「無い」と答えない取得先に notFound が来たら、読めなかったと言う。確かめていないことを「無い」と言わない。
 * isPartial は、読めた所も在るか。isOffline は、端末が圏外だと言っているか。つながらないだけでは、相手の都合かもしれず、電波のせいと言えない。
 * @param {import("../domain/error-code.js").ErrorCode} errorCode
 * @param {string} source  取得先の名（DATA_SOURCE）
 * @returns {{ text: string, hint: string }}  hint は、どうすればよいか。「無い」なら ""
 */
const toErrorText = (errorCode, source, { isPartial = false, isOffline = false } = {}) => {
  if (!Object.hasOwn(DATA_SOURCE, source)) throw new RangeError(`取得先の名に無い: ${source}`);
  const format = (key) => formatMessage({ key }, LANGUAGE);
  if (toAnswerState(errorCode) === "absent" && DATA_SOURCE[source].canBeAbsent) return { text: format(`error.absent.${source}`), hint: "" };
  return {
    text: format(`error.${isPartial ? "partial" : "unread"}.${source}`),
    hint: format(isOffline && errorCode === ERROR_CODE.noConnection ? "error.hint.offline" : "error.hint.wait"),
  };
};

/**
 * 値の無い答えを、state だけで字にする。わけの残っていない答えにも使う。
 * @param {"absent" | "unreachable"} state
 * @param {string} source  取得先の名（DATA_SOURCE）
 */
const toMissingText = (state, source) => toErrorText(state === "absent" ? ERROR_CODE.notFound : ERROR_CODE.badResponse, source).text;

export { toErrorText, toMissingText };
globalThis.KonjakuErrorText = { toErrorText, toMissingText };   // globalThis から引いている側（検査）のための橋
