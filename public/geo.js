// 位置の計算。緯度経度と地図の上の位置の行き来、2 点の距離、地球の大きさを持つ。
//   ほかに在るのは saved.js だけ。保存した場所が同じ所かを見る短い距離を、地球の大きさごと自分で持つ（このファイルを読まない画面でも使うため）。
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

  // 地球の半径（m）。地図のタイルと同じもの。距離も、これ 1 つで測る。
  const 半径 = 6378137;
  // タイル 1 枚が、その緯度で何 m か。
  const タイル幅m = (lat, z) => 2 * Math.PI * 半径 * Math.cos(lat * Math.PI / 180) / 2 ** z;

  // 2 点の距離（m）。丸めない。呼ぶ側が、表示のときに丸める。
  const 距離 = (lat1, lon1, lat2, lon2) => {
    const a = Math.sin((lat2 - lat1) * Math.PI / 180 / 2) ** 2
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin((lon2 - lon1) * Math.PI / 180 / 2) ** 2;
    return 2 * 半径 * Math.asin(Math.sqrt(a));
  };

  // 区分の形（GeoJSON の geometry）から、面を 1 つずつ取り出す。面は環の並びで、始めが外の縁、残りは穴。
  const 面たち = (形) => 形?.type === "Polygon" ? [形.coordinates] : 形?.type === "MultiPolygon" ? 形.coordinates : [];

  // 点が、区分の中に在るか。経緯度のまま解く。外の縁の中に在り、どの穴の中にも無いとき、中とする。
  //   地図の答え（verify.js）と、境目（border.js）が、同じ場所で別の区分を答えないように、ここだけで決める。
  const 環の中 = (x, y, 環) => {
    let 中 = false;
    for (let i = 0, j = 環.length - 1; i < 環.length; j = i++) {
      const [xi, yi] = 環[i], [xj, yj] = 環[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) 中 = !中;
    }
    return 中;
  };
  const 面の中 = (lon, lat, 形) => 面たち(形).some(([縁, ...穴]) =>
    縁 !== undefined && 環の中(lon, lat, 縁) && !穴.some((環) => 環の中(lon, lat, 環)));

  // 区分の、おおよその広さ。どれが広いかを決めるためだけに使う。
  //   経緯度のまま計算するので実面積ではない。穴も引かない。順位が出れば足りる。
  const relativeArea = (shape) => {
    let total = 0;
    for (const face of 面たち(shape)) {
      const outline = face[0] ?? [];
      let doubled = 0;
      for (let i = 0; i < outline.length; i++) {
        const [x1, y1] = outline[i], [x2, y2] = outline[(i + 1) % outline.length];
        doubled += x1 * y2 - x2 * y1;
      }
      total += Math.abs(doubled) / 2;
    }
    return total;
  };

  g.KonjakuGeo = { 横, 縦, 位置, 経度, 緯度, 半径, タイル幅m, 距離, 面たち, 面の中, relativeArea };
})(typeof window === "undefined" ? globalThis : window);
