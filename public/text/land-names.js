// 区分の名と、資料キーを引き合う。地形の名は domain/land/landform.js の表に在り、明治期の 14 の名はここに持つ。
//   同じ 14 の名は、まだ domain/land/land-cover-classes.js にも在る。同じであることは検査が見る。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuLandNames

import * as KonjakuLandCover from "../domain/land/land-cover.js";
import * as KonjakuLandform from "../domain/land/landform.js";

const LAND_COVER_NAMES = {
  sandAndGravel: "砂礫地",
  muddyGround: "泥地",
  peatland: "泥炭地",
  wetland: "湿地",
  tidalFlatAndBeach: "干潟・砂浜",
  openWater: "河川・湖沼・海面",
  paddy: "田",
  deepPaddy: "深田",
  saltField: "塩田",
  grassland: "草地",
  uncultivatedLand: "荒地",
  reedBed: "ヨシ",
  thatchGrass: "茅",
  levee: "堤防",
};
const landformNames = new Map(KonjakuLandform.LANDFORMS.map(({ key, name }) => [key, name]));
const landCovers = new Map(KonjakuLandCover.LAND_COVERS.map(({ landCover }) => [LAND_COVER_NAMES[landCover.key], landCover]));

/** 資料キーから、国土地理院の地形の区分名。知らないキーは null。 */
const findLandformName = (key) => landformNames.get(key) ?? null;
/** 資料キーから、明治期の区分名。知らないキーは null。 */
const findLandCoverName = (key) => Object.hasOwn(LAND_COVER_NAMES, key) ? LAND_COVER_NAMES[key] : null;
/** 明治期の区分名から LandCover。知らない名は null。 */
const findLandCoverByName = (name) => landCovers.get(name) ?? null;

export { findLandformName, findLandCoverName, findLandCoverByName };
globalThis.KonjakuLandNames = { findLandformName, findLandCoverName, findLandCoverByName };   // globalThis から引いている側（検査）のための橋
