// 外から読む口。起きたことを ERROR_CODE にして、答えの形で返す。返事の番号と例外を知っているのは、ここだけ。
//   同じ住所は、覚えているあいだ 1 回だけ読む。読めた物は、最近使った分だけ覚える。
//   「無い」は、ずっと覚える。小さく、ブラウザの控えにも残らないので、忘れると外へ頼み直すことになる。
//   読めなかったことは覚えない。覚えると、もう一度読んでも変わらない。
//   つながらないときと相手の故障だけ、少し待って、自動でもう一度頼む。頼んだ側には、答えが 1 つだけ届く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuOutsideReader

import { ERROR_CODE, retryPolicyOf } from "../domain/error-code.js";
import { canRetry, createAnswer } from "../domain/answer.js";

// 読めた物を覚える数。広げた絵は 1 枚で約 0.6MB あり、残し続けると、地図を引くほど増える。
//   1 画面で使うのは、幅 390 で 24、1280 で 39、2560 で 86 ほど。それより大きくする
const KEEP_COUNT = 120;

// 残りがこれより短ければ、もう一度頼まない。頼んでも、返事の前に切れる
const MIN_LEFT_MS = 2000;
const systemClock = {
  now: () => performance.now(),
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  timeoutSignal: (ms) => AbortSignal.timeout(ms),
};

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
 * @property {AbortSignal} [signal]  もう要らなくなった合図。待つ全員が要らなくなれば、自動では頼まない。出した頼みは止めない
 */

/**
 * 画面に 1 つだけ作る。2 つ作ると、同じ物を 2 回読む。同じ住所は、いつも同じ読み方で頼む。
 * @param {object} ports
 * @param {typeof globalThis.fetch} ports.fetch
 * @param {number} ports.timeoutMs  1 つの住所を待つ上限。自動で頼む分も、この中に入れる
 * @param {{ count: number, waitMs: number } | null} [ports.retry]  自動で頼む回数と、その前に待つ長さ。渡さなければ、自動では頼まない
 * @param {{ now: () => number, wait: (ms: number) => Promise<void>, timeoutSignal: (ms: number) => AbortSignal }} [ports.clock]
 */
const createOutsideReader = ({ fetch, timeoutMs, retry = null, clock = systemClock }) => {
  // 無いまま頼むと、1 度も届かないのに「つながらない」になる
  if (!(timeoutMs > 0)) throw new TypeError("timeoutMs is required");

  const request = async (url, limitMs, { source, as = "json", parse = (body) => body, isNotFound = () => false }) => {
    const fail = (errorCode, status = null) => createAnswer({ source, errorCode, evidence: { status } });
    let status = null, body;
    try {
      const response = await fetch(url, { signal: clock.timeoutSignal(limitMs) });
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

  // stopped は、自動で頼んでもだめだった取得先。その取得先が 1 つでも答えるまで、自動では頼まない
  // probes は、先に 1 つだけ試している取得先。終わると、読めたかを返す。試さずに終われば null
  const stopped = new Set(), probes = new Map();
  const shouldRetry = (answer) => canRetry(answer) && retryPolicyOf(answer.errorCode) === "auto";
  const readAgain = async (first, { source, ask, deadline, isWanted }) => {
    let readyAt = clock.now() + retry.waitMs;
    const canAsk = () => !stopped.has(source) && isWanted() && deadline - Math.max(clock.now(), readyAt) >= MIN_LEFT_MS;
    // 頼まずに終われば null
    const run = async () => {
      let last = null;
      for (let i = 0; i < retry.count && canAsk() && shouldRetry(last ?? first); i++) {
        await clock.wait(Math.max(0, readyAt - clock.now()));
        if (!canAsk()) break;   // 待つ間に、要らなくなるか、ほかの 1 つがだめだった
        last = await ask(Math.floor(deadline - clock.now()));   // 時間切れの合図は、整数しか受けない所が在る
        readyAt = clock.now() + retry.waitMs;
      }
      if (last && canRetry(last)) stopped.add(source);
      return last;
    };
    // 同じ取得先を先に試している物が在れば、待つ。だめなら頼まない。試さずに終わったら、次の 1 つが試す
    while (probes.has(source)) {
      if (!canAsk()) return first;
      const isRead = await Promise.race([probes.get(source), clock.wait(deadline - MIN_LEFT_MS - clock.now())]);
      if (isRead === undefined) return first;   // 待つうちに、残りが足りなくなった
      if (isRead) return await run() ?? first;
    }
    const probing = run().then((last) => { probes.delete(source); return last; });
    probes.set(source, probing.then((last) => last && !canRetry(last)));
    return await probing ?? first;
  };
  const readOnce = async (url, options, isWanted) => {
    const { source } = options, deadline = retry && clock.now() + timeoutMs;
    const ask = async (limitMs) => {
      const answer = await request(url, limitMs, options);
      if (!canRetry(answer)) stopped.delete(source);
      return answer;
    };
    const first = await ask(timeoutMs);
    return retry && shouldRetry(first) ? readAgain(first, { source, ask, deadline, isWanted }) : first;
  };

  // answers の並びは、使った順。readable は、そのうちの読めた物。途中の物と「無い」は、数えず、忘れない
  const answers = new Map(), readable = new Set();
  // 読んでいる途中の住所 → 待つ人の合図。合図を渡さない人は、いつまでも要る
  const waiting = new Map();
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
      if (!answers.has(url)) waiting.set(url, []);
      const signals = waiting.get(url);
      signals?.push(options.signal);
      const reading = answers.get(url) ?? readOnce(url, options, () => signals.some((signal) => !signal?.aborted)).then((answer) => {
        waiting.delete(url);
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
