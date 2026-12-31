// 点 A から点 B への隔たり。点そのもののことは point.js。
//
// 環境: ブラウザと Node。<script src="./domain/displacement.js"></script> → globalThis.KonjakuDisplacement
(function (g) {
  "use strict";

  /** 地球の半径（m）。地図のタイルと同じ。地図の位置の計算（geo.js）も、ここから読む。 */
  const EARTH_RADIUS = 6378137;
  const toRadians = (degrees) => degrees * Math.PI / 180;

  /**
   * 2 点の距離（m）。丸めない。点でない物を渡したら例外。「見つからない」「遠い」と読み違えないように。
   * 例外にするのは、数に直せない物だけ。端末の控え（saved.js の load）が読めるとみなした行では、起きない。
   */
  const distanceBetween = (a, b) => {
    if ([a.lon, a.lat, b.lon, b.lat].some((value) => isNaN(value))) throw new TypeError("点ではない物の距離は測れない");
    const half = Math.sin(toRadians(b.lat - a.lat) / 2) ** 2
      + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(toRadians(b.lon - a.lon) / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(half));
  };

  g.KonjakuDisplacement = { EARTH_RADIUS, distanceBetween };
})(typeof window === "undefined" ? globalThis : window);
