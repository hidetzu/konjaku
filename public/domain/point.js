// 地球の上の 1 点。地点を受け取る関数は、緯度と経度を別々にではなく、point を 1 つ受け取る。
//   2 つの数に開くのは、外との境だけ（URL、端末の控え、現在地、タイルの住所、よそへの問い合わせ）。
//
// 環境: ブラウザと Node。<script src="./domain/point.js"></script> → globalThis.KonjakuPoint
(function (g) {
  "use strict";

  /** @typedef {{ readonly lon: number, readonly lat: number }} Point */

  const isWithin = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;

  /** 外から来た数を point にする。空の物、数でない物、地球の外なら null。ほかの欄は写さない。 */
  const createPoint = (value) => {
    const { lon, lat } = value ?? {};
    return isWithin(lon, 180) && isWithin(lat, 90) ? Object.freeze({ lon, lat }) : null;
  };

  /** 「緯度,経度」の字。小数は 5 桁（約 1m）。リンク、控えの鍵、端末どうしの受け渡しが使うので、形を変えない。 */
  const formatPoint = ({ lon, lat }) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

  /** 経度も緯度も、まったく同じ数か。近いかどうかは見ない。 */
  const isSamePoint = (a, b) => a.lon === b.lon && a.lat === b.lat;

  g.KonjakuPoint = { createPoint, formatPoint, isSamePoint };
})(typeof window === "undefined" ? globalThis : window);
