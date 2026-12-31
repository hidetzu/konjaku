// 外から読む口。起きたことを ERROR_CODE にして、答えの形で返す。返事の番号と例外を知っているのは、ここだけ。
//   同じ住所は、覚えているあいだ 1 回だけ読む。読めた物は、最近使った分だけ覚える。
//   「無い」は、ずっと覚える。小さく、ブラウザの控えにも残らないので、忘れると外へ頼み直すことになる。
//   読めなかったことは覚えない。覚えると、もう一度読んでも変わらない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuOutsideReader

import { ERROR_CODE } from "../domain/error-code.js";
import { canRetry, createAnswer } from "../domain/answer.js";

// 読めた物を覚える数。広げた絵は 1 枚で約 0.6MB あり、残し続けると、地図を引くほど増える。
//   1 画面で使うのは、幅 390 で 24、1280 で 39、2560 で 86 ほど。それより大きくする
const KEEP_COUNT = 120;

// 404 を「無い」と読んでよいのは、そう約束した取得先だけ。ほかの 404 は、在るはずの物が届いていない
const toStatusCode = (status) => {
  if (status === 429) return ERROR_CODE.tooManyRequests;
  if (status >= 500) return ERROR_CODE.serverError;
  return status === 404 ? ERROR_CODE.badResponse : ERROR_CODE.refused;
};
// 相手が、ほかのサイトに見せる印を付けずに断ると、番号は見えず、つながらないのと同じ例外になる
const toExceptionCode = (error) => {
  if (error?.name === "TimeoutError") return ERROR_CODE.timeout;
  return error?.name === "SyntaxError" ? ERROR_CODE.badResponse : ERROR_CODE.noConnection;
};

/**
 * @typedef {object} ReadOptions
 * @property {string} source  取得先の名（DATA_SOURCE）
 * @property {"json" | "text" | "blob"} [as]
 * @property {(body: unknown) => unknown} [parse]  中身を値にする。形が違えば投げる。値が無い（null）のも、形の違い
 * @property {(response: Response) => boolean | Promise<boolean>} [isNotFound]  その断りが「無い」という答えか。約束の在る取得先だけが渡す
 */

/** 画面に 1 つだけ作る。2 つ作ると、同じ物を 2 回読む。同じ住所は、いつも同じ読み方で頼む。 */
const createOutsideReader = ({ fetch, timeoutMs }) => {
  // 無いまま頼むと、1 度も届かないのに「つながらない」になる
  if (!(timeoutMs > 0)) throw new TypeError("timeoutMs is required");

  const request = async (url, { source, as = "json", parse = (body) => body, isNotFound = () => false }) => {
    const fail = (errorCode, status = null) => createAnswer({ source, errorCode, evidence: { status } });
    let status = null, body;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      status = response.status;
      if (!response.ok) return fail(await isNotFound(response) ? ERROR_CODE.notFound : toStatusCode(status), status);
      body = await response[as]();
    } catch (error) {
      return fail(toExceptionCode(error), status);
    }
    try {
      return createAnswer({ source, value: await parse(body), evidence: { status } });
    } catch {   // どんな例外でも、読めない形だったということ
      return fail(ERROR_CODE.badResponse, status);
    }
  };

  // answers の並びは、使った順。readable は、そのうちの読めた物。途中の物と「無い」は、数えず、忘れない
  const answers = new Map(), readable = new Set();
  // 画面が出している物は、画面が自分で持っているので、ここで忘れても消えない
  const forgetOldest = () => {
    for (const url of answers.keys()) {
      if (readable.size <= KEEP_COUNT) return;
      if (readable.delete(url)) answers.delete(url);
    }
  };
  return {
    /** @param {string} url @param {ReadOptions} options @returns {Promise<import("../domain/answer.js").Answer<unknown>>} */
    read(url, options) {
      const reading = answers.get(url) ?? request(url, options).then((answer) => {
        if (canRetry(answer)) answers.delete(url);
        else if (answer.state === "ok") { readable.add(url); forgetOldest(); }
        return answer;
      });
      // 入れ直して、いちばん新しい物にする
      answers.delete(url);
      answers.set(url, reading);
      return reading;
    },
  };
};

export { createOutsideReader };
globalThis.KonjakuOutsideReader = { createOutsideReader };   // globalThis から引いている側（検査）のための橋
