// 街の足元に敷く絵。下地の地図を 1 枚に写し、明治期の水面を重ねる。建物の資料が無い所は、透明のまま残す。
//
// 環境: 呼ぶのは、ブラウザだけ
import { position } from "../../domain/point/geo.js";

const ZOOM = 16, TILE = 256, SIZE = 1600;   // SIZE は、絵の 1 辺（画素）
const toPixels = (point) => { const { x, y } = position(point, ZOOM); return { x: x * TILE, y: y * TILE }; };
const createCanvas = (size) => Object.assign(document.createElement("canvas"), { width: size, height: size });

// 下地の描き手が、読み終えるまで待つ。読めない枚が在っても終わる。描き手が届いていなければ null
const drawBase = async (createPainter, range) => {
  let wake = () => {};
  const painter = createPainter(() => wake());
  if (!painter) return null;
  painter.render(range);
  while (painter.getStatus() === "pending") await new Promise((done) => { wake = done; });
  return painter;
};
// 1 枚の、水面の所だけを塗った絵
const drawWater = (visitWater, color) => {
  const canvas = createCanvas(TILE), pen = canvas.getContext("2d"), image = pen.createImageData(TILE, TILE);
  visitWater((x, y) => { image.data[(y * TILE + x) * 4 + 3] = 255; });
  pen.putImageData(image, 0, 0);
  pen.globalCompositeOperation = "source-in"; pen.fillStyle = color; pen.fillRect(0, 0, TILE, TILE);
  return canvas;
};

/**
 * @param {import("../../application/town/read-town-scene.js").TownScene} scene
 * @param {{ createPainter: (changed: () => void) => object | null, colors: { land: string, water: string } }} options
 * @returns {Promise<{ plain: HTMLCanvasElement, withWater: HTMLCanvasElement }>}
 */
const drawTownGround = async ({ bounds, areas, meiji }, { createPainter, colors }) => {
  const from = toPixels(bounds.northWest), to = toPixels(bounds.southEast), width = to.x - from.x, height = to.y - from.y, scale = SIZE / width;
  const open = () => {
    const canvas = createCanvas(SIZE), pen = canvas.getContext("2d");
    pen.scale(scale, SIZE / height); pen.beginPath();
    for (const area of areas) { const start = toPixels(area.northWest), end = toPixels(area.southEast); pen.rect(start.x - from.x, start.y - from.y, end.x - start.x, end.y - start.y); }
    pen.clip();
    return { canvas, pen };
  };
  const painter = await drawBase(createPainter, { left: from.x, top: from.y, w: width, h: height, z: ZOOM, scale: scale / Math.min(devicePixelRatio, 2) });
  const plain = open();
  plain.pen.fillStyle = colors.land; plain.pen.fillRect(0, 0, width, height);
  for (const tile of painter?.surface.children ?? []) plain.pen.drawImage(tile, parseFloat(tile.style.left), parseFloat(tile.style.top), TILE * 2, TILE * 2);
  painter?.dispose();
  const withWater = open();
  withWater.pen.drawImage(plain.canvas, 0, 0, width, height);
  withWater.pen.imageSmoothingEnabled = false;
  for (const { visitWater, bounds: { northWest } } of meiji.maps) { const at = toPixels(northWest); withWater.pen.drawImage(drawWater(visitWater, colors.water), Math.round(at.x) - from.x, Math.round(at.y) - from.y); }
  return { plain: plain.canvas, withWater: withWater.canvas };
};

export { drawTownGround };
