// まわりの明治期の土地を 1 文で言うための、いちばん広い区分と、ここと同じか、分母に断りが要るか。字は持たない。
//
// 環境: ブラウザと Node。import で読む

/**
 * 読めない枚が 1 つでも在るときと、面の区分が 1 画素も無いときは null。わけは、別の字が言う。
 * @param {object} given
 * @param {import("../../domain/land/land-cover.js").LandCoverMeasure & { tiles: { ok: number, absent: number, unreachable: number } }} given.area
 * @param {import("../../domain/answer.js").Answer<{ key: string, isLine: boolean }>} given.landCover  ここの明治期の答え
 * @returns {{ share: { landCover: import("../../domain/land/land-cover.js").LandCover, ratio: number }, isSameAsHere: boolean, isColoredOnly: boolean } | null}
 *   share は、いちばん広い区分。同じ広さなら、ここと同じ区分を先に取る。ratio の分母は、面の区分の画素だけ。
 *   isColoredOnly は、色の無い画素、区分を読み取れない色、地図の無い枚が混じるか。線（堤防）は、割合の下の断りが言う
 */
const summarizeArea = ({ area: { shares, largest, tiles, noClassCount, unknownColorCount }, landCover }) => {
  if (tiles.unreachable || !shares.length) return null;
  const hereKey = landCover.state === "ok" ? landCover.value?.key : null, same = largest.find(({ key }) => key === hereKey);
  return {
    share: same ? shares.find((share) => share.landCover === same) : shares[0],
    isSameAsHere: !!same, isColoredOnly: noClassCount + unknownColorCount + tiles.absent > 0,
  };
};

export { summarizeArea };
