// このタブが覚えている、選んだ場所の字の置き場（sessionStorage）。タブを閉じると消える。どこにも送らない。
//   字の中身は domain/place/place.js が決める。ここは置くことと取ることだけ。
//   使えない端末では、覚えていないのと同じ（null）。
//
// 環境: ブラウザ。読むのは入口（pages/*-entry.js）だけ。橋は globalThis.KonjakuPlaceMemory

const KEY = "konjaku-place-v1";

/** @returns {string | null} */
const readPlaceMemory = () => {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
};

/** @param {string} text */
const writePlaceMemory = (text) => {
  try {
    // 先に消す。置けなかったときに、前の場所を残さない
    sessionStorage.removeItem(KEY);
    sessionStorage.setItem(KEY, text);
  } catch { /* 置けなくても、画面は動く */ }
};

export { readPlaceMemory, writePlaceMemory };
globalThis.KonjakuPlaceMemory = { readPlaceMemory, writePlaceMemory };   // まだ globalThis から引いている側（検査）のための橋
