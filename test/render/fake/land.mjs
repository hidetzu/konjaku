// 作り物の土地の書き方。検査は、外から来る番号・色・「無い」・取れなかったわけだけを書く。答え・見出しは書かない（それを作る所は、本物が動く）。
//   書き間違いは、画面に渡す前に、ここで落とす。渡したあとでは、画面が「読めない」と描いて、消してしまう。
//   番号の表・色の凡例・わけの名は、確かめるためだけに本物から借りる。本物で起きない組は、書けない。
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { ERROR_CODE } from "../../../public/domain/error-code.js";
import { LEGEND, UNKNOWN_COLOR, classifyPixel } from "../../../public/domain/land/land-cover.js";
import { createBoundsAround } from "../../../public/domain/point/bounds.js";

// 国土地理院の番号と色。手で書く。計算の部品から作ると、そこの間違いに気づけない
export const LANDFORM = { terrace: 10301, floodPlain: 10701, formerWater: 10904, filledLand: 11004, coarseTerrace: 41 };
export const LAND_COVER = { muddyGround: [254, 200, 200], openWater: [147, 200, 254], paddy: [251, 247, 176], levee: [144, 73, 11] };
// どの取得先も、読めて、値が在る土地。くわしく画面は、これを全部読む。検査は、見たい所だけを書き替える
export const ALL_READ = { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater, photos: "ok", elevation: 2.4,
  soil: { microLandform: "埋立地", amplification: 2.05 }, forecast: [["lower5", .9], ["upper5", .5], ["lower6", .2], ["upper6", .05]].map(([intensity, probability]) => ({ intensity, probability })) };
const ERAS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"];
const { codes: CODES } = JSON.parse(readFileSync(new URL("../../../public/data/landform.json", import.meta.url), "utf8"));

const fail = (where, why) => { throw new Error(`作り物の土地: ${where}: ${why}`); };
const show = (value) => (JSON.stringify(value) ?? String(value)).slice(0, 200);
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isShaped = (value, checks) => isRecord(value) && Object.keys(value).length === Object.keys(checks).length && Object.entries(checks).every(([key, isRight]) => Object.hasOwn(value, key) && isRight(value[key]));
const isText = (value) => typeof value === "string", isName = (value) => isText(value) && value.trim() !== "", isNumber = (value) => Number.isFinite(value), orNull = (isRight) => (value) => value === null || isRight(value);
const isPoint = (value) => isShaped(value, { lon: isNumber, lat: isNumber }), isListOf = (isRight) => (value) => Array.isArray(value) && value.every(isRight);

// わけごとの、返事の番号。時間切れと、つながらないのは、番号が来ないか、来てから途中で切れたとき
const STATUS = {
  [ERROR_CODE.serverError]: (status) => status >= 500 && status <= 599,
  [ERROR_CODE.tooManyRequests]: (status) => status === 429,
  [ERROR_CODE.refused]: (status) => status >= 400 && status < 500 && status !== 404 && status !== 429,
  [ERROR_CODE.badResponse]: (status) => status === 200 || status === 404,
  [ERROR_CODE.timeout]: (status) => status === 200,
  [ERROR_CODE.noConnection]: (status) => status === 200,
};
/** 読めないわけの名か。「無い」は、わけでなく "absent" と書く。 */
export const checkError = (where, error) => { if (!Object.hasOwn(STATUS, error)) fail(where, `知らないわけの名 ${show(error)}（在るのは ${Object.keys(STATUS).join("・")}）`); };

