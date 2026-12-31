// 国土地理院の標高タイルから、1 点の高さを読む。細かい地図を先に見て、そこに値が無ければ、粗い地図を見る。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiElevation

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuGeo from "../../domain/point/geo.js";

const { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode, { position: positionOf } = KonjakuGeo;

const TILE_SIZE = 256;
// meshMeters は、値と値の間
const MAPS = [{ layer: "dem5a", zoom: 15, meshMeters: 5 }, { layer: "dem", zoom: 14, meshMeters: 10 }];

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
 * tilesUrl は、地理院タイルの入口。readOutside は外から読む口で、同じ住所は 1 回だけ読む。
 * @param {{ tilesUrl: string, readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 */
const createGsiElevation = ({ tilesUrl, readOutside }) => {
  const answer = (fields) => createAnswer({ source: "elevation", ...fields });

  /**
   * value は高さ（m）。empty の reason は noValue（測っていない）。
   * evidence: ok のとき、tile（読んだ住所）、pixel（[タイル x, タイル y, 画素 x, 画素 y]）、raw（書いてあった字）、meshMeters
   * @returns {Promise<import("../../domain/answer.js").Answer<number>>}
   */
  const findAt = async (point) => {
    let hasNoValue = false, isBroken = false;
    for (const { layer, zoom, meshMeters } of MAPS) {
      const { x, y } = positionOf(point, zoom), tileX = Math.floor(x), tileY = Math.floor(y);
      const left = Math.floor((x - tileX) * TILE_SIZE), top = Math.floor((y - tileY) * TILE_SIZE);
      const tile = `${tilesUrl}/${layer}/${zoom}/${tileX}/${tileY}.txt`, map = await readOutside(tile, { source: "elevation", as: "text", parse: toRows, isNotFound });
      if (map.state === "absent") continue;
      // 届かなかったなら、次も届かない。順に待つと、待つ時間が倍になるだけ
      if (map.state !== "ok" && map.errorCode !== ERROR_CODE.badResponse) return answer({ errorCode: map.errorCode, evidence: map.evidence });
      const raw = map.value?.[top]?.split(",")[left];
      if (isHeight(raw)) return answer({ value: Number(raw), evidence: { tile, pixel: [tileX, tileY, left, top], raw, meshMeters } });
      if (isNoValue(raw)) hasNoValue = true; else isBroken = true;
    }
    // 1 枚でも読めない形だったなら、「無い」とは言えない
    if (isBroken) return answer({ errorCode: ERROR_CODE.badResponse });
    return answer(hasNoValue ? { reason: "noValue" } : { errorCode: ERROR_CODE.notFound });
  };

  return { findAt };
};

export { createGsiElevation };
globalThis.KonjakuGsiElevation = { createGsiElevation };   // globalThis から引いている側（検査）のための橋
