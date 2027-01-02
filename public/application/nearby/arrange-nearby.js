// くわしく画面の「近く」に並べる碑と、動かない地図に付ける印を決める。
//   地図は、いちばん近い碑（碑が無ければ境目）が入るときだけ出す。入らなければ、縮尺を 1 段だけ引く。遠い碑だけが載る地図は、近くに何も無いように見えるため。
//   字も地図も持たない。地図に入るかは、渡された関数に聞く。
//
// 環境: ブラウザと Node。import で読む

import * as KonjakuNearby from "../../domain/nearby/nearby.js";

const { createBorderItem, sortByDistance } = KonjakuNearby;

const STEPS_BACK = [0, 1];   // 引く段の数

/**
 * @typedef {import("../../domain/nearby/nearby.js").NearbyItem} NearbyItem
 * @typedef {{ inside: { index: number, left: number, top: number }[] }} Fit  index は、渡した点の何番目か。left と top は、地図の幅と高さに対する %
 */
/**
 * @template {Fit} F
 * @param {{ border: import("../../domain/land/find-border.js").LandBorder | null, monuments: NearbyItem[], fitPoints: ((points: import("../../domain/point/point.js").Point[], stepsBack: number) => F) | null }} given
 *   fitPoints は、近い順の点から、地図に入る物を選ぶ関数。地図を出さない幅なら null
 * @returns {{ monuments: NearbyItem[], map: { fit: F, marks: { number: number | null, left: number, top: number }[] } | null }}
 *   monuments は近い順。number は、その並びの何番目か。境目は null
 */
const arrangeNearby = ({ border, monuments, fitPoints }) => {
  const listed = sortByDistance(monuments), items = sortByDistance([...(border ? [createBorderItem(border)] : []), ...listed]);
  const nearest = items.indexOf(listed[0] ?? items[0]);
  for (const stepsBack of fitPoints && items.length ? STEPS_BACK : []) {
    const fit = fitPoints(items.map(({ point }) => point), stepsBack);
    if (!fit.inside.some(({ index }) => index === nearest)) continue;
    return { monuments: listed, map: { fit, marks: fit.inside.map(({ index, left, top }) => ({ number: listed.indexOf(items[index]) + 1 || null, left, top })) } };
  }
  return { monuments: listed, map: null };
};

export { arrangeNearby };
