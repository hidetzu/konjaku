// マウスの下に何が在るかと、その名をどこに出すか。計算だけ。画面にも、通信にも触らない。
//
//   boundsOf(geometry)                      形を囲む四角 { west, south, east, north }
//   shapeNameAt(point, paintedShapes)    paintedShapes は [{ name, geometry, bounds }]。塗った順。いちばん上の色の区分の名。無ければ ""
//     マウスが動くたびに呼ぶので、四角の外に在る形は、縁をたどらない。bounds は、呼ぶ側が 1 度だけ求めて持つ
//   pixelNameAt(x, y, tiles, names)  x・y は地図の画素。tiles は Map（"x,y" → 画素ごとの番号 256×256。nearest-water.js と同じ物）。番号は 1 から、names の順
//     どちらも、もう読んで塗ったものだけを見る。読めていない所も "" で、「無い」とは言わない
//   placeHint({ point, gap, width, height, bounds, obstacles })  名を出す箱の左上 { x, y }
//     印のすぐ上、下、右、左の順に、bounds に収まり、obstacles（{ 左, 右, 上, 下 } の並び）に掛からない所
//
// 環境: classic script。<script src="./map/hint.js"></script> → globalThis.KonjakuHint
(function (g) {
  "use strict";

  const boundsOf = (geometry) => {
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    for (const [outline = []] of g.KonjakuGeo.polygons(geometry)) for (const [lon, lat] of outline) {
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
    return { west, south, east, north };
  };

  const shapeNameAt = (point, paintedShapes) =>
    paintedShapes.findLast(({ geometry, bounds: b }) => point.lon >= b.west && point.lon <= b.east && point.lat >= b.south && point.lat <= b.north
      && g.KonjakuGeo.isInsidePolygon(point, geometry))?.name ?? "";

  const pixelNameAt = (x, y, tiles, names) => {
    const tileX = Math.floor(x / 256), tileY = Math.floor(y / 256);
    const classNumber = tiles.get(`${tileX},${tileY}`)?.[Math.floor(y - tileY * 256) * 256 + Math.floor(x - tileX * 256)];
    return names[classNumber - 1] ?? "";
  };

  const EDGE = 4;
  const clamp = (value, size, total) => Math.max(EDGE, Math.min(total - size - EDGE, value));
  const placeHint = ({ point, gap, width, height, bounds, obstacles = [] }) => {
    const left = clamp(point.x - width / 2, width, bounds.width), top = clamp(point.y - height / 2, height, bounds.height);
    const candidates = [{ x: left, y: point.y - gap - height }, { x: left, y: point.y + gap }, { x: point.x + gap, y: top }, { x: point.x - gap - width, y: top }]
      .filter(({ x, y }) => x >= 0 && y >= 0 && x + width <= bounds.width && y + height <= bounds.height);
    const isFree = ({ x, y }) => !obstacles.some((o) => o.left < x + width && x < o.right && o.top < y + height && y < o.bottom);
    return candidates.find(isFree) ?? candidates[0] ?? { x: left, y: clamp(point.y - gap - height, height, bounds.height) };
  };

  g.KonjakuHint = { boundsOf, shapeNameAt, pixelNameAt, placeHint };
})(typeof window === "undefined" ? globalThis : window);
