// 国土地理院の地形の区分名から、資料キーを引く。36 種。名の綴りは data/landform.json が正本。
//   区分名は、引く鍵にだけ使う。返すのはキーだけ。
//
// 環境: ブラウザと Node。<script src="./domain/land/landform-keys.js"></script> → globalThis.KonjakuLandformKeys
(function (g) {
  "use strict";

  // 詳しい地図の「台地･段丘」と、広い地図の「台地・段丘」は、点の字だけが違う別の区分
  const KEYS = new Map([
    ["山地斜面等", "mountainSlope"],
    ["崖･段丘崖", "escarpment"],
    ["地すべり地形", "landslide"],
    ["台地･段丘", "terrace"],
    ["山麓堆積地形", "footslopeDeposit"],
    ["扇状地", "alluvialFan"],
    ["自然堤防", "naturalLevee"],
    ["天井川等", "raisedBedRiver"],
    ["砂州・砂丘", "sandBarAndDune"],
    ["凹地・浅い谷", "shallowDepression"],
    ["氾濫平野・海岸平野", "floodAndCoastalPlain"],
    ["後背低地･湿地", "backswamp"],
    ["旧河道", "formerRiverChannel"],
    ["落堀", "scourHole"],
    ["河川敷･浜", "riverbedAndBeach"],
    ["水部", "waterBody"],
    ["旧水部", "formerWater"],
    ["切土地", "cutLand"],
    ["農耕平坦化地", "leveledFarmland"],
    ["干拓地", "polder"],
    ["盛土地･埋立地", "filledLand"],
    ["改変工事中", "underConstruction"],
    ["山地", "mountain"],
    ["残丘状地形", "residualHill"],
    ["カルスト地形", "karst"],
    ["丘陵・小起伏地", "lowReliefHill"],
    ["火山地形（明瞭）", "distinctVolcanicLandform"],
    ["火山地形（やや不明瞭）", "indistinctVolcanicLandform"],
    ["火山性丘陵", "volcanicHill"],
    ["火山麓地形", "volcanicFootslope"],
    ["台地・段丘", "coarseMapTerrace"],
    ["低地", "lowland"],
    ["砂丘", "sandDune"],
    ["湖", "lake"],
    ["山地・丘陵", "mountainAndHill"],
    ["火山地形", "volcanicLandform"],
  ]);

  /** 36 種に無い名は null。 @returns {string | null} */
  const findLandformKey = (name) => KEYS.get(name) ?? null;

  g.KonjakuLandformKeys = { findLandformKey };
})(typeof window === "undefined" ? globalThis : window);
