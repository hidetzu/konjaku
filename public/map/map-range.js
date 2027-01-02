// 地図の、映っている範囲の計算。どのタイルをどこに敷くか、どれを地図に入れるか、番号をどこに置くか。
//
// 画面・通信・字は持たない。入れた数だけで答えが決まる。描くのは画面。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuNearMap（位置の計算の部品が先）

import * as KonjakuGeo from "../domain/point/geo.js";

const TILE = 256;

// 点が乗っている、地図の画素。
const pixelAt = (point, zoom) => {
  const { x, y } = KonjakuGeo.position(point, zoom);
  return { x: Math.floor(x * TILE), y: Math.floor(y * TILE) };
};

// 地図の画素を真ん中に置いた窓。left・top は、窓の左上（地図の画素）。
const centerWindow = ({ x, y }, { width, height }) => ({ left: x - width / 2, top: y - height / 2, width, height });

// 窓に掛かるタイルの番号と、置く位置と大きさ。西の列から、1 列ごとに北から。1 画素も掛からない枚は入れない。
//   位置と大きさは、窓に対する %。窓の幅は画面で変わり、px で持つと、真ん中の印が場所からずれる。
const layTiles = (window, zoom) => KonjakuGeo.tilesWithin(KonjakuGeo.pixelCenters(window, zoom), zoom).map(({ x, y }) => ({
  x, y, left: (x * TILE - window.left) / window.width * 100, top: (y * TILE - window.top) / window.height * 100,
  width: TILE / window.width * 100, height: TILE / window.height * 100 }));

// 点が乗っている 1 枚だけから切り取る、小さい絵。点ができるだけ真ん中に来る所で、1 枚の外へは出さない。
//   left・top は、1 枚の左上から見た、切り取る所（画素）。spot は、切り取った中の、点の位置（%）。
const cropTile = (point, zoom, { width, height }) => {
  const at = pixelAt(point, zoom), tile = { x: Math.floor(at.x / TILE), y: Math.floor(at.y / TILE) };
  const startOf = (inside, size) => Math.min(Math.max(inside - size / 2, 0), TILE - size);
  const x = at.x - tile.x * TILE, y = at.y - tile.y * TILE, left = startOf(x, width), top = startOf(y, height);
  return { ...tile, left, top, spot: { left: (x - left) / width * 100, top: (y - top) / height * 100 } };
};

// 高さの色を塗る 1 枚ずつの、名（key）・範囲・置く位置と大きさ（px）。left・top・w・h は映っている所で、拡大の段 z での地図の画素。
//   西の列から、1 列ごとに北から。端が触れるだけの枚も入る。高さの地図が在るのは 14 の段までなので、もっと細かく見ているときは、1 枚を引きのばす
const HEIGHT_MAX_ZOOM = 14;
const layHeightCells = ({ left, top, w, h, z }) => {
  const zoom = Math.min(z, HEIGHT_MAX_ZOOM), size = TILE * 2 ** (z - zoom), cells = [];
  for (let x = Math.floor(left / size); x <= Math.floor((left + w) / size); x++)
    for (let y = Math.floor(top / size); y <= Math.floor((top + h) / size); y++)
      cells.push({ key: `${zoom}/${x}/${y}`, zoom, bounds: KonjakuGeo.pixelCenters({ left: x * TILE, top: y * TILE, width: TILE, height: TILE }, zoom), left: x * size - left, top: y * size - top, size });
  return cells;
};

