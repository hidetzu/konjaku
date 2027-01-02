// 今昔が配る、建物の資料を読む。ファイルの置き場と形は、ここだけが知る。
//   目録（どの枚が在るかと、出典）を読み、在る枚だけを頼む。
//   形が 1 つでも合わなければ、その 1 枚を「読めない」にする。建物の足りない街を、全部そろった街に見せないため。
//
// 環境: ブラウザと Node。import で読む。

import { createAnswer } from "../../domain/answer.js";
import { ERROR_CODE } from "../../domain/error-code.js";
import { createBounds } from "../../domain/point/bounds.js";
import { latitude, longitude, position, tilesWithin } from "../../domain/point/geo.js";

/** @typedef {import("../../domain/town/town.js").TownSource} TownSource */

const FOLDER = "./data/town", VERSION = 1, ZOOM = 16;
// 枚の幅を、いくつに刻むか。東京で 1 目が約 6cm
const GRID = 8192;
// 高さの 1 目は 10cm。上限は、いちばん高い建物より十分に上
const HEIGHT_STEPS = 10, MAX_HEIGHT = 1000 * HEIGHT_STEPS;
const MAX_BYTES_PER_NUMBER = 4;

const check = (isRight) => { if (!isRight) throw new TypeError("unexpected town file"); };
const isText = (value) => typeof value === "string" && value.trim() !== "";
const nameOf = ({ x, y }) => `${x}-${y}`;

const toSource = ({ name, provider, year, pageUrl }) => {
  check(isText(name) && isText(provider) && Number.isInteger(year) && isText(pageUrl) && /^https:/.test(pageUrl));
  return Object.freeze({ name, provider, year, pageUrl });
};
/** 目録を、枚の名 → 出典の並び にする。 @returns {Map<string, TownSource[]>} */
const parseIndex = ({ version, zoom, sources, tiles }) => {
  check(version === VERSION && zoom === ZOOM);
  const known = sources.map(toSource);
  return new Map(Object.entries(tiles).map(([name, numbers]) => {
    check(/^\d+-\d+$/.test(name) && Array.isArray(numbers) && numbers.length > 0 && numbers.every((number) => known[number]));
    return [name, numbers.map((number) => known[number])];
  }));
};

/**
 * 1 枚をほどく。並びは、版、建物の数、建物ごとに「高さ、輪の数、輪ごとに（点の数、点ごとに東と南への差）」。
 *   数は 7 ビットずつ、下の桁から。差は負も在るので、0, -1, 1, -2 … を 0, 1, 2, 3 … にして書く。差は、輪も建物もまたいで続く。
 * @returns {import("../../domain/town/town.js").Building[]}
 */
const parseBuildings = (body, { x: tileX, y: tileY }) => {
  const bytes = new Uint8Array(body);
  let at = 0, x = 0, y = 0;
  const readNumber = () => {
    let value = 0;
    for (let i = 0; i < MAX_BYTES_PER_NUMBER; i++) {
      const byte = bytes[at++];   // 途中で終わると undefined になり、終わりの無い数として下で投げる
      value += (byte & 127) * 128 ** i;
      if (byte < 128) return value;
    }
    throw new TypeError("unexpected town file");
  };
  const readStep = () => { const value = readNumber(); return value % 2 ? -(value + 1) / 2 : value / 2; };
  const readMany = (least, readOne) => {
    const count = readNumber(), items = [];
    check(count >= least);
    for (let i = 0; i < count; i++) items.push(readOne());   // 数が壊れて大きくても、先に場所を取らない
    return items;
  };
  const readPoint = () => {
    x += readStep(); y += readStep();
    check([x, y].every((value) => value >= -GRID && value <= GRID * 2));
    return { lon: longitude(tileX + x / GRID, ZOOM), lat: latitude(tileY + y / GRID, ZOOM) };
  };
  const readBuilding = () => {
    const height = readNumber();
    check(height > 0 && height <= MAX_HEIGHT);
    return { height: height / HEIGHT_STEPS, rings: readMany(1, () => readMany(3, readPoint)) };
  };
  check(readNumber() === VERSION);
  const buildings = readMany(0, readBuilding);
  check(at === bytes.length);
  return buildings;
};

const boundsOf = ({ x, y }) => createBounds({ lon: longitude(x, ZOOM), lat: latitude(y, ZOOM) }, { lon: longitude(x + 1, ZOOM), lat: latitude(y + 1, ZOOM) });

/**
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/town/town.js").TownRepository}
 */
const createTownFiles = ({ readOutside }) => {
  const source = "town";
  const absent = () => createAnswer({ source, errorCode: ERROR_CODE.notFound });
  const readIndex = () => readOutside(`${FOLDER}/index.json`, { source, parse: parseIndex });

  const findAt = async (point) => {
    const index = await readIndex();
    if (!index.value) return index;
    const { x, y } = position(point, ZOOM), sources = index.value.get(nameOf({ x: Math.floor(x), y: Math.floor(y) }));
    return sources ? createAnswer({ source, value: sources }) : absent();
  };

  const readWithin = async (bounds, { signal, onMap }) => {
    const index = await readIndex();
    if (!index.value) return { state: "unreachable", errorCode: index.errorCode };
    await Promise.all(tilesWithin(bounds, ZOOM).map(async (tile) => {
      if (signal?.aborted) return;
      const sources = index.value.get(nameOf(tile));
      if (!sources) return onMap(absent());
      const found = await readOutside(`${FOLDER}/${nameOf(tile)}.bin`, { source, as: "arrayBuffer", parse: (body) => parseBuildings(body, tile) });
      if (signal?.aborted) return;
      onMap(found.value ? createAnswer({ source, value: { bounds: boundsOf(tile), buildings: found.value, sources } }) : found);
    }));
    return { state: "ok", errorCode: null };
  };

  return { findAt, readWithin };
};

export { createTownFiles };
