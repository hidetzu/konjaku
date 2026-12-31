// 点 A から点 B への隔たり。点そのもののことは point.js。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuDisplacement

/** @typedef {{ readonly distance: number, readonly direction: "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW" | null }} Displacement
 *  2 つの点の隔たり。distance は m。direction は、同じ点なら null */

/** 地球の半径（m）。地図のタイルと同じ。地図の位置の計算（geo.js）も、ここから読む。 */
const EARTH_RADIUS = 6378137;
const toRadians = (degrees) => degrees * Math.PI / 180;

/**
 * 2 点の距離（m）。丸めない。点でない物を渡したら例外。「見つからない」「遠い」と読み違えないように。
 * 例外にするのは、数に直せない物だけ。端末の控え（saved-places.js の load）が読めるとみなした行では、起きない。
 */
const distanceBetween = (a, b) => {
  if ([a.lon, a.lat, b.lon, b.lat].some((value) => isNaN(value))) throw new TypeError("点ではない物の距離は測れない");
  const half = Math.sin(toRadians(b.lat - a.lat) / 2) ** 2
    + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(toRadians(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(half));
};

const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
// 地図の図法で、緯度がどれだけ上に来るか。経度と同じ、ラジアンの目盛り
const mapHeight = (lat) => Math.asinh(Math.tan(toRadians(lat)));

/**
 * from から見た to の向き。8 方角のキーで返し、同じ点なら null。画面の字は answer.js の 方角の名。
 *   地図の上で見える向きで決める。日付変更線をまたぐ 2 点には使えない。点でない物を渡したら例外。
 */
const directionBetween = (from, to) => {
  const east = toRadians(to.lon - from.lon), north = mapHeight(to.lat) - mapHeight(from.lat);
  if (Number.isNaN(east + north)) throw new TypeError("点ではない物の向きは決められない");
  if (east === 0 && north === 0) return null;
  const step = Math.round(Math.atan2(east, north) / (Math.PI / 4));   // 北が 0、東回り。西の側は負
  return DIRECTIONS[(step + 8) % 8];
};

export { EARTH_RADIUS, distanceBetween, directionBetween };
globalThis.KonjakuDisplacement = { EARTH_RADIUS, distanceBetween, directionBetween };   // まだ import していない側のための橋
