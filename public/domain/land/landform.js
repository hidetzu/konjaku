// 国土地理院の地形の区分。36 種。1 行が 1 区分。
//   name は国土地理院の区分名。引く鍵にだけ使い、返さない。綴りと、番号 → 区分名は、配っている区分の表が正本。
//   見せ方をまとめるときは、その行に displayKey（今昔キー）を足す。書かなければ key と同じ。まとめた行どうしは landType と namesPast をそろえる。
//   国土地理院の区分名は、今昔キーから引かない。まとめたとき、出典に無い名を国土地理院の名として出してしまう。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuLandform

/**
 * @typedef {"terrace" | "fan" | "sand" | "mountain" | "low" | "water" | "past-water"} LandType  色の名（CSS の --land-…）と同じ字
 * @typedef {{ readonly landType: LandType, readonly namesPast: boolean }} LandDisplay  namesPast は、区分の名そのものが昔の姿を名指すか
 * @typedef {{ readonly key: string, readonly displayKey: string }} Landform  key は資料キー、displayKey は今昔キー
 */

// 詳しい地図の「台地･段丘」と、広い地図の「台地・段丘」は、点の字だけが違う別の区分。
// cutLand（前は斜面）と leveledFarmland（前は山）は、何になったかを言う名なので、namesPast にしない
const LANDFORMS = [
  { name: "山地斜面等", key: "mountainSlope", landType: "mountain", namesPast: false },
  { name: "崖･段丘崖", key: "escarpment", landType: "mountain", namesPast: false },
  { name: "地すべり地形", key: "landslide", landType: "mountain", namesPast: false },
  { name: "台地･段丘", key: "terrace", landType: "terrace", namesPast: false },
  { name: "山麓堆積地形", key: "footslopeDeposit", landType: "fan", namesPast: false },
  { name: "扇状地", key: "alluvialFan", landType: "fan", namesPast: false },
  { name: "自然堤防", key: "naturalLevee", landType: "sand", namesPast: false },
  { name: "天井川等", key: "raisedBedRiver", landType: "sand", namesPast: false },
  { name: "砂州・砂丘", key: "sandBarAndDune", landType: "sand", namesPast: false },
  { name: "凹地・浅い谷", key: "shallowDepression", landType: "low", namesPast: false },
  { name: "氾濫平野・海岸平野", key: "floodAndCoastalPlain", landType: "low", namesPast: false },
  { name: "後背低地･湿地", key: "backswamp", landType: "low", namesPast: false },
  { name: "旧河道", key: "formerRiverChannel", landType: "past-water", namesPast: true },
  { name: "落堀", key: "scourHole", landType: "past-water", namesPast: false },
  { name: "河川敷･浜", key: "riverbedAndBeach", landType: "water", namesPast: false },
  { name: "水部", key: "waterBody", landType: "water", namesPast: false },
  { name: "旧水部", key: "formerWater", landType: "past-water", namesPast: true },
  { name: "切土地", key: "cutLand", landType: "low", namesPast: false },
  { name: "農耕平坦化地", key: "leveledFarmland", landType: "low", namesPast: false },
  { name: "干拓地", key: "polder", landType: "past-water", namesPast: true },
  { name: "盛土地･埋立地", key: "filledLand", landType: "low", namesPast: false },
  { name: "改変工事中", key: "underConstruction", landType: "low", namesPast: false },
  { name: "山地", key: "mountain", landType: "mountain", namesPast: false },
  { name: "残丘状地形", key: "residualHill", landType: "mountain", namesPast: false },
  { name: "カルスト地形", key: "karst", landType: "mountain", namesPast: false },
  { name: "丘陵・小起伏地", key: "lowReliefHill", landType: "mountain", namesPast: false },
  { name: "火山地形（明瞭）", key: "distinctVolcanicLandform", landType: "mountain", namesPast: false },
  { name: "火山地形（やや不明瞭）", key: "indistinctVolcanicLandform", landType: "mountain", namesPast: false },
  { name: "火山性丘陵", key: "volcanicHill", landType: "mountain", namesPast: false },
  { name: "火山麓地形", key: "volcanicFootslope", landType: "fan", namesPast: false },
  { name: "台地・段丘", key: "coarseMapTerrace", landType: "terrace", namesPast: false },
  { name: "低地", key: "lowland", landType: "low", namesPast: false },
  { name: "砂丘", key: "sandDune", landType: "sand", namesPast: false },
  { name: "湖", key: "lake", landType: "water", namesPast: false },
  { name: "山地・丘陵", key: "mountainAndHill", landType: "mountain", namesPast: false },
  { name: "火山地形", key: "volcanicLandform", landType: "mountain", namesPast: false },
];

/**
 * 土地の種類の色（「成り立ち」の塗り）。危ない所と読まれないように、赤は使わない。
 *   地図の上では、薄めて重ねる。薄まった色で、明るい画面・暗い画面・色の見え方の違う人のどれでも見分けられる組。
 * @type {Readonly<Record<LandType, string>>}
 */
const LAND_COLORS = Object.freeze({
  terrace: "#df830a",
  fan: "#f8ec4a",
  sand: "#f4c4a8",
  mountain: "#693b01",
  low: "#5f9458",
  water: "#1f5f8f",   // いまも水
  "past-water": "#7fc4e8",   // 昔は水
});
const landTypes = new Map(LANDFORMS.map(({ key, landType }) => [key, landType]));
/** 資料キーから、土地の種類。知らないキーは null。 @returns {LandType | null} */
const findLandType = (key) => landTypes.get(key) ?? null;
/** 資料キーから、塗る色。知らないキーは null。 @returns {string | null} */
const findLandformColor = (key) => LAND_COLORS[findLandType(key)] ?? null;

/** 区分の行を渡して、引く口を作る。知らない名・番号・キーは null。 */
const createLandformFinder = (rows) => {
  const landforms = new Map(), displays = new Map();
  for (const { name, key, displayKey = key, landType, namesPast } of rows) {
    landforms.set(name, Object.freeze({ key, displayKey }));
    displays.set(displayKey, Object.freeze({ landType, namesPast }));
  }
  /** 区分名から。 @returns {Landform | null} */
  const findLandform = (name) => landforms.get(name) ?? null;
  /** 今昔キーから、見せ方。 @returns {LandDisplay | null} */
  const findLandDisplay = (displayKey) => displays.get(displayKey) ?? null;
  /** namesByCode は、配っている区分の表の codes。返りは、番号から Landform を引く関数。 */
  const createLandformTable = (namesByCode) => {
    const names = new Map(Object.entries(namesByCode));
    return (code) => findLandform(names.get(String(code ?? "")));
  };
  return { findLandform, findLandDisplay, createLandformTable };
};

const { findLandform, findLandDisplay, createLandformTable } = createLandformFinder(LANDFORMS);
export { LANDFORMS, LAND_COLORS, findLandType, findLandformColor, createLandformFinder, findLandform, findLandDisplay, createLandformTable };
globalThis.KonjakuLandform = { LANDFORMS, LAND_COLORS, findLandType, findLandformColor, createLandformFinder, findLandform, findLandDisplay, createLandformTable };   // まだ import していない側のための橋
