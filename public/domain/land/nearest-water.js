// 選んだ場所から、いちばん近い昔の水面を探す。もう読んだタイルの中だけを見る。計算だけで、通信も画面も持たない。
//
//   findNearestWater(point, area, isWater)  → { px, x, y } か、言えないときは null
//     point    { x, y }  地図の画素（タイルの番号 × 256）
//     area     { x0, y0, x1, y1, tiles, hasUnread }  読んだタイルの番号（端を含む）。
//              tiles は "x,y" → 画素ごとの区分（verify.js の swaleImage の 区分）。資料に無いタイルは、入れない
//     isWater  区分の番号を渡すと、水面なら真
//     x, y     見つけた画素の真ん中。point と同じ数え方
//
// null は「無い」ではない。次のどれかで、いちばん近いと言えない。
//   読んだ中に水面が無い。読めなかったタイルがある。見つけた所より近くに、まだ読んでいない所がある。
//
// 環境: <script src="./domain/land/nearest-water.js"></script> → globalThis.KonjakuOldWater
(function (g) {
  "use strict";

  const TILE = 256;
  const findNearestWater = (point, { x0, y0, x1, y1, tiles, hasUnread }, isWater) => {
    if (hasUnread) return null;
    const edge = Math.min(point.x - x0 * TILE, (x1 + 1) * TILE - point.x, point.y - y0 * TILE, (y1 + 1) * TILE - point.y);
    if (!(edge > 0)) return null;
    const waterTable = Array.from({ length: 256 }, (_, i) => !!isWater(i));   // 画素ごとに名を引かない
    let nearest = edge * edge, found = null;
    for (const [key, classes] of tiles) {
      const [tx, ty] = key.split(",").map(Number);
      for (let i = 0; i < classes.length; i++) {
        if (!waterTable[classes[i]]) continue;
        const x = tx * TILE + i % TILE + .5, y = ty * TILE + Math.floor(i / TILE) + .5, d = (x - point.x) ** 2 + (y - point.y) ** 2;
        if (d <= nearest) { nearest = d; found = { x, y }; }
      }
    }
    return found && { px: Math.sqrt(nearest), ...found };
  };

  g.KonjakuOldWater = { findNearestWater };
})(typeof window === "undefined" ? globalThis : window);
