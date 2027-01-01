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
globalThis.KonjakuMapLayout = { layoutMap, saveBottom };   // 検査が、import を外して読むための橋
