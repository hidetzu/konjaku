// 位置の計算。緯度経度と地図の上の位置の行き来と、面の中か。2 点の距離と方角は、となりの部品が持つ。
//
// 地図の上の位置は、拡大の段 z でのタイルの番号で、端数まで持つ。画素で要るときは、使う側が 256 を掛ける。
// 画面・通信・字は持たない。入れた数だけで答えが決まる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGeo（距離と方角の部品が先）

import * as KonjakuDisplacement from "./displacement.js";

const x = (lon, z) => (lon + 180) / 360 * 2 ** z;
const y = (lat, z) => {
  const r = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
};
// 点でない物を渡したら例外。住所が NaN のタイルを頼むと、404 を「資料が無い」と読んでしまう。
const position = ({ lon, lat }, z) => {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new TypeError("点ではない物の位置は出せない");
  return { x: x(lon, z), y: y(lat, z) };
};

const longitude = (x, z) => x / 2 ** z * 360 - 180;
const latitude = (y, z) => {
  const n = Math.PI - 2 * Math.PI * y / 2 ** z;
  return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

// 範囲（左上 northWest と右下 southEast）に掛かるタイルの番号。西の列から、1 列ごとに北から。端が触れるだけの枚も入る。
//   緯度経度を通すと、ごくわずかに（1 枚の 10 億分の 1 より小さく）ずれる。境に重なった端が、手前の枚に落ちないように足す。
const tilesWithin = ({ northWest, southEast }, z) => {
  const numbersOf = ({ lon, lat }) => { const p = position({ lon, lat }, z); return [Math.floor(p.x + 1e-9), Math.floor(p.y + 1e-9)]; };
  const [west, north] = numbersOf(northWest), [east, south] = numbersOf(southEast), tiles = [];
  for (let x = west; x <= east; x++) for (let y = north; y <= south; y++) tiles.push({ x, y });
  return tiles;
};

// 範囲を、地図の画素で持つ。左と上は含み、右と下は含まない。
const pixelsWithin = ({ northWest, southEast }, z) => {
  const [from, to] = [northWest, southEast].map((point) => { const p = position(point, z); return { x: Math.floor(p.x * 256), y: Math.floor(p.y * 256) }; });
  return { left: from.x, top: from.y, width: to.x - from.x, height: to.y - from.y };
};
// 左上の画素の真ん中から、右下の画素の真ん中まで。この範囲で頼めば、1 画素も掛からない枚が入らない。
const pixelCenters = ({ left, top, width, height }, z) => {
  const at = (x, y) => ({ lon: longitude((x + .5) / 256, z), lat: latitude((y + .5) / 256, z) });
  return { northWest: at(left, top), southEast: at(left + width - 1, top + height - 1) };
};

// 地球の半径（m）。地図のタイルと同じもの。数は、距離の計算と同じ 1 つを使う。
const radius = KonjakuDisplacement.EARTH_RADIUS;
// タイル 1 枚が、その緯度で何 m か。
const tileWidthM = (lat, z) => 2 * Math.PI * radius * Math.cos(lat * Math.PI / 180) / 2 ** z;

// 区分の形（GeoJSON の geometry）から、面を 1 つずつ取り出す。面は環の並びで、始めが外の縁、残りは穴。
const polygons = (shape) => shape?.type === "Polygon" ? [shape.coordinates] : shape?.type === "MultiPolygon" ? shape.coordinates : [];

// 点が、区分の中に在るか。経緯度のまま解く。外の縁の中に在り、どの穴の中にも無いとき、中とする。
//   地図の答えと、境目が、同じ場所で別の区分を答えないように、ここだけで決める。
const isInsideRing = ({ lon: x, lat: y }, ring) => {
  let isInside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) isInside = !isInside;
  }
  return isInside;
};
const isInsidePolygon = (point, shape) => polygons(shape).some(([edge, ...hole]) =>
  edge !== undefined && isInsideRing(point, edge) && !hole.some((ring) => isInsideRing(point, ring)));

// 区分の、おおよその広さ。どれが広いかを決めるためだけに使う。
//   経緯度のまま計算するので実面積ではない。穴も引かない。順位が出れば足りる。
const relativeArea = (shape) => {
  let total = 0;
  for (const face of polygons(shape)) {
    const outline = face[0] ?? [];
    let doubled = 0;
    for (let i = 0; i < outline.length; i++) {
      const [x1, y1] = outline[i], [x2, y2] = outline[(i + 1) % outline.length];
      doubled += x1 * y2 - x2 * y1;
    }
    total += Math.abs(doubled) / 2;
  }
  return total;
};

export { x, y, position, longitude, latitude, tilesWithin, pixelsWithin, pixelCenters, radius, tileWidthM, polygons, isInsidePolygon, relativeArea };
globalThis.KonjakuGeo = { x, y, position, longitude, latitude, tilesWithin, pixelsWithin, pixelCenters, radius, tileWidthM, polygons, isInsidePolygon, relativeArea };   // まだ globalThis から引いている側（画面の検査）のための橋
