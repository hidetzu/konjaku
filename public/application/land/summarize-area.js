// まわりの明治期の土地の、区分ごとの割合と、1 文で言うための、いちばん広い区分。1 文にしないほうがよい所も、ここが決める。字は持たない。
//
// 環境: ブラウザと Node。import で読む

import { NO_CLASS } from "../../domain/land/land-cover.js";

/** @typedef {import("../../domain/land/land-cover.js").LandCoverMeasure & { tiles: { ok: number, absent: number, unreachable: number } }} Area */

/**
 * 色の付いていない所も入れて、全体を 1 にした割合。線で描かれた物、凡例に無い色、地図の無い枚は、分母に入れない。
 * 読めない枚が在るときは、呼ばない（割合を出さない）。
 * @param {Area} area
 * @returns {{ landCover: import("../../domain/land/land-cover.js").LandCover | import("../../domain/land/land-cover.js").NoLandCover, ratio: number }[]}
 *   色の付いていない所（NO_CLASS）が先頭。1 画素も無ければ入れない。続きは、広い順
 */
const listAreaShares = ({ shares, pixelCount, noClassCount }) => [...(noClassCount ? [{ landCover: NO_CLASS, pixelCount: noClassCount }] : []), ...shares]
  .map(({ landCover, pixelCount: count }) => ({ landCover, ratio: count / (pixelCount + noClassCount) }));

// 数えた画素が、線を除いたまわりの半分に満たなければ、1 文にしない。「100% が田」が、地図のほとんど無い所でも言えてしまう
const isMostlyCounted = ({ pixelCount, noClassCount, totalCount, lines }) => (pixelCount + noClassCount) * 2 >= totalCount - lines.reduce((sum, line) => sum + line.pixelCount, 0);

/**
 * 読めない枚が 1 つでも在るときと、面の区分が無いか、数えた画素がまわりの半分に満たないときは null。
 * @param {object} given
 * @param {Area} given.area
 * @param {import("../../domain/answer.js").Answer<{ key: string, isLine: boolean }>} given.landCover  ここの明治期の答え
 * @returns {{ share: { landCover: import("../../domain/land/land-cover.js").LandCover, ratio: number }, isSameAsHere: boolean } | null}
 *   share は、いちばん広い区分。同じ広さなら、ここと同じ区分を先に取る。ratio は、一覧に並べる割合（listAreaShares）と同じ物
 */
const summarizeArea = ({ area, landCover }) => {
  const { largest, tiles } = area;
  if (tiles.unreachable || !largest.length || !isMostlyCounted(area)) return null;
  const hereKey = landCover.state === "ok" ? landCover.value?.key : null, same = largest.find(({ key }) => key === hereKey), widest = same ?? largest[0];
  return { share: listAreaShares(area).find((share) => share.landCover === widest), isSameAsHere: !!same };
};

/**
 * 明治期の地図が無い・読めない・色が無いわけが、ここと、まわりの全部とで同じか。同じなら、ここの分だけを言えばよい。
 * @param {{ area: Area, landCover: import("../../domain/answer.js").Answer<object> }} given
 */
const isSameGapAsHere = ({ area: { tiles, pixelCount, lines, unknownColorCount }, landCover: { state, reason } }) => {
  if (pixelCount || lines.length || unknownColorCount) return false;
  if (state === "absent") return !tiles.unreachable;
  return state === "unreachable" ? !tiles.ok && tiles.unreachable > 0 : reason === NO_CLASS.key && !tiles.absent && !tiles.unreachable;
};

export { summarizeArea, listAreaShares, isSameGapAsHere };
