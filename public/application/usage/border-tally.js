// 土地の境目を調べた結果を、使われ方として数えるときの名にする。
//   出せなかったときも数える。出せたときだけ数えると、分母が作れない。座標も距離も区分名も入れない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuBorderTally

import * as KonjakuUsageLists from "../../domain/usage/usage-lists.js";

const { BORDER_TEXTS } = KonjakuUsageLists;

// 境目を出せなかったわけ → 結果の名。ここに無いわけは、読めなかった
const RESULTS = Object.freeze({ borderBeyondLimit: "tooFar", borderBeyondView: "tooFar", noBorderWithin: "outOfView", notFullySeen: "outOfView", noLandformHere: "noLandform" });

/**
 * @param {import("../../domain/answer.js").Answer<object> | null} border  境目の答え。読めなかったときは null
 * @param {{ isCounted: boolean }} already  この読み物で、もう数えたか。描き直しても、分母を水増ししない
 * @returns {string | null}  送る名。null なら送らない
 */
const selectBorderTally = (border, { isCounted }) => {
  if (isCounted) return null;
  return BORDER_TEXTS[border?.value ? "found" : RESULTS[border?.reason] ?? "unread"];
};

export { selectBorderTally };
globalThis.KonjakuBorderTally = { selectBorderTally };   // globalThis から引いている側（検査）のための橋
