// 土地の境目と災害の碑を、近い順に、小さい地図へ番号で置く物と、置けない物に分ける。
//   境目は、地図に入らなくても、同じ一覧に番号なしで出す。入らない碑は、別にまとめる。
//   字も地図も持たない。地図に入るかは、渡された関数に聞く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuArrangeNearby

import * as KonjakuNearby from "../../domain/nearby/nearby.js";

const { createBorderItem, sortByDistance } = KonjakuNearby;

/**
 * @typedef {import("../../domain/nearby/nearby.js").NearbyItem} NearbyItem
 * @typedef {{ inside: { index: number, left: number, top: number }[], outside: number[] }} Fit  index は、渡した点の何番目か。left と top は、地図の幅と高さに対する %
 */
/**
 * @template {Fit} F
 * @param {{ border: import("../../domain/land/find-border.js").LandBorder | null, monuments: NearbyItem[], fitPoints: (points: import("../../domain/point/point.js").Point[]) => F }} given
 *   fitPoints は、近い順の点から、地図に入る物を選ぶ関数。何も無くても 1 回呼ぶ
 * @returns {{ numbered: { item: NearbyItem, left: number, top: number }[], unnumbered: NearbyItem[], far: NearbyItem[], fit: F }}
 *   numbered は番号の順。同じ隔たりなら、境目が先。fit は、fitPoints の返りのまま
 */
const arrangeNearby = ({ border, monuments, fitPoints }) => {
  const items = sortByDistance([...(border ? [createBorderItem(border)] : []), ...monuments]);
  const fit = fitPoints(items.map(({ point }) => point)), outside = fit.outside.map((index) => items[index]);
  return {
    numbered: fit.inside.map(({ index, left, top }) => ({ item: items[index], left, top })),
    unnumbered: outside.filter(({ kind }) => kind === "border"),
    far: outside.filter(({ kind }) => kind !== "border"),
    fit,
  };
};

export { arrangeNearby };
globalThis.KonjakuArrangeNearby = { arrangeNearby };   // globalThis から引いている側（検査）のための橋
