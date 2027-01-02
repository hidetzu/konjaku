// まわりの明治期の土地を 1 文で言うための、いちばん広い区分と、ここと同じか、分母に断りが要るか。言わないほうがよい所も、ここが決める。字は持たない。
//
// 環境: ブラウザと Node。import で読む

import { NO_CLASS } from "../../domain/land/land-cover.js";

/** @typedef {import("../../domain/land/land-cover.js").LandCoverMeasure & { tiles: { ok: number, absent: number, unreachable: number } }} Area */

// 面の区分が、線を除いたまわりの半分に満たなければ、1 文にしない。「100% が田」が、ほとんど色の無い所でも言えてしまう
const isMostlyClassified = ({ pixelCount, totalCount, lines }) => pixelCount * 2 >= totalCount - lines.reduce((sum, line) => sum + line.pixelCount, 0);

/**
 * 読めない枚が 1 つでも在るときと、面の区分が無いか、まわりの半分に満たないときは null。
 * @param {object} given
 * @param {Area} given.area
 * @param {import("../../domain/answer.js").Answer<{ key: string, isLine: boolean }>} given.landCover  ここの明治期の答え
 * @returns {{ share: { landCover: import("../../domain/land/land-cover.js").LandCover, ratio: number }, isSameAsHere: boolean, isColoredOnly: boolean } | null}
 *   share は、いちばん広い区分。同じ広さなら、ここと同じ区分を先に取る。ratio の分母は、面の区分の画素だけ。
 *   isColoredOnly は、色の無い画素、区分を読み取れない色、地図の無い枚が混じるか。線（堤防）は、割合の下の断りが言う
 */
const summarizeArea = ({ area, landCover }) => {
  const { shares, largest, tiles, noClassCount, unknownColorCount } = area;
  if (tiles.unreachable || !shares.length || !isMostlyClassified(area)) return null;
  const hereKey = landCover.state === "ok" ? landCover.value?.key : null, same = largest.find(({ key }) => key === hereKey);
  return {
    share: same ? shares.find((share) => share.landCover === same) : shares[0],
    isSameAsHere: !!same, isColoredOnly: noClassCount + unknownColorCount + tiles.absent > 0,
  };
};

/**
 * 色の付いていない所も入れて、全体を 1 にした割合。線で描かれた物、凡例に無い色、地図の無い枚は、分母に入れない。
 * 読めない枚が在るときは、呼ばない（割合を出さない）。
 * @param {Area} area
 * @returns {{ landCover: import("../../domain/land/land-cover.js").LandCover | import("../../domain/land/land-cover.js").NoLandCover, ratio: number }[]}
 *   色の付いていない所（NO_CLASS）が先頭。1 画素も無ければ入れない。続きは、広い順
 */
const listAreaShares = ({ shares, pixelCount, noClassCount }) => [...(noClassCount ? [{ landCover: NO_CLASS, pixelCount: noClassCount }] : []), ...shares]
  .map(({ landCover, pixelCount: count }) => ({ landCover, ratio: count / (pixelCount + noClassCount) }));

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
