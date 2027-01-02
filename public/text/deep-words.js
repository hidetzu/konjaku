// くわしく画面の、節の最初に出す 1 文。「昔」は、まわりでいちばん広い区分、「近く」は、いちばん近い碑。
//
// 環境: ブラウザと Node。import で読む

import { AREA_SIZE, bearingNames, isTooClose, roundDistance, withoutBreaks } from "./answer.js";
import { toAreaView } from "./land-names.js";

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

export { toAreaMessage, toMonumentMessage };
