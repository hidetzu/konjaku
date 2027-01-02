// くわしく画面の「近く」に並べる碑と、動かない地図に付ける印を決める。
//   地図は、いちばん近い碑（碑が無ければ境目）が入るときだけ出す。入らなければ、縮尺を引く。遠い碑だけが載る地図は、近くに何も無いように見えるため。
//   小さい地図では、全部が入るまで引く。引ける所まで引いても全部は入らなければ、いちばん近い碑が入る、いちばん細かい縮尺にする。
//   字も地図も持たない。地図に入るかは、渡された関数に聞く。
//
// 環境: ブラウザと Node。import で読む

import * as KonjakuNearby from "../../domain/nearby/nearby.js";

const { createBorderItem, sortByDistance } = KonjakuNearby;

const STEPS_BACK = { wide: [0, 1], small: [0, 1, 2, 3, 4] };   // 引く段の数

/**
 * @typedef {import("../../domain/nearby/nearby.js").NearbyItem} NearbyItem
 * @typedef {{ inside: { index: number, left: number, top: number }[] }} Fit  index は、渡した点の何番目か。left と top は、地図の幅と高さに対する %
 */
/**
 * @template {Fit} F
 * @param {{ border: import("../../domain/land/find-border.js").LandBorder | null, monuments: NearbyItem[], fitPoints: ((points: import("../../domain/point/point.js").Point[], stepsBack: number) => F) | null, isSmall?: boolean }} given
 *   fitPoints は、近い順の点から、地図に入る物を選ぶ関数。地図を出さないときは null。isSmall は、小さい地図か
 * @returns {{ monuments: NearbyItem[], map: { fit: F, marks: { number: number | null, left: number, top: number }[] } | null }}
 *   monuments は近い順。number は、その並びの何番目か。境目は null
 */
const arrangeNearby = ({ border, monuments, fitPoints, isSmall = false }) => {
  const listed = sortByDistance(monuments), items = sortByDistance([...(border ? [createBorderItem(border)] : []), ...listed]);
  const nearest = items.indexOf(listed[0] ?? items[0]);
  const points = items.map(({ point }) => point), placedCount = points.filter(Boolean).length;
  let fit = null;
  for (const stepsBack of fitPoints && items.length ? STEPS_BACK[isSmall ? "small" : "wide"] : []) {
    const found = fitPoints(points, stepsBack);
    if (!found.inside.some(({ index }) => index === nearest)) continue;
    const hasAll = found.inside.length === placedCount;
    if (!fit || hasAll) fit = found;
    if (!isSmall || hasAll) break;
  }
  return { monuments: listed, map: fit && { fit, marks: fit.inside.map(({ index, left, top }) => ({ number: listed.indexOf(items[index]) + 1 || null, left, top })) } };
};

export { arrangeNearby };