// 欄ごとに、書ける物。empties は、その口の約束に在る、区分が無いわけ。isTile は、1 枚の地図で届く物
const isCode = (code) => Number.isInteger(code) && code > 0, isColor = (color) => Array.isArray(color) && color.length === 3 && color.every((part) => Number.isInteger(part) && part >= 0 && part <= 255);
const landform = { isRight: (code) => isCode(code) && Object.hasOwn(CODES, code), isUnknown: (code) => isCode(code) && !Object.hasOwn(CODES, code), empties: ["noClass"], isTile: true, say: "番号の表に在る番号" };
const INTENSITIES = ["lower5", "upper5", "lower6", "upper6"];
const FIELDS = {
  landform, coarseLandform: landform, artificialLandform: landform,
  landCover: { isRight: (color) => isColor(color) && LEGEND.some(({ color: { red, green, blue } }) => isDeepStrictEqual([red, green, blue], color)), isUnknown: (color) => isColor(color) && classifyPixel([...color, 255]) === UNKNOWN_COLOR, empties: ["noClass"], isTile: true, say: "凡例に在る色 [赤, 緑, 青]" },
  photos: { isRight: (value) => value === "ok", empties: ["blank"], isTile: true, say: '"ok"' },
  elevation: { isRight: isNumber, empties: ["noValue"], isTile: true, say: "高さ（m）" },
  soil: { isRight: (value) => isShaped(value, { microLandform: orNull(isName), amplification: orNull(isNumber) }) && (value.microLandform !== null || value.amplification !== null), say: "{ microLandform, amplification }" },
  forecast: { isRight: (value) => isListOf((one) => isShaped(one, { intensity: isText, probability: (part) => isNumber(part) && part >= 0 && part <= 1 }))(value) && value.map(({ intensity }) => intensity).join() === INTENSITIES.join(), say: "{ intensity, probability } の 4 段" },
  town: { isRight: (height) => isNumber(height) && height > 0, isTile: true, say: "建物の高さ（m）" },   // 書かなければ、どこにも無い
};
const isUnread = (value) => isRecord(value) && Object.hasOwn(value, "error");
const checkUnread = (where, value) => {
  const { error, status, ...rest } = value;
  checkError(where, error);
  if (Object.keys(rest).length) fail(where, `知らない欄 ${Object.keys(rest).join("・")}`);
  if ("status" in value && !STATUS[error](status)) fail(where, `${error} に、番号 ${show(status)} は付かない`);
};
const checkValue = (where, name, value) => {
  const { isRight, isUnknown, empties = [], say } = FIELDS[name];
  if (value === "absent" || isRight(value)) return;
  if (isUnread(value)) { checkUnread(where, value); return; }
  if (isShaped(value, { empty: (empty) => empties.includes(empty) }) || (isUnknown && isShaped(value, { unknown: isUnknown }))) return;
  fail(where, `書けない値 ${show(value)}（書けるのは、${say}・"absent"・{ error }${empties.map((empty) => `・{ empty: "${empty}" }`).join("")}${isUnknown ? "・表に無い物は { unknown }" : ""}）`);
};
// 書いていない年代を「在る」にしない。前に、絵を差し替える道具が、写真の無い年代まで「在る」にして、年代の数が 1 から 7 に替わった。検査は緑のままだった
const toEras = (where, photos) => {
  const isEach = isRecord(photos) && !["error", "empty"].some((key) => Object.hasOwn(photos, key));
  if (isEach) for (const key of Object.keys(photos)) if (key !== "rest" && !ERAS.includes(key)) fail(where, `知らない年代 ${key}`);
  return Object.fromEntries(ERAS.map((era) => [era, isEach ? (Object.hasOwn(photos, era) ? photos[era] : photos.rest) : photos]));
};
const checkFields = (where, fields) => Object.fromEntries(Object.entries(fields).map(([name, value]) => {
  if (!Object.hasOwn(FIELDS, name)) fail(where, `知らない欄 ${name}（在るのは ${Object.keys(FIELDS).join("・")}）`);
  if (name !== "photos") { checkValue(`${where} の ${name}`, name, value); return [name, value]; }
  const eras = toEras(`${where} の photos`, value);
  for (const [era, one] of Object.entries(eras)) checkValue(`${where} の ${era} 年の写真`, name, one);
  return [name, eras];
}));

