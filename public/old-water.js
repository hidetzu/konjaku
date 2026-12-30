// 選んだ場所から、いちばん近い昔の水面を探す。もう読んだタイルの中だけを見る。計算だけで、通信も画面も持たない。
//
//   findNearestWater(point, area, isWater)  → { px, deg } か、言えないときは null
//     point    { x, y }  地図の画素（タイルの番号 × 256）
//     area     { x0, y0, x1, y1, tiles, hasUnread }  読んだタイルの番号（端を含む）。
//              tiles は "x,y" → 画素ごとの区分（verify.js の swaleImage の 区分）。資料に無いタイルは、入れない
//     isWater  区分の番号を渡すと、水面なら真
//     deg      北が 0、東回りの度
//
// null は「無い」ではない。次のどれかで、いちばん近いと言えない。
//   読んだ中に水面が無い。読めなかったタイルがある。見つけた所より近くに、まだ読んでいない所がある。
//
// 環境: <script src="./old-water.js"></script> → globalThis.KonjakuOldWater
(function (g) {
  "use strict";

  const TILE = 256;
  const findNearestWater = (point, { x0, y0, x1, y1, tiles, hasUnread }, isWater) => {
    if (hasUnread) return null;
    const edge = Math.min(point.x - x0 * TILE, (x1 + 1) * TILE - point.x, point.y - y0 * TILE, (y1 + 1) * TILE - point.y);
    if (!(edge > 0)) return null;
    const waterTable = Array.from({ length: 256 }, (_, i) => !!isWater(i));   // 画素ごとに名を引かない
    let nearest = edge * edge, dx = null, dy = null;
    for (const [key, classes] of tiles) {
      const [tx, ty] = key.split(",").map(Number);
      for (let i = 0; i < classes.length; i++) {
        if (!waterTable[classes[i]]) continue;
        const a = tx * TILE + i % TILE + .5 - point.x, b = ty * TILE + Math.floor(i / TILE) + .5 - point.y, d = a * a + b * b;
        if (d <= nearest) { nearest = d; dx = a; dy = b; }
      }
    }
    return dx === null ? null : { px: Math.sqrt(nearest), deg: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 };
  };

  g.KonjakuOldWater = { findNearestWater };
})(typeof window === "undefined" ? globalThis : window);
