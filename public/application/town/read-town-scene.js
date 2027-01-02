// 立体で見せる街の材料を、1 つにそろえる。建物を先に読み、1 枚も読めなければ、明治期の地図は頼まない。字も絵も持たない。
//
// 環境: ブラウザと Node。import で読む

import { summarizeReads } from "../../domain/answer.js";
import { visitPixels } from "../../domain/land/land-cover.js";
import { pixelsWithin, position } from "../../domain/point/geo.js";
import { collectTown, findTownBounds, toMeters } from "../../domain/town/town.js";

const visitWater = (map, visit) => visitPixels(map, ({ isOpenWater }) => isOpenWater, visit);
// 見せる所（areas）の中に、水面の画素が在るか。枚は見せる範囲からはみ出すので、外の水面は数えない
const LAND_COVER_ZOOM = 16, TILE = 256;
const hasWaterIn = ({ map, bounds }, areas) => {
  const at = position(bounds.northWest, LAND_COVER_ZOOM), left = Math.round(at.x) * TILE, top = Math.round(at.y) * TILE, boxes = areas.map((area) => pixelsWithin(area, LAND_COVER_ZOOM));
  let isFound = false;
  visitWater(map, (x, y) => { isFound ||= boxes.some((box) => left + x >= box.left && left + x < box.left + box.width && top + y >= box.top && top + y < box.top + box.height); });
  return isFound;
};

/**
 * @typedef {object} TownScene
 * @property {"ok" | "partial" | "unreachable"} state  建物を読めたか。unreachable なら、ほかの欄は無い
 * @property {boolean} hasGap  一部に、建物の資料が無い
 * @property {import("../../domain/point/bounds.js").Bounds} bounds  見せる範囲
 * @property {{ left: number, top: number, width: number, height: number }} area  同じ範囲（選んだ場所からの m）
 * @property {{ height: number, rings: { x: number, z: number }[][] }[]} buildings  選んだ場所からの m
 * @property {import("../../domain/point/bounds.js").Bounds[]} areas  建物の資料を読めた所。この外は、地面も見せない
 * @property {import("../../domain/town/town.js").TownSource[]} sources
 * @property {{ state: "ok" | "partial" | "absent" | "unreachable", maps: { bounds: import("../../domain/point/bounds.js").Bounds, visitWater: (visit: (left: number, top: number) => void) => void }[] }} meiji  明治期の地図を読めたかと、水面の在る枚。visitWater は、水面の画素を 1 つずつ渡す
 *   maps は、見せる所の中に水面が在る枚だけ。ok なのに空なら、読めた所に水面の色が無い。昔に水面が無かった、ではない
 */
/**
 * @param {{ readTown: import("../../domain/town/town.js").TownRepository["readWithin"], readLandCovers: Function }} ports
 * @returns {(point: import("../../domain/point/point.js").Point) => Promise<TownScene>}
 */
const createReadTownScene = ({ readTown, readLandCovers }) => async (point) => {
  const bounds = findTownBounds(point), tiles = [], covers = [];
  const { state } = await readTown(bounds, { onMap: (tile) => tiles.push(tile) });
  const town = state === "ok" ? collectTown(tiles, bounds) : null;
  if (!town?.areas.length) return { state: "unreachable" };
  await readLandCovers(bounds, { onMap: (cover) => covers.push(cover) });
  const from = toMeters(bounds.northWest, point), to = toMeters(bounds.southEast, point);
  return {
    state: town.state === "partial" ? "partial" : "ok", hasGap: town.hasGap, bounds,
    area: { left: from.x, top: from.z, width: to.x - from.x, height: to.z - from.z },
    buildings: town.buildings.map(({ height, rings }) => ({ height, rings: rings.map((ring) => ring.map((corner) => toMeters(corner, point))) })),
    areas: town.areas, sources: town.sources,
    meiji: { state: summarizeReads(covers)?.state ?? "absent", maps: covers.flatMap(({ value }) => (value && hasWaterIn(value, town.areas) ? [{ bounds: value.bounds, visitWater: (visit) => visitWater(value.map, visit) }] : [])) },
  };
};

/** もう一度読めば、増える物が在るか。 @param {TownScene} scene */
const canReadMore = ({ state, meiji }) => state !== "ok" || ["partial", "unreachable"].includes(meiji.state);

export { createReadTownScene, canReadMore };
