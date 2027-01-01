// 明治期の低湿地の地図の区分。画素の色を区分に直し、どの区分がどれだけ在るかを量る。
//   区分は LAND_COVER.paddy のような値で、色もここが持つ。比べるのは ===。名は持たない。
//   字の key と displayKey を使うのは、控えに書くときと、名や文を引くときだけ。控えから戻すときは、restoreLandCover で、この表の値にする。
//   画素ごとには番号で持つ。番号の決まりは、この中だけで使い、外へは区分を返す。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuLandCover

/**
 * @typedef {{ readonly red: number, readonly green: number, readonly blue: number }} Color
 * @typedef {{ readonly key: string, readonly displayKey: string, readonly color: Color, readonly isLine: boolean, readonly isOpenWater: boolean }} LandCover
 *   key は区分。displayKey（今昔キー）は、見せ方をまとめるときに書く。書かなければ key と同じ。地形の区分とは、まとめない
 *   isLine は、面ではなく線で描かれた物（堤防）。土地がそうだったのではなく、そこに描かれていた
 *   isOpenWater は、「昔の水面」と言ってよい区分。干潟・砂浜は水域だが、水面とは言わない
 * @typedef {{ readonly key: "noClass" | "unknownColor" }} NoLandCover  区分でない画素
 * @typedef {{ readonly width: number, readonly height: number }} LandCoverMap  画素ごとの区分が分かっている 1 枚
 */

const defineLandCover = (key, [red, green, blue], more = {}) => Object.freeze({ key, displayKey: key, color: Object.freeze({ red, green, blue }), isLine: false, isOpenWater: false, ...more });
// 色は国土地理院の凡例の値。並びは凡例の順
const LAND_COVER = Object.freeze({
  sandAndGravel: defineLandCover("sandAndGravel", [254, 227, 200]),
  muddyGround: defineLandCover("muddyGround", [254, 200, 200]),
  peatland: defineLandCover("peatland", [228, 172, 123]),
  wetland: defineLandCover("wetland", [200, 200, 228]),
  tidalFlatAndBeach: defineLandCover("tidalFlatAndBeach", [209, 234, 255]),
  openWater: defineLandCover("openWater", [147, 200, 254], { isOpenWater: true }),
  paddy: defineLandCover("paddy", [251, 247, 176]),
  deepPaddy: defineLandCover("deepPaddy", [225, 227, 118]),
  saltField: defineLandCover("saltField", [227, 227, 200]),
  grassland: defineLandCover("grassland", [162, 222, 162]),
  uncultivatedLand: defineLandCover("uncultivatedLand", [173, 200, 147]),
  reedBed: defineLandCover("reedBed", [119, 227, 201]),
  thatchGrass: defineLandCover("thatchGrass", [173, 255, 173]),
  levee: defineLandCover("levee", [144, 73, 11], { isLine: true }),
});
/** 全部の区分。凡例の順 @type {readonly LandCover[]} */
const LEGEND = Object.freeze(Object.values(LAND_COVER));
// 区分でない画素は 2 つに分ける。「無い」と「読み取れない」を混ぜない
/** 色が無い @type {NoLandCover} */
const NO_CLASS = Object.freeze({ key: "noClass" });
/** 色は在るが、凡例のどれでもない @type {NoLandCover} */
const UNKNOWN_COLOR = Object.freeze({ key: "unknownColor" });

/** 控えに書いた key から、この表の区分へ戻す。知らない key は null。 @returns {LandCover | null} */
const restoreLandCover = (key) => (Object.hasOwn(LAND_COVER, key) ? LAND_COVER[key] : null);

// 画素ごとの番号。0 は色が無い、1 からは凡例の順、255 は凡例のどれでもない
const NO_NUMBER = 0, UNKNOWN_NUMBER = 255;
// 色のずれを許す幅。上げると隣の区分に吸われ、下げるとほとんどが「凡例のどれでもない」に落ちる
const TOLERANCE = 60;
// いちばん近い色を先に選び、そのあとで幅を見る。逆にすると、2 番目に近い色を答えてしまう。色が無いのは、透明度がちょうど 0 のときだけ
const toNumber = (red, green, blue, alpha) => {
  if (alpha === 0) return NO_NUMBER;
  let nearest = NO_NUMBER, shortest = Infinity;
  for (const [i, { color }] of LEGEND.entries()) {
    const squared = (color.red - red) ** 2 + (color.green - green) ** 2 + (color.blue - blue) ** 2;
    if (squared < shortest) { shortest = squared; nearest = i + 1; }
  }
  return Math.sqrt(shortest) <= TOLERANCE ? nearest : UNKNOWN_NUMBER;
};
const fromNumber = (number) => (number === NO_NUMBER ? NO_CLASS : number === UNKNOWN_NUMBER ? UNKNOWN_COLOR : LEGEND[number - 1]);

/** 1 画素の区分。 @param {ArrayLike<number> & Iterable<number>} rgba  赤・緑・青・透明度 @returns {LandCover | NoLandCover} */
const classifyPixel = ([red, green, blue, alpha]) => fromNumber(toNumber(red, green, blue, alpha));

