// 「近く」の検査の、土地の材料。選んだ場所から見て、何が・どちらへ・何 m に在るかだけを書く。町の名も座標も書かない。
//   書かない物は、近くに 1 つも無い。写真と明治期の地図は、いつも在る（無いと、下の帯の席が減って、押しを受けない間ができる）。
import { ALL_READ, LAND_COVER, LANDFORM, createPlace } from "./land.mjs";
import { metersPerPixel, shiftPlace } from "../../map-math.mjs";

// 選んだ場所。きりのよい数にしただけで、町を写した物ではない。
//   ただ、散歩道は、本物の道の範囲の近くでしか読まれない。番号を置けるように、その中に在る
const CHOSEN = { lat: 35.68, lon: 139.8 };
export const CHOSEN_PATH = `/?ll=${CHOSEN.lat},${CHOSEN.lon}`;
// 境目の両側は、区分の字が短い「旧水部」と「水部」にする。境目の行には両側の字が並ぶ。
//   長い組（「台地･段丘」など）に替えると、字の大きい画面で行が折り返して板より高くなり、行がボタンの上に出るのを見る検査が、画面が正しくても落ちる
const WATER = 10901;
/** 地図の上の px が、何 m か。 */
export const toMeters = (px) => px * metersPerPixel(CHOSEN.lat, 16);
export const UNREAD = { error: "noConnection" };

/** 選んだ場所から { east, north } m の所。 */
export const pointAt = ({ east = 0, north = 0 }) => { const [lon, lat] = shiftPlace(CHOSEN.lon, CHOSEN.lat, east, north); return { lon, lat }; };

/**
 * landform は、選んだ場所の地形。"absent" なら、詳しい地図だけが無く、粗い地図には在る。borderEast と borderNorth は、土地の境目まで東か北へ何 m か（書けるのは、どちらか）。
 *   monuments（災害の碑）と numbers（散歩道の番号。1 から順。2 つ以上）は、{ east, north } の並び。西と南は、負の数
 */
export const createNearLand = ({ landform = LANDFORM.formerWater, borderEast, borderNorth, monuments = [], numbers = [] } = {}) => ({
  places: [createPlace("選んだ場所", `${CHOSEN.lat},${CHOSEN.lon}`, { ...ALL_READ, landform, coarseLandform: landform === "absent" ? LANDFORM.coarseTerrace : landform, artificialLandform: landform === UNREAD ? UNREAD : "absent", landCover: LAND_COVER.paddy,   // くわしく画面へ移る検査が在るので、そこで読む物も書いておく
    eastSide: borderEast && { from: borderEast, landform: WATER }, northSide: borderNorth && { from: borderNorth, landform: WATER } })],
  monuments: monuments.map((at, i) => ({ id: `monument-${i + 1}`, name: `碑 ${i + 1}`, point: pointAt(at), disasterName: "洪水", disasterKind: "洪水", builtYear: null })),
  walks: { note: "出典", walks: numbers.length ? [{ id: "walk", name: "散歩道", landmarks: numbers.map((at, i) => ({ id: `number-${i + 1}`, number: i + 1, name: `目印 ${i + 1}`, point: pointAt(at) })) }] : [] },
  townName: "偽物町",
});
