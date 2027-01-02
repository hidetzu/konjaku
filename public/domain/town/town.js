// いまの街の建物。選んだ場所のまわりに見せる範囲と、読んだ枚をまとめた街を決める。
//   どこの町かは見ない。資料が無いことと、建物が無いことと、読めないことを分ける。
//
// 環境: ブラウザと Node。import で読む。

import { summarizeReads } from "../answer.js";
import { containsPoint, createBounds, createBoundsAround } from "../point/bounds.js";
import { position, tileWidthM } from "../point/geo.js";

/**
 * @typedef {import("../point/point.js").Point} Point
 * @typedef {import("../point/bounds.js").Bounds} Bounds
 *
 * @typedef {{ height: number, rings: Point[][] }} Building  高さ（m）と、底の形。rings の始めが外の縁、残りは穴。始めの点は、終わりに繰り返さない
 * @typedef {{ name: string, provider: string, year: number, pageUrl: string }} TownSource  出典。資料の名、提供元、年度、資料の頁
 * @typedef {{ bounds: Bounds, buildings: Building[], sources: TownSource[] }} TownMap  1 枚。建物が 1 つも無くても ok
 *   枚をまたぐ建物は、底の真ん中が在る 1 枚にだけ入る。底が bounds の外へ出ることがある
 *
 * @typedef {object} TownRepository  建物の資料を読む口の約束
 * @property {(point: Point) => Promise<import("../answer.js").Answer<TownSource[]>>} findAt  その場所に、建物の資料が在るか。建物は読まない
 *   absent: 資料が無い ／ unreachable: 在るかどうかも分からない。わけは errorCode
 * @property {(bounds: Bounds, options: { signal?: AbortSignal, onMap: (map: import("../answer.js").Answer<TownMap>) => void }) => Promise<{ state: "ok" | "unreachable", errorCode: import("../error-code.js").ErrorCode | null }>} readWithin
 *   範囲に掛かる枚。並べて頼み、届いた順に渡す。資料の無い枚は、頼まずに absent で渡す
 *   返りが unreachable のときは、どこに在るかを読めず、1 枚も頼んでいない
 */

// 選んだ場所から、東西南北へ何 m まで見せるか
const REACH_M = 450;

/** 選んだ場所のまわりの、街を見せる範囲。 */
const findTownBounds = (point) => createBoundsAround(point, { eastWest: REACH_M, northSouth: REACH_M });

const middleOf = ([outline]) => {
  const lons = outline.map(({ lon }) => lon), lats = outline.map(({ lat }) => lat);
  return { lon: (Math.min(...lons) + Math.max(...lons)) / 2, lat: (Math.min(...lats) + Math.max(...lats)) / 2 };
};
const overlapOf = (a, b) => createBounds(
  { lon: Math.max(a.northWest.lon, b.northWest.lon), lat: Math.min(a.northWest.lat, b.northWest.lat) },
  { lon: Math.min(a.southEast.lon, b.southEast.lon), lat: Math.max(a.southEast.lat, b.southEast.lat) });

/**
 * 読んだ枚を、1 つの街にまとめる。
 * @param {import("../answer.js").Answer<TownMap>[]} maps
 * @param {Bounds} bounds  見せる範囲
 * @returns {{ state: "ok" | "empty" | "partial" | "absent" | "unreachable", errorCode: import("../error-code.js").ErrorCode | null, hasGap: boolean, buildings: Building[], areas: Bounds[], sources: TownSource[] } | null}
 *   empty: 在る資料は全部読めて、建物が 1 つも無い ／ hasGap: 範囲の一部に、資料が無い。empty と一緒に立つことも在り、そのときは「建物が無い」と言い切れない
 *   areas: 読めた枚の範囲。この外は、建物が無いのではなく、分からない。地面も見せない
 *   1 枚も渡さなければ null
 */
const collectTown = (maps, bounds) => {
  const summary = summarizeReads(maps);
  if (!summary) return null;
  const read = maps.flatMap(({ value }) => value ?? []);
  const buildings = read.flatMap((map) => map.buildings).filter(({ rings }) => containsPoint(bounds, middleOf(rings)));
  return {
    state: summary.state === "ok" && !buildings.length ? "empty" : summary.state, errorCode: summary.errorCode,
    hasGap: maps.some(({ state }) => state === "absent"), buildings,
    areas: read.flatMap((map) => overlapOf(map.bounds, bounds) ?? []),
    sources: [...new Map(read.flatMap((map) => map.sources).map((source) => [JSON.stringify([source.name, source.provider, source.year, source.pageUrl]), source])).values()],
  };
};

/** center から見た位置（m）。x は東、z は南が正。地図の絵と同じ図法で測るので、地面の絵とずれない。 */
const toMeters = (point, center) => {
  const from = position(center, 0), to = position(point, 0), width = tileWidthM(center.lat, 0);
  return { x: (to.x - from.x) * width, z: (to.y - from.y) * width };
};

export { findTownBounds, collectTown, toMeters };