/** @type {WeakMap<LandCoverMap, Uint8Array>} */
const numbersByMap = new WeakMap();
/** 1 枚の画素の並び（1 画素に 4 つ）から、区分の地図を作る。 @returns {LandCoverMap} */
const createLandCoverMap = (rgba, width) => {
  const numbers = new Uint8Array(rgba.length / 4), numberByColor = new Map();   // 1 枚の色は数種類。同じ色を、何度も比べない
  for (let i = 0; i < numbers.length; i++) {
    const red = rgba[i * 4], green = rgba[i * 4 + 1], blue = rgba[i * 4 + 2], alpha = rgba[i * 4 + 3];
    if (alpha === 0) continue;
    const packed = (red << 16) | (green << 8) | blue;
    if (!numberByColor.has(packed)) numberByColor.set(packed, toNumber(red, green, blue, alpha));
    numbers[i] = numberByColor.get(packed);
  }
  const map = Object.freeze({ width, height: numbers.length / width });
  numbersByMap.set(map, numbers);
  return map;
};

/** 左から left、上から top 番めの画素の区分。 @returns {LandCover | NoLandCover} */
const landCoverAt = (map, { left, top }) => {
  if (!(left >= 0 && left < map.width && top >= 0 && top < map.height)) throw new RangeError(`pixel outside the map: ${left},${top}`);
  return fromNumber(numbersByMap.get(map)[top * map.width + left]);
};

/** isWanted が真の区分の画素を、左上から順に visit(left, top) へ渡す。区分は 1 つにつき 1 回だけ聞く。 */
const visitPixels = (map, isWanted, visit) => {
  const wanted = Array.from({ length: 256 }, (_, number) => number !== NO_NUMBER && number <= LEGEND.length && isWanted(LEGEND[number - 1])), numbers = numbersByMap.get(map);
  for (let i = 0; i < numbers.length; i++) if (wanted[numbers[i]]) visit(i % map.width, Math.floor(i / map.width));
};

/**
 * @typedef {{ readonly landCover: LandCover, readonly pixelCount: number }} CountedLandCover
 * @typedef {object} LandCoverMeasure
 * @property {readonly (CountedLandCover & { readonly ratio: number })[]} shares  面の区分。広い順で、同じ数なら凡例の順。ratio は pixelCount に対する割合（0〜1）
 * @property {readonly LandCover[]} largest  いちばん広い面の区分。同じ数なら全部。面が無ければ空
 * @property {readonly CountedLandCover[]} lines  線で描かれた物。画素の数は線の太さで決まり、広さではないので、割合に入れない
 * @property {number} pixelCount  面の区分の画素の数
 * @property {number} noClassCount  色の無い画素の数
 * @property {number} unknownColorCount  凡例のどれでもない色の画素の数
 */
/**
 * 何枚かを並べた範囲の中の画素を数える。範囲の外は数えない。
 * @param {{ map: LandCoverMap, left: number, top: number }[]} parts  left・top は、範囲の左上から見た、1 枚の左上（画素）。端数が在ってよい
 * @param {{ width: number, height: number }} size
 * @returns {LandCoverMeasure}
 */
const measureLandCover = (parts, { width, height }) => {
  const counts = new Uint32Array(256);
  for (const { map, left, top } of parts) {
    // 地図を引くあいだ、1 コマごとに画面の全部の画素を数える。1 画素ごとに区分を引くと、それだけで引っかかる
    const numbers = numbersByMap.get(map), fromX = Math.max(0, Math.ceil(-left)), toX = Math.min(map.width, width - left), toY = Math.min(map.height, height - top);
    for (let y = Math.max(0, Math.ceil(-top)); y < toY; y++) for (let i = y * map.width + fromX; i < y * map.width + toX; i++) counts[numbers[i]]++;
  }
  const present = LEGEND.map((landCover, i) => ({ landCover, pixelCount: counts[i + 1] })).filter(({ pixelCount }) => pixelCount);
  const areas = present.filter(({ landCover }) => !landCover.isLine).sort((a, b) => b.pixelCount - a.pixelCount), pixelCount = areas.reduce((sum, area) => sum + area.pixelCount, 0);
  return {
    shares: areas.map((area) => ({ ...area, ratio: area.pixelCount / pixelCount })),
    largest: areas.filter((area) => area.pixelCount === areas[0].pixelCount).map(({ landCover }) => landCover),
    lines: present.filter(({ landCover }) => landCover.isLine),
    pixelCount, noClassCount: counts[NO_NUMBER], unknownColorCount: counts[UNKNOWN_NUMBER],
  };
};

// 前の形。つなぐときに消す
const LAND_COVERS = LEGEND.map(({ key, displayKey, color: { red, green, blue }, isLine }) => ({ rgb: [red, green, blue], landCover: Object.freeze({ key, displayKey, isLine }) }));
const findLandCover = (red, green, blue) => LAND_COVERS[LEGEND.indexOf(classifyPixel([red, green, blue, 255]))]?.landCover ?? null;
const findLandCoverColor = (key) => { const color = restoreLandCover(key)?.color; return color ? `rgb(${color.red},${color.green},${color.blue})` : null; };

export { LAND_COVER, LEGEND, NO_CLASS, UNKNOWN_COLOR, restoreLandCover, classifyPixel, createLandCoverMap, landCoverAt, visitPixels, measureLandCover, LAND_COVERS, findLandCover, findLandCoverColor };
globalThis.KonjakuLandCover = { LAND_COVERS, findLandCover, findLandCoverColor };   // まだ import していない側のための橋
