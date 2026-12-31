// 今昔としての見せ方。資料キー（国土地理院の区分）→ 今昔キー → 色の種類と、見出しの順。
//   見せ方をまとめる・分けるときは、DISPLAY_KEYS の 1 行を直す。いまは 1 対 1。まとめるのは、地形どうし、明治期どうしだけ。
//   国土地理院の区分名は、今昔キーから引かない。まとめたとき、出典に無い名を国土地理院の名として出してしまう。
//
// 環境: ブラウザと Node。<script src="./domain/land/display-keys.js"></script> → globalThis.KonjakuDisplayKeys
(function (g) {
  "use strict";

  /**
   * @typedef {"terrace" | "fan" | "sand" | "mountain" | "low" | "water" | "past-water"} LandType  色の名（theme.css の --land-…）と同じ字
   * @typedef {{ readonly landType: LandType, readonly namesPast: boolean }} LandDisplay  namesPast は、区分の名そのものが昔の姿を名指すか
   */

  const DISPLAY_KEYS = {
    // 地形
    mountainSlope: "mountainSlope",
    escarpment: "escarpment",
    landslide: "landslide",
    terrace: "terrace",
    footslopeDeposit: "footslopeDeposit",
    alluvialFan: "alluvialFan",
    naturalLevee: "naturalLevee",
    raisedBedRiver: "raisedBedRiver",
    sandBarAndDune: "sandBarAndDune",
    shallowDepression: "shallowDepression",
    floodAndCoastalPlain: "floodAndCoastalPlain",
    backswamp: "backswamp",
    formerRiverChannel: "formerRiverChannel",
    scourHole: "scourHole",
    riverbedAndBeach: "riverbedAndBeach",
    waterBody: "waterBody",
    formerWater: "formerWater",
    cutLand: "cutLand",
    leveledFarmland: "leveledFarmland",
    polder: "polder",
    filledLand: "filledLand",
    underConstruction: "underConstruction",
    mountain: "mountain",
    residualHill: "residualHill",
    karst: "karst",
    lowReliefHill: "lowReliefHill",
    distinctVolcanicLandform: "distinctVolcanicLandform",
    indistinctVolcanicLandform: "indistinctVolcanicLandform",
    volcanicHill: "volcanicHill",
    volcanicFootslope: "volcanicFootslope",
    coarseMapTerrace: "coarseMapTerrace",
    lowland: "lowland",
    sandDune: "sandDune",
    lake: "lake",
    mountainAndHill: "mountainAndHill",
    volcanicLandform: "volcanicLandform",
    // 明治期
    sandAndGravel: "sandAndGravel",
    muddyGround: "muddyGround",
    peatland: "peatland",
    wetland: "wetland",
    tidalFlatAndBeach: "tidalFlatAndBeach",
    openWater: "openWater",
    paddy: "paddy",
    deepPaddy: "deepPaddy",
    saltField: "saltField",
    grassland: "grassland",
    uncultivatedLand: "uncultivatedLand",
    reedBed: "reedBed",
    thatchGrass: "thatchGrass",
    levee: "levee",
  };

  // 地形の今昔キーだけ。明治期の色は、資料の絵のまま。
  //   cutLand（前は斜面）と leveledFarmland（前は山）は、何になったかを言う名なので、namesPast にしない
  const LAND_DISPLAYS = {
    mountainSlope: { landType: "mountain", namesPast: false },
    escarpment: { landType: "mountain", namesPast: false },
    landslide: { landType: "mountain", namesPast: false },
    terrace: { landType: "terrace", namesPast: false },
    footslopeDeposit: { landType: "fan", namesPast: false },
    alluvialFan: { landType: "fan", namesPast: false },
    naturalLevee: { landType: "sand", namesPast: false },
    raisedBedRiver: { landType: "sand", namesPast: false },
    sandBarAndDune: { landType: "sand", namesPast: false },
    shallowDepression: { landType: "low", namesPast: false },
    floodAndCoastalPlain: { landType: "low", namesPast: false },
    backswamp: { landType: "low", namesPast: false },
    formerRiverChannel: { landType: "past-water", namesPast: true },
    scourHole: { landType: "past-water", namesPast: false },
    riverbedAndBeach: { landType: "water", namesPast: false },
    waterBody: { landType: "water", namesPast: false },
    formerWater: { landType: "past-water", namesPast: true },
    cutLand: { landType: "low", namesPast: false },
    leveledFarmland: { landType: "low", namesPast: false },
    polder: { landType: "past-water", namesPast: true },
    filledLand: { landType: "low", namesPast: false },
    underConstruction: { landType: "low", namesPast: false },
    mountain: { landType: "mountain", namesPast: false },
    residualHill: { landType: "mountain", namesPast: false },
    karst: { landType: "mountain", namesPast: false },
    lowReliefHill: { landType: "mountain", namesPast: false },
    distinctVolcanicLandform: { landType: "mountain", namesPast: false },
    indistinctVolcanicLandform: { landType: "mountain", namesPast: false },
    volcanicHill: { landType: "mountain", namesPast: false },
    volcanicFootslope: { landType: "fan", namesPast: false },
    coarseMapTerrace: { landType: "terrace", namesPast: false },
    lowland: { landType: "low", namesPast: false },
    sandDune: { landType: "sand", namesPast: false },
    lake: { landType: "water", namesPast: false },
    mountainAndHill: { landType: "mountain", namesPast: false },
    volcanicLandform: { landType: "mountain", namesPast: false },
  };

  /** 表を渡して、引く口を作る。知らないキーは null。 */
  const createDisplayTable = (displayKeys, landDisplays) => {
    const keys = new Map(Object.entries(displayKeys)), displays = new Map(Object.entries(landDisplays));
    return {
      /** 資料キー → 今昔キー。 @returns {string | null} */
      findDisplayKey: (key) => keys.get(key) ?? null,
      /** 今昔キー → 地形の見せ方。 @returns {LandDisplay | null} */
      findLandDisplay: (displayKey) => displays.get(displayKey) ?? null,
    };
  };

  g.KonjakuDisplayKeys = { DISPLAY_KEYS, LAND_DISPLAYS, createDisplayTable, ...createDisplayTable(DISPLAY_KEYS, LAND_DISPLAYS) };
})(typeof window === "undefined" ? globalThis : window);
