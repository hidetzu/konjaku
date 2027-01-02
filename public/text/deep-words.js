// くわしく画面の、節や小見出しの最初に出す 1 文。「昔」は、ここが何だったかと、まわりでいちばん広い区分、「近く」は、いちばん近い碑。
//
// 環境: ブラウザと Node。import で読む

import { AREA_SIZE, bearingNames, isTooClose, roundDistance, withoutBreaks } from "./answer.js";
import { findLandCoverName, toAreaView } from "./land-names.js";

/**
 * @param {import("../domain/answer.js").Answer<import("../domain/land/land-cover.js").LandCover>} landCover  ここの明治期の答え
 * @param {number} photoCount  空中写真が残っている年代の数
 * @returns {{ key: string, values?: object } | null}  見せる昔の絵が 1 枚も無ければ null
 */
const toPastMessage = ({ state, value }, photoCount) => {
  if (state === "ok" && !value.isLine) return value.isOpenWater ? { key: "past.waterSurface" } : { key: "past.named", values: { name: findLandCoverName(value.key) } };
  return photoCount ? { key: "past.photos" } : null;
};

/** @param {NonNullable<ReturnType<typeof import("../application/land/summarize-area.js").summarizeArea>>} summary */
const toAreaMessage = ({ share, isSameAsHere, isColoredOnly }) => {
  const { isOpenWater } = share.landCover, { rows: [{ name, percent }] } = toAreaView({ shares: [share] });   // 割合の丸め方は、下に並べる一覧と同じ
  return {
    key: ["area", isSameAsHere ? "sameAsHere" : "different", isOpenWater ? "waterSurface" : "named", ...(isColoredOnly ? ["coloredOnly"] : [])].join("."),
    values: { size: AREA_SIZE, percent: String(percent), ...(!isOpenWater && { name }) },
  };
};

/** @param {import("../domain/nearby/nearby.js").NearbyItem} item  いちばん近い災害の碑 */
const toMonumentMessage = ({ subject, displacement: { distance, direction } }) => {
  const name = withoutBreaks(subject.name);
  return isTooClose(distance) ? { key: "monument.nearestHere", values: { name } }
    : { key: "monument.nearest", values: { name, direction: bearingNames[direction], distance: roundDistance(distance) } };
};

export { toPastMessage, toAreaMessage, toMonumentMessage };
