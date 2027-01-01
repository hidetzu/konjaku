// 散歩道の近くで重ねる、土地の高さ。段の境を引き、1 枚を読んで段に分け、枚ごとの状態をまとめる。
//
// 環境: ブラウザと Node。import で読む

import { HEIGHT_BOUNDARIES, combineHeightStates, toHeightLevels } from "../../domain/land/elevation.js";

/** @param {import("../../domain/land/land-repository.js").ElevationRepository} elevation */
const createHeightSource = (elevation) => ({
  /** 段の境。決めていない散歩道と、散歩道が無い所は null。 @param {string | undefined} walkId */
  findBoundaries: (walkId) => HEIGHT_BOUNDARIES[walkId] ?? null,
  /** 1 枚を読んで、段に分ける。無いか読めなければ、levels は null。bounds は、1 枚だけに掛かる範囲。 */
  async readLevels({ bounds, zoom }, boundaries) {
    let map = null;
    await elevation.readWithin(bounds, { zoom, onMap: (found) => { map = found; } });
    return { state: map.state, levels: map.value && toHeightLevels(map.value.heights, boundaries) };
  },
  combineStates: combineHeightStates,
});

export { createHeightSource };