const freeze = (value) => { if (typeof value === "object" && value !== null && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
const made = new WeakSet(), keep = (place) => { made.add(freeze(place)); return place; };

/**
 * 1 つの土地。at は "緯度,経度"。真ん中から四方へ reach（m）まで、同じ土地が続く。
 *   値の書き方は 5 つ。番号か色（読めた）／ "absent"（無い）／ { error: "timeout" }（読めない）／ { empty: "noClass" }（在るが、区分が無い）／ { unknown: 99999 }（表に無い番号か色）
 *   photos は、全部の年代に同じ 1 つか、年代ごと（書かない年代は rest）
 *   eastSide・northSide は、東か北へ from（m）行った先だけ替わる物。境目と、色の意味が 2 つ以上並ぶ形に使う。書けるのは、どちらか 1 つ。
 *     地図は 1 枚ずつ届くので、「無い」と「読めない」は、1 枚の途中では替わらない。片側だけには書けない
 */
export const createPlace = (name, at, { reach = 3000, eastSide, northSide, ...land }) => {
  if (!isName(name)) fail(show(name), "名が無い");
  const [lat, lon, ...rest] = String(at).split(",").map((part) => (part.trim() ? Number(part) : NaN));
  const whole = isNumber(reach) && reach > 0 && !rest.length && createBoundsAround({ lon, lat }, { eastWest: reach, northSouth: reach });
  if (!whole) fail(name, `場所が "緯度,経度" でないか、reach が長さでない: ${at}・${reach}`);
  const near = { name, bounds: whole, ...checkFields(name, land) };
  if (eastSide === undefined && northSide === undefined) return [keep(near)];
  if (eastSide !== undefined && northSide !== undefined) fail(name, "eastSide と northSide の両方は書けない");
  const isEast = eastSide !== undefined, side = isEast ? eastSide : northSide, key = isEast ? "eastSide" : "northSide", beyondName = `${name}の${isEast ? "東" : "北"}`;
  if (!isRecord(side)) fail(name, `${key} の形が違う`);
  const { from, ...changed } = side, { northWest, southEast } = whole;
  if (!isNumber(from) || from <= 0 || from >= reach) fail(name, `${key} の from は、0 より大きく reach より小さい長さ: ${show(from)}`);
  const beyond = checkFields(beyondName, changed), isWhole = (value) => value === "absent" || isUnread(value);
  for (const [field, value] of Object.entries(beyond)) {
    if (!FIELDS[field].isTile) continue;
    const pairs = field === "photos" ? Object.keys(value).map((era) => [value[era], near.photos?.[era]]).filter(([to, before]) => !isDeepStrictEqual(to, before)) : [[value, near[field]]];
    if (pairs.flat().some(isWhole)) fail(beyondName, `${field} は、1 枚の途中で「無い」や「読めない」に替わらない`);
  }
  const line = createBoundsAround({ lon, lat }, { eastWest: from, northSouth: from }), east = line.southEast.lon, north = line.northWest.lat;
  const [own, far] = isEast
    ? [{ northWest, southEast: { lon: east, lat: southEast.lat } }, { northWest: { lon: east, lat: northWest.lat }, southEast }]
    : [{ northWest: { lon: northWest.lon, lat: north }, southEast }, { northWest, southEast: { lon: southEast.lon, lat: north } }];
  return [keep({ ...near, bounds: own }), keep({ ...near, name: beyondName, ...beyond, bounds: far })];
};

const isMonument = (value) => isShaped(value, { id: isName, point: isPoint, name: isName, disasterKind: isText, disasterName: isText, builtYear: orNull(Number.isInteger) });
const isLandmark = (value, i) => isShaped(value, { id: isName, number: (number) => number === i + 1, name: isName, point: isPoint });
const isWalk = (value) => isShaped(value, { id: isName, name: isName, landmarks: (landmarks) => isListOf(isLandmark)(landmarks) && landmarks.length >= 2 });
const PLACE_TYPES = ["address", "transport", "facility", "nature", "block", "other"];
const isAddress = (value) => isShaped(value, { title: isName, type: (type) => PLACE_TYPES.includes(type), cityCode: isText, point: isPoint });
// 碑・散歩道・住所検索に「無い」は無い。1 つも無い並びは、近くに無い場面を書くために許す
const checkList = (where, value, isRight, say) => { if (isUnread(value)) checkUnread(where, value); else if (!isRight(value)) fail(where, `形が違う。書けるのは、${say} か { error }: ${show(value)}`); };

/** 検査 1 件に渡す物の全部。{ places, monuments, walks, addresses }。places は createPlace の返りの並び。ほかの 3 つは、使う検査だけが書く。 */
export const createLand = (given) => {
  if (!isRecord(given)) fail("検査", "土地を渡していない");
  const { places, monuments, walks, addresses, savedPlaces, ...rest } = given;
  if (Object.keys(rest).length) fail("検査", `知らない欄 ${Object.keys(rest).join("・")}（在るのは places・monuments・walks・addresses・savedPlaces）`);
  if (!Array.isArray(places)) fail("検査", "places が、土地の並びでない");
  for (const place of places.flat()) if (!made.has(place)) fail("検査", `places に、createPlace で作っていない物が在る: ${show(place)}`);
  if ("monuments" in given) checkList("碑", monuments, isListOf(isMonument), "{ id, point, name, disasterKind, disasterName, builtYear } の並び");
  if ("walks" in given) checkList("散歩道", walks, (value) => isShaped(value, { walks: isListOf(isWalk), note: isName }), "{ walks: [{ id, name, landmarks: [{ id, number, name, point }] }], note }");
  if ("addresses" in given) {
    if (!isRecord(addresses)) fail("住所検索", "検索の字ごとの形でない");
    for (const [query, value] of Object.entries(addresses)) checkList(`住所検索「${query}」`, value, isListOf(isAddress), "{ title, type, cityCode, point } の並び");
  }
  if ("savedPlaces" in given && !isListOf((value) => isRecord(value) && [value.lat, value.lon, value.at].every(isNumber))(savedPlaces)) fail("控え", "{ lat, lon, at, … } の並びでない");
  return freeze({ ...given, places: places.flat() });
};
