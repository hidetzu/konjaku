// くわしく画面の、節や小見出しの最初に出す 1 文。「昔」は、ここが何だったかと、まわりでいちばん広い区分、「近く」は、いちばん近い碑。
//
// 環境: ブラウザと Node。import で読む

import { AREA_SIZE, BORDER, bearingNames, isTooClose, roundDistance, withoutBreaks } from "./answer.js";
import { findLandCoverName, findLandformName, toAreaView } from "./land-names.js";

/**
 * @param {import("../domain/answer.js").Answer<import("../domain/land/land-cover.js").LandCover>} landCover  ここの明治期の答え
 * @param {number} photoCount  空中写真が残っている年代の数
 * @returns {{ key: string, values?: object } | null}  見せる昔の絵が 1 枚も無ければ null
 */
const toPastMessage = ({ state, value }, photoCount) => {
  if (state === "ok" && !value.isLine) return value.isOpenWater ? { key: "past.waterSurface" } : { key: "past.named", values: { name: findLandCoverName(value.key) } };
  return photoCount ? { key: "past.photos" } : null;
};

/** 一覧に出さないほど狭ければ null。0% と言わない。 @param {NonNullable<ReturnType<typeof import("../application/land/summarize-area.js").summarizeArea>>} summary */
const toAreaMessage = ({ share, isSameAsHere }) => {
  const { isOpenWater } = share.landCover, { rows: [row] } = toAreaView({ shares: [share] });   // 割合の丸め方と、出さない広さは、下に並べる一覧と同じ
  if (!row) return null;
  return {
    key: ["area", isSameAsHere ? "sameAsHere" : "different", isOpenWater ? "waterSurface" : "named"].join("."),
    values: { size: AREA_SIZE, percent: String(row.percent), ...(!isOpenWater && { name: row.name }) },
  };
};

/** @param {import("../domain/nearby/nearby.js").NearbyItem} item  いちばん近い災害の碑 */
const toMonumentMessage = ({ subject, displacement: { distance, direction } }) => {
  const name = withoutBreaks(subject.name);
  return isTooClose(distance) ? { key: "monument.nearestHere", values: { name } }
    : { key: "monument.nearest", values: { name, direction: bearingNames[direction], distance: roundDistance(distance) } };
};

/** @param {import("../domain/land/find-border.js").LandBorder} border */
const toBorderMessage = ({ displacement: { distance, direction }, from, to }) => {
  const names = { from: findLandformName(from.key), to: findLandformName(to.key) };
  return isTooClose(distance) ? { key: "border.betweenHere", values: names } : { key: "border.between", values: { ...names, place: BORDER.directionText({ bearing: direction, m: distance }) } };
};

/** いまの街の写真を開く住所。座標のほかは何も渡さない。 @param {import("../domain/point/point.js").Point} point */
const toStreetViewUrl = ({ lat, lon }) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;

// いちばん上の、節へ動く行。「昔」は、明治期か写真を見せるとき。見せる昔の絵が無ければ、節に何が在るかだけを言う
const toPastJump = (landCover, photoCount) => ({ key: `jump.past.${landCover.state === "ok" && !landCover.value.isLine ? "landCover" : photoCount ? "photos" : "other"}` });
/** nearest は、いちばん近い碑。無ければ undefined */
const toNearJump = (nearest) => (nearest ? { key: "jump.near.monument", values: { place: BORDER.directionText({ bearing: nearest.displacement.direction, m: nearest.displacement.distance }) } } : { key: "jump.near.other" });

export { toPastMessage, toAreaMessage, toMonumentMessage, toBorderMessage, toStreetViewUrl, toPastJump, toNearJump };
