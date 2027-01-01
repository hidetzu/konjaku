// 地図の上に浮く物の、高さの計算。画面には触らず、測った数だけを受けて、数を返す。
//
// 環境: ブラウザと Node。import で読む

/** @typedef {{ top: number, bottom: number, left: number, right: number, height: number }} Box  画面の中の四角（getBoundingClientRect の返り） */

const AIM_GAP = 24;      // 板の上端から、印の下端までの隙間
const AIM_H = 24;        // 印の高さ
const SAVE_REST = 114;   // 保存の、ふだんの所。中の切り替えと出典の、すぐ上
const SAVE_GAP = 4;

/**
 * 「ここ」の印を置く高さと、検索欄に隠れる高さ。どちらも、地図の上の端から。
 * @param {object} measured
 * @param {boolean} measured.isNarrow
 * @param {Box & { width: number }} measured.map
 * @param {Box[]} measured.floating  印を隠させない物。真ん中に掛かる物だけを避ける
 * @param {number} measured.searchBottom  検索欄の下の端（画面の中での y）
 * @param {Box} measured.dot  印の丸
 * @param {Box} measured.label  印の札。出ていなければ height は 0
 * @param {number} measured.pinHeight  印を押せる所の高さ
 * @returns {{ aimY: number, coveredTop: number }}
 */
export const layoutMap = ({ isNarrow, map, floating, searchBottom, dot, label, pinHeight }) => {
  const centerX = map.left + map.width / 2, middle = map.height / 2, top = searchBottom - map.top;
  const inTheWay = floating.filter((box) => box.height > 0 && box.right > centerX - AIM_H && box.left < centerX + AIM_H);
  const bottom = Math.min(...inTheWay.map((box) => box.top)) - map.top;
  let y = inTheWay.length ? bottom - AIM_GAP - AIM_H / 2 : middle;   // 板が無ければ、縦の真ん中
  // 字が大きいか背が低いと、それでは検索欄の裏に入る。見えている所の真ん中へ、印と札が並ぶように置く
  if (isNarrow && inTheWay.length) {
    const half = dot.height / 2, headroom = label.height ? Math.max(half, dot.top + half - label.top) : half;
    const lowerHalf = Math.max(half, pinHeight / 2);   // 押せる所は、丸より大きい。出典の押せる所に重ねない
    if (y - headroom < top) y = (top + bottom + headroom - lowerHalf) / 2;
  }
  // 広い幅の検索欄は、地図の一部にしか掛からない
  return { aimY: Math.round(Math.min(middle, Math.max(AIM_H, y))), coveredTop: isNarrow ? top : 0 };
};

/**
 * 狭い幅の保存を、下から何 px に置くか。ふだんは同じ所。下の物が伸びて届くときだけ、その上へ逃がす。
 *   逃がす所は、出典を押せる所の上。それで検索欄に届くなら、見えている札のすぐ上まで。
 * @param {object} measured
 * @param {number} measured.bottom  保存を置く入れ物の下の端（画面の中での y）
 * @param {Box} measured.save
 * @param {Box[]} measured.labels  避ける札。保存の左の端より右へ届く物だけを避ける
 * @param {number} measured.creditTop  出典を押せる所の上の端
 * @param {number} measured.searchBottom
 */
export const saveBottom = ({ bottom, save, labels, creditTop, searchBottom }) => {
  const reached = Math.max(...labels.map((box) => (box.height && box.right > save.left ? bottom - box.top : 0)));
  if (reached <= SAVE_REST) return SAVE_REST;
  const highest = bottom - searchBottom - SAVE_GAP - save.height;
  return Math.max(reached + SAVE_GAP, Math.min(bottom - creditTop + SAVE_GAP, highest));
};

const ROUND_GAP = 8;   // 丸と丸の間
/**
 * 「くわしく」の丸を置く所。「保存」のすぐ上。検索欄に届くなら同じ高さの左隣、それで「ここ」の印に掛かるなら左の端。
 * @param {{ bottom: number, saveHeight: number, save: Box, searchBottom: number, mark: { right: number } }} measured  saveHeight は saveBottom の返り。丸の大きさは「保存」と同じ
 * @returns {{ bottom: number, at: "above" | "beside" | "edge" }}
 */
export const placeDeepButton = ({ bottom, saveHeight, save, searchBottom, mark }) => {
  const above = saveHeight + save.height + ROUND_GAP;
  if (bottom - above - save.height >= searchBottom + SAVE_GAP) return { bottom: above, at: "above" };
  return { bottom: saveHeight, at: save.left - ROUND_GAP - save.height >= mark.right ? "beside" : "edge" };
};

const TAP = 44, ERAS = 7, MEIJI_RATIO = 56 / TAP;   // 「明治期」は 3 文字が 1 行に入る幅
/**
 * 「昔」の中の切り替えの、1 つの幅。写真が 7 つとも在るときの幅を、どの場所でも使う。
 *   入らなければ 44px（字が大きければ、その分）を割らずに横へ送り、端が半分ほど見える幅にする（続きが在ると分かるように）。
 *   「明治期」は広いので、左の端まで送ったときと右の端とで、見える分がずれる。半分からのずれを、両端で同じにする。
 * @param {{ width: number, textSize: number, eraCount: number, hasMeiji: boolean }} bar  width は、並べてよい幅
 * @returns {{ era: number, meiji: number }}
 */
export const sizeEraBar = ({ width, textSize, eraCount, hasMeiji }) => {
  const least = Math.max(TAP, textSize * 2.6), meiji = least * MEIJI_RATIO, full = (width - meiji) / ERAS;
  if (full > meiji) return { era: width / (ERAS + 1), meiji: width / (ERAS + 1) };
  if (full >= least) return { era: full, meiji };
  if (eraCount <= (width - (hasMeiji ? meiji : 0)) / least) return { era: least, meiji };
  const half = hasMeiji ? 0 : .5, room = width - (hasMeiji ? meiji / 2 : 0), whole = Math.floor(room / least - half);
  return { era: whole < 1 ? least : room / (whole + half), meiji };
};
globalThis.KonjakuMapLayout = { layoutMap, saveBottom, placeDeepButton, sizeEraBar };   // 検査が、import を外して読むための橋
