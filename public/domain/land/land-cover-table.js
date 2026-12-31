// 明治期の低湿地の地図の色から、区分を引く。14 種。色は国土地理院の凡例の値。
//   いまの画面は、まだ swale.js の表を使う。2 つが同じ答えになることは、検査が見る。
//
// 環境: ブラウザと Node。<script src="./domain/land/land-cover-table.js"></script> → globalThis.KonjakuLandCoverTable（display-keys.js が先）
(function (g) {
  "use strict";

  const { findDisplayKey } = g.KonjakuDisplayKeys;

  /** @typedef {{ readonly key: string, readonly displayKey: string, readonly isLine: boolean }} LandCover  isLine は、面ではなく線で描かれた物（堤防） */

  const LAND_COVERS = [
    { rgb: [254, 227, 200], key: "sandAndGravel", isLine: false },
    { rgb: [254, 200, 200], key: "muddyGround", isLine: false },
    { rgb: [228, 172, 123], key: "peatland", isLine: false },
    { rgb: [200, 200, 228], key: "wetland", isLine: false },
    { rgb: [209, 234, 255], key: "tidalFlatAndBeach", isLine: false },
    { rgb: [147, 200, 254], key: "openWater", isLine: false },
    { rgb: [251, 247, 176], key: "paddy", isLine: false },
    { rgb: [225, 227, 118], key: "deepPaddy", isLine: false },
    { rgb: [227, 227, 200], key: "saltField", isLine: false },
    { rgb: [162, 222, 162], key: "grassland", isLine: false },
    { rgb: [173, 200, 147], key: "uncultivatedLand", isLine: false },
    { rgb: [119, 227, 201], key: "reedBed", isLine: false },
    { rgb: [173, 255, 173], key: "thatchGrass", isLine: false },
    { rgb: [144, 73, 11], key: "levee", isLine: true },
  ].map(({ rgb, key, isLine }) => ({ rgb, landCover: Object.freeze({ key, displayKey: findDisplayKey(key), isLine }) }));

  // 色のずれを許す幅。上げると隣の区分に吸われ、下げるとほとんどが「区分なし」に落ちる
  const TOLERANCE = 60;

  /** いちばん近い色の区分。それが許す幅より遠ければ null。先に幅で絞らない（2 番目に近い色を答えてしまう）。透明かは、呼ぶ側が先に見る。
   *  @returns {LandCover | null} */
  const findLandCover = (red, green, blue) => {
    let nearest = null, shortest = Infinity;
    for (const { rgb, landCover } of LAND_COVERS) {
      const squared = (rgb[0] - red) ** 2 + (rgb[1] - green) ** 2 + (rgb[2] - blue) ** 2;
      if (squared < shortest) { shortest = squared; nearest = landCover; }
    }
    return Math.sqrt(shortest) <= TOLERANCE ? nearest : null;
  };

  g.KonjakuLandCoverTable = { findLandCover };
})(typeof window === "undefined" ? globalThis : window);
