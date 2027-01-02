// 国土地理院の標高タイルを読む。層の名と、値の書き方は、ここだけが持つ。
//   1 点は、字の地図から読む。細かい地図を先に見て、そこに値が無ければ、粗い地図を見る。線は、細かい地図だけを読む。範囲は、絵の地図から読む。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiElevation

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuBounds from "../../domain/point/bounds.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import { TILES } from "../gsi-tiles.js";

const { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode, { position: positionOf, longitude: lonAt, latitude: latAt, tilesWithin } = KonjakuGeo;

const TILE_SIZE = 256;
// meshMeters は、値と値の間
const FINE = { layer: "dem5a", zoom: 15, meshMeters: 5 }, MAPS = [FINE, { layer: "dem", zoom: 14, meshMeters: 10 }];

// 絵の地図。10m ごとの値で、この拡大の段まで在る
const PICTURE = { layer: "dem_png", maxZoom: 14 };
// 1 画素の 赤・緑・青 を 1 つの数にした物。0.01m 単位。まん中の数は「値が無い」、それより大きければ、海面より低い
const PICTURE_NO_VALUE = 2 ** 23, toPictureHeight = (number) => (number < PICTURE_NO_VALUE ? number : number - 2 ** 24) * .01;
const toHeights = (pixels) => Float32Array.from({ length: TILE_SIZE * TILE_SIZE }, (_, i) => {
  const [red, green, blue, alpha] = [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2], pixels[i * 4 + 3]], number = red * 2 ** 16 + green * 2 ** 8 + blue;
  return alpha === 0 || number === PICTURE_NO_VALUE ? NaN : toPictureHeight(number);
});

const NO_VALUE = "e";   // 測っていない所の印
const isNoValue = (cell) => cell?.trim() === NO_VALUE;
const isHeight = (cell) => !!cell && Number.isFinite(Number(cell));

// 1 行が、横に並ぶ 256 個の値。値も印も 1 つも無ければ、標高の地図ではない
const toRows = (text) => {
  const rows = text.trim().split("\n");
  if (!rows.some((row) => row.split(",").some((cell) => isNoValue(cell) || isHeight(cell)))) throw new TypeError("not an elevation map");
  return rows;
};
// 「無い」と読んでよいのは 404 だけ。403 は、見せてもらえなかっただけ
const isNotFound = ({ status }) => status === 404;

/**
 * readOutside は外から読む口で、同じ住所は 1 回だけ読む。
 * readImage は、(住所, 取得先の名) → 絵の答え。readPixels は、(絵, { left, top, size }) → その四角の画素。どちらも、範囲で読むときだけ使う。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>>, readImage: Function, readPixels: Function }} ports
 * @returns {import("../../domain/land/land-repository.js").ElevationRepository}
 */
const createGsiElevation = ({ readOutside, readImage, readPixels }) => {
  const answer = (fields) => createAnswer({ source: "elevation", ...fields });

  /** その点の入る 1 枚を読む。raw は、そこに書いてあった字。 */
  const readCell = async ({ layer, zoom }, point) => {
    const { x, y } = positionOf(point, zoom), tileX = Math.floor(x), tileY = Math.floor(y);
    const left = Math.floor((x - tileX) * TILE_SIZE), top = Math.floor((y - tileY) * TILE_SIZE);
    const tile = `${TILES}/${layer}/${zoom}/${tileX}/${tileY}.txt`, map = await readOutside(tile, { source: "elevation", as: "text", parse: toRows, isNotFound });
    return { map, tile, pixel: [tileX, tileY, left, top], raw: map.value?.[top]?.split(",")[left] };
  };

  const findAt = async (point) => {
    let hasNoValue = false, isBroken = false;
    for (const layer of MAPS) {
      const { map, tile, pixel, raw } = await readCell(layer, point);
      if (map.state === "absent") continue;
      // 届かなかったなら、次も届かない。順に待つと、待つ時間が倍になるだけ
      if (map.state !== "ok" && map.errorCode !== ERROR_CODE.badResponse) return answer({ errorCode: map.errorCode, evidence: map.evidence });
      if (isHeight(raw)) return answer({ value: Number(raw), evidence: { tile, pixel, raw, meshMeters: layer.meshMeters } });
      if (isNoValue(raw)) hasNoValue = true; else isBroken = true;
    }
    // 1 枚でも読めない形だったなら、「無い」とは言えない
    if (isBroken) return answer({ errorCode: ERROR_CODE.badResponse });
    return answer(hasNoValue ? { reason: "noValue" } : { errorCode: ERROR_CODE.notFound });
  };

  const findAlong = (points) => Promise.all(points.map(async (point) => {
    const { map, raw } = await readCell(FINE, point);
    if (map.state !== "ok") return answer({ errorCode: map.errorCode });
    if (isHeight(raw)) return answer({ value: Number(raw) });
    return answer(isNoValue(raw) ? { reason: "noValue" } : { errorCode: ERROR_CODE.badResponse });
  }));

  const readWithin = async (bounds, { zoom: shownZoom, signal, onMap }) => {
    const zoom = Math.min(shownZoom, PICTURE.maxZoom);
    await Promise.all(tilesWithin(bounds, zoom).map(async ({ x, y }) => {
      if (signal?.aborted) return;
      const found = await readImage(`${TILES}/${PICTURE.layer}/${zoom}/${x}/${y}.png`, "elevation");
      if (signal?.aborted) return;
      if (found.state !== "ok") return onMap(answer({ errorCode: found.errorCode, evidence: found.evidence }));
      let heights;
      // 届いた絵を画素にできなければ、読めなかったことにする
      try { heights = toHeights(readPixels(found.value, { left: 0, top: 0, size: TILE_SIZE })); } catch { return onMap(answer({ errorCode: ERROR_CODE.badResponse })); }
      onMap(answer({ value: { heights,
        bounds: KonjakuBounds.createBounds({ lon: lonAt(x, zoom), lat: latAt(y, zoom) }, { lon: lonAt(x + 1, zoom), lat: latAt(y + 1, zoom) }) } }));
    }));
    return { state: "ok", errorCode: null };
  };

  return { findAt, findAlong, readWithin };
};

export { createGsiElevation };
globalThis.KonjakuGsiElevation = { createGsiElevation };   // globalThis から引いている側（検査）のための橋
