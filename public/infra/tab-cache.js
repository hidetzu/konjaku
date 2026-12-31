// 場所ごとの答えを、このタブが開いているあいだだけ控える。保存した場所とは別の物で、そちらには触らない。
//   控えが無い・使えない・壊れているときは、読みに行くだけ。画面は止めない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuTabCache

import * as KonjakuAnswerType from "../domain/answer.js";
import * as KonjakuPoint from "../domain/point/point.js";

const { formatPoint } = KonjakuPoint, { canRetry } = KonjakuAnswerType;

// 控える形が変わったら、版を上げる。ほかの版の控えは、読まず、消さず、書き替えない。版を戻しても、前の控えがそのまま読める。
//   v2 は前の形で、標高と一帯の割合は、まだそちらに在る。v3 は、地形・明治期・写真の答え（キー）
const PREFIX = "konjaku:land:v3:";

// 答え 1 つか、年代ごとの答えの並び。読み直せば変わりうる物が 1 つでも在れば、控えない。控えると、欠けたまま固まる
const isSettled = (found) => (found.eras ? found.eras.map(({ answer }) => answer) : [found]).every((answer) => !canRetry(answer));

/**
 * getStorage は sessionStorage を返す関数。使えない端末では触るだけで例外になるので、関数で受け取る。
 * 返りは、point を受け取る読む口を、控えの在る口に包む関数。name は控えの中の欄の名。
 */
const createTabCache = (getStorage) => {
  const attempt = (work) => { try { return work(getStorage()); } catch { return null; } };
  const load = (key) => {
    const kept = attempt((storage) => JSON.parse(storage.getItem(key)));
    return kept && typeof kept === "object" ? kept : {};
  };

  return (name, read) => async (point) => {
    const key = PREFIX + formatPoint(point), kept = load(key)[name];
    if (kept) return kept;
    const found = await read(point);
    // 待つあいだに、ほかの欄が控えられていることが在る。読み直してから足す
    if (isSettled(found)) attempt((storage) => storage.setItem(key, JSON.stringify({ ...load(key), [name]: found })));
    return found;
  };
};

/**
 * 頼んでいる最中に、同じ場所をもう一度頼まれたら、1 回にまとめる。
 * 終わったら、読めても読めなくても忘れる。覚えたままにすると、もう一度押しても頼み直せない。
 */
const mergeRequests = (read) => {
  const waiting = new Map();
  return (point) => {
    const key = formatPoint(point);
    if (!waiting.has(key)) waiting.set(key, read(point).finally(() => waiting.delete(key)));
    return waiting.get(key);
  };
};

export { createTabCache, mergeRequests };
globalThis.KonjakuTabCache = { createTabCache, mergeRequests };   // globalThis から引いている側（検査）のための橋
