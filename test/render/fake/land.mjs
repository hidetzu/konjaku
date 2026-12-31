// 作り物の土地の書き方。検査は、外から来る番号・色・「無い」・取れなかったわけだけを書く。答え・見出しは書かない（それを作る所は、本物が動く）。
import { createBoundsAround } from "../../../public/domain/point/bounds.js";

// 国土地理院の番号と色。手で書く。計算の部品から作ると、そこの間違いに気づけない
export const LANDFORM = { terrace: 10301, floodPlain: 10701, formerWater: 10904, filledLand: 11004, coarseTerrace: 41 };
export const LAND_COVER = { muddyGround: [254, 200, 200], openWater: [147, 200, 254], paddy: [251, 247, 176] };
const ERAS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"];

/**
 * 1 つの土地。at は "緯度,経度"。真ん中から四方へ reach（m）まで、同じ土地が続く。
 *   値の書き方は 4 つ。番号か色（読めた）／ "absent"（無い）／ { error: "timeout" }（読めない）／ { empty: "noClass" }（在るが、区分が無い）
 *   photos は、全部の年代に同じ 1 つか、年代ごと（書かない年代は rest）
 *   eastSide は、東へ from（m）行った先だけ替わる物。境目と、色の意味が 2 つ以上並ぶ形に使う
 */
export const createPlace = (name, at, { reach = 3000, photos, eastSide, ...land }) => {
  const [lat, lon] = at.split(",").map(Number), whole = createBoundsAround({ lon, lat }, { eastWest: reach, northSouth: reach });
  if (!whole) throw new Error(`作り物の土地「${name}」の場所が、緯度,経度でない: ${at}`);
  const isEach = typeof photos === "object" && !photos.error && !photos.empty;
  const west = { name, bounds: whole, ...land, photos: photos && Object.fromEntries(ERAS.map((era) => [era, isEach ? photos[era] ?? photos.rest : photos])) };
  if (!eastSide) return [west];
  const { from, ...changed } = eastSide, { northWest, southEast } = whole;
  const line = createBoundsAround({ lon, lat }, { eastWest: from, northSouth: 1 }).southEast.lon;
  return [{ ...west, bounds: { northWest, southEast: { lon: line, lat: southEast.lat } } },
    { ...west, name: `${name}の東`, ...changed, bounds: { northWest: { lon: line, lat: northWest.lat }, southEast } }];
};
