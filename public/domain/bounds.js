// 地図の上の四角い範囲。左上と右下の 2 つの点だけを持つ。タイルの番号も、拡大の段も、画素も知らない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuBounds（point.js と displacement.js が先）

import * as KonjakuDisplacement from "./displacement.js";
import * as KonjakuPoint from "./point.js";

const { createPoint } = KonjakuPoint, { EARTH_RADIUS, distanceBetween } = KonjakuDisplacement;

/** @typedef {{ readonly northWest: Point, readonly southEast: Point }} Bounds */

/** 左上の点が、右下の点より北で西のときだけ作る。広さが無いとき、経度 180 をまたぐとき、点でない物のときは null。 */
const createBounds = (northWest, southEast) => {
  const from = createPoint(northWest), to = createPoint(southEast);
  return from && to && from.lat > to.lat && from.lon < to.lon ? Object.freeze({ northWest: from, southEast: to }) : null;
};

/** point を真ん中に、東西と南北へ、それぞれ片側何 m か。地球の端や経度 180 をはみ出すときと、点でない物のときは null。 */
const createBoundsAround = (point, { eastWest, northSouth }) => {
  const center = createPoint(point);
  if (!center) return null;
  const { lon, lat } = center, degreesPerMeter = 180 / Math.PI / EARTH_RADIUS;
  const north = northSouth * degreesPerMeter, east = eastWest * degreesPerMeter / Math.cos(lat * Math.PI / 180);
  return createBounds({ lon: lon - east, lat: lat + north }, { lon: lon + east, lat: lat - north });
};

// 点でない物は例外。「範囲の外」と読み違えないように。
const requirePoint = (point) => {
  const valid = createPoint(point);
  if (!valid) throw new TypeError("点ではない物を、範囲と比べられない");
  return valid;
};

/** 範囲の中に在るか。端の上も中とする。 */
const containsPoint = ({ northWest, southEast }, point) => {
  const { lon, lat } = requirePoint(point);
  return lon >= northWest.lon && lon <= southEast.lon && lat >= southEast.lat && lat <= northWest.lat;
};

/** 緯度と経度を、それぞれ範囲に収めた点。中の点は、そのまま同じ点。経度 180 をまたいだ近さは見ない。 */
const clampPoint = ({ northWest, southEast }, point) => {
  const { lon, lat } = requirePoint(point);
  return createPoint({ lon: Math.min(southEast.lon, Math.max(northWest.lon, lon)), lat: Math.min(northWest.lat, Math.max(southEast.lat, lat)) });
};

/** 中の点から、4 つの端のうちいちばん近い所まで何 m か。丸めない。端の上と、外の点は 0（その先は、範囲に入っていない）。 */
const distanceToEdge = (bounds, point) => {
  if (!containsPoint(bounds, point)) return 0;
  const { northWest, southEast } = bounds, { lon, lat } = point;
  return Math.min(...[{ lon: northWest.lon, lat }, { lon: southEast.lon, lat }, { lon, lat: northWest.lat }, { lon, lat: southEast.lat }]
    .map((edge) => distanceBetween(point, edge)));
};

export { createBounds, createBoundsAround, containsPoint, clampPoint, distanceToEdge };
globalThis.KonjakuBounds = { createBounds, createBoundsAround, containsPoint, clampPoint, distanceToEdge };   // まだ globalThis から引いている側（画面の検査）のための橋
