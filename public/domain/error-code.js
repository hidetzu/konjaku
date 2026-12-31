// 外から取れなかったわけの名と、その意味。どの層も、名はここから引く。字で直に書くと、書き間違えても気づけない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuErrorCode

/** @typedef {"notFound" | "noConnection" | "timeout" | "serverError" | "tooManyRequests" | "refused" | "badResponse"} ErrorCode */

const ERROR_CODE = Object.freeze({
  notFound: "notFound",                 // 取得先が「無い」と答えた。失敗ではない
  noConnection: "noConnection",         // つながらない。途中で切れた物も
  timeout: "timeout",                   // 待つ上限まで来なかった
  serverError: "serverError",           // 500 番台
  tooManyRequests: "tooManyRequests",   // 429
  refused: "refused",                   // 403 など、ほかの断り
  badResponse: "badResponse",           // 届いたが、決まった形でない。配っているはずの物の 404 も
});

// retry は、もう一度読むなら誰がするか。never: しない ／ auto: 自動でもしてよい ／ button: 人が押したときだけ
const RULES = {
  [ERROR_CODE.notFound]: { state: "absent", retry: "never" },
  [ERROR_CODE.noConnection]: { state: "unreachable", retry: "auto" },
  [ERROR_CODE.timeout]: { state: "unreachable", retry: "button" },
  [ERROR_CODE.serverError]: { state: "unreachable", retry: "auto" },
  [ERROR_CODE.tooManyRequests]: { state: "unreachable", retry: "button" },
  [ERROR_CODE.refused]: { state: "unreachable", retry: "button" },
  [ERROR_CODE.badResponse]: { state: "unreachable", retry: "button" },
};
const ruleOf = (errorCode) => {
  if (!Object.hasOwn(RULES, errorCode)) throw new TypeError(`unknown error code: ${errorCode}`);
  return RULES[errorCode];
};

/** 答えの state。無いと分かったのか、読めなかったのか。 @returns {"absent" | "unreachable"} */
const toAnswerState = (errorCode) => ruleOf(errorCode).state;
/** @returns {"never" | "auto" | "button"} */
const retryPolicyOf = (errorCode) => ruleOf(errorCode).retry;

export { ERROR_CODE, toAnswerState, retryPolicyOf };
globalThis.KonjakuErrorCode = { ERROR_CODE, toAnswerState, retryPolicyOf };   // globalThis から引いている側（検査）のための橋