// 渡した順（近い順）に、地図へ入るだけ入れる。選んだ場所は、必ず入れる。
//   入りきらないときは、真ん中をずらす（縮尺は変えない。字の大きさが場所ごとに変わるため）。
//   here は選んだ点。points は点の並びで、場所の分からないものは null。
//   返す inside・outside は、points の何番目か。left・top は、地図の幅と高さに対する %。
function fitPlaces(here, points, { zoom, width, height, margin }) {
  const { x: hereX, y: hereY } = pixelAt(here, zoom);
  let west = hereX, east = hereX, north = hereY, south = hereY;
  const inside = [], outside = [];
  points.forEach((point, index) => {
    if (!point) { outside.push(index); return; }
    const { x, y } = pixelAt(point, zoom);
    const w = Math.min(west, x), e = Math.max(east, x), n = Math.min(north, y), s = Math.max(south, y);
    if (e - w > width - margin * 2 || s - n > height - margin * 2) { outside.push(index); return; }
    west = w; east = e; north = n; south = s;
    inside.push({ index, x, y });
  });
  // 選んだ場所を真ん中に置き、はみ出すぶんだけ寄せる
  const shift = (center, low, high, size) => Math.min(Math.max(center - size / 2, high + margin - size), low - margin);
  const x0 = Math.round(shift(hereX, west, east, width)), y0 = Math.round(shift(hereY, north, south, height));
  const toPercent = (x, y) => ({ left: (x - x0) / width * 100, top: (y - y0) / height * 100 });
  return { inside: inside.map(({ index, x, y }) => ({ index, ...toPercent(x, y) })), outside,
    x0, y0, here: toPercent(hereX, hereY) };
}

// 番号は、その場所に置く。選んだ場所に近いものは外へ、先に置いた番号に重なるものは空いた所へ、ずらす。
//   境目は 10m ほどのこともある。その場所に置くと、選んだ場所の点か番号のどちらかが読めない。引いた地図では、碑どうしも重なる。
//   spots と here は地図の px。gap（ずらす長さの 1 つ分）と labelSize（番号の幅）は rem で、rem はその 1 つ分の px。size は地図の大きさ。渡せば、外へはずらさない。
//   返すのは、ずらす向きと長さ（gap の何倍か）。ずらさないものは null。
const AROUND = Array.from({ length: 16 }, (_, i) => [Math.sin(i * Math.PI / 8), -Math.cos(i * Math.PI / 8)]);
function placeNumbers(spots, here, { gap, labelSize, rem, size = null }) {
  const [hereX, hereY] = here, placed = [...spots], far = labelSize * rem, half = far / 2;
  return spots.map(([x, y], index) => {
    const distance = Math.hypot(x - hereX, y - hereY), isNear = distance < gap * rem;
    if (!isNear && placed.slice(0, index).every(([ox, oy]) => Math.hypot(x - ox, y - oy) >= far)) return null;
    const moved = ([u, v]) => [x + u * gap * rem, y + v * gap * rem];
    // どれだけ空いているか。番号の幅より空いていれば、どれも同じ
    const clearance = (direction) => {
      const [mx, my] = moved(direction);
      if (size && (mx < half || my < half || mx > size.width - half || my > size.height - half)) return -1;
      return Math.min(far, Math.hypot(mx - hereX, my - hereY) * labelSize / gap, ...placed.filter((_, other) => other !== index).map(([ox, oy]) => Math.hypot(mx - ox, my - oy)));
    };
    // 外向きか、その左右を先に見る。どれも空いていなければ、まわりを、少し長くして見る
    const [u, v] = distance ? [(x - hereX) / distance, (y - hereY) / distance] : [0, -1];
    const candidates = [[u, v], [-v, u], [v, -u], ...[1.2, 1.8, 2.4].flatMap((length) => AROUND.map(([a, b]) => [a * length, b * length]))];
    const best = candidates.reduce((p, q) => (clearance(q) > clearance(p) + 1e-6 ? q : p));
    placed[index] = moved(best);   // 次の番号は、ずらした先を避ける
    return best;
  });
}

export { pixelAt, centerWindow, layTiles, cropTile, layHeightCells, fitPlaces, placeNumbers };
globalThis.KonjakuNearMap = { pixelAt, centerWindow, layTiles, fitPlaces, placeNumbers };   // まだ globalThis から引いている側（画面の検査）のための橋
