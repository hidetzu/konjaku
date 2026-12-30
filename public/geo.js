// 位置の計算。緯度経度と地図の上の位置の行き来、2 点の距離、地球の大きさを持つ、ただ 1 か所。
//
// 地図の上の位置は、拡大の段 z でのタイルの番号で、端数まで持つ。画素で要るときは、使う側が 256 を掛ける。
// 画面・通信・字は持たない。入れた数だけで答えが決まる。
//
// 環境: ブラウザと Node。<script src="./geo.js"></script> → globalThis.KonjakuGeo
(function (g) {
  "use strict";

  const 横 = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const 縦 = (lat, z) => {
    const r = lat * Math.PI / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
  };
  const 位置 = (lon, lat, z) => ({ x: 横(lon, z), y: 縦(lat, z) });

  const 経度 = (x, z) => x / 2 ** z * 360 - 180;
  const 緯度 = (y, z) => {
    const n = Math.PI - 2 * Math.PI * y / 2 ** z;
    return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  };

  // 地球の半径（m）。地図のタイルと同じもの。
  const 半径 = 6378137;
  // タイル 1 枚が、その緯度で何 m か。
  const タイル幅m = (lat, z) => 2 * Math.PI * 半径 * Math.cos(lat * Math.PI / 180) / 2 ** z;

  // 2 点の距離（m）。丸めない。呼ぶ側が、表示のときに丸める。
  //   半径は、上のものと違う。そろえると、碑までの距離の字がまれに変わる。
  const 距離の半径 = 6371000;
  const 距離 = (lat1, lon1, lat2, lon2) => {
    const a = Math.sin((lat2 - lat1) * Math.PI / 180 / 2) ** 2
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin((lon2 - lon1) * Math.PI / 180 / 2) ** 2;
    return 2 * 距離の半径 * Math.asin(Math.sqrt(a));
  };

  g.KonjakuGeo = { 横, 縦, 位置, 経度, 緯度, 半径, タイル幅m, 距離 };
})(typeof window === "undefined" ? globalThis : window);
