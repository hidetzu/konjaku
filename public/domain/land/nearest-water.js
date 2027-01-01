// 選んだ場所から、いちばん近い昔の水面を探す。もう読んだタイルの中だけを見る。計算だけで、通信も画面も持たない。
//
//   findNearestWater(point, area)  → { px, x, y } か、言えないときは null
//     point    { x, y }  地図の画素（タイルの番号 × 256）
//     area     { x0, y0, x1, y1, tiles, hasUnread }  読んだタイルの番号（端を含む）。
//              tiles は "x,y" → 1 枚の、区分の地図。資料に無いタイルは、入れない
//     x, y     見つけた画素の真ん中。point と同じ数え方
//
// null は「無い」ではない。次のどれかで、いちばん近いと言えない。
//   読んだ中に水面が無い。読めなかったタイルがある。見つけた所より近くに、まだ読んでいない所がある。
//
// 環境: import で読む。まだ import していない側には、globalThis.KonjakuOldWater

import { visitPixels } from "./land-cover.js";

const TILE = 256;
const findNearestWater = (point, { x0, y0, x1, y1, tiles, hasUnread }) => {
  if (hasUnread) return null;
  const edge = Math.min(point.x - x0 * TILE, (x1 + 1) * TILE - point.x, point.y - y0 * TILE, (y1 + 1) * TILE - point.y);
  if (!(edge > 0)) return null;
  let nearest = edge * edge, found = null;
  for (const [key, map] of tiles) {
    const [tx, ty] = key.split(",").map(Number);
    visitPixels(map, ({ isOpenWater }) => isOpenWater, (left, top) => {
      const x = tx * TILE + left + .5, y = ty * TILE + top + .5, d = (x - point.x) ** 2 + (y - point.y) ** 2;
      if (d <= nearest) { nearest = d; found = { x, y }; }
    });
  }
  return found && { px: Math.sqrt(nearest), ...found };
};

export { findNearestWater };
globalThis.KonjakuOldWater = { findNearestWater };   // まだ import していない側のための橋
