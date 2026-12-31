// 国土地理院の「明治期の低湿地」を読む。住所と拡大率は、ここだけが持つ。いまの画面は、まだ使っていない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiLandCover

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuGeo from "../../domain/geo.js";
import * as KonjakuLandCover from "../../domain/land/land-cover.js";

const { createAnswer } = KonjakuAnswerType, { findLandCover } = KonjakuLandCover, { position: positionOf } = KonjakuGeo;

const ZOOM = 16, TILE_SIZE = 256;

/**
 * tilesUrl は、地理院タイルの入口。写真や標高も使うので、ここには書かない。
 * readImage は、住所 → { state: "ok" | "absent" | "unreachable", image }。同じ住所は 1 回だけ読み、読めなかったことは覚えない。
 * readPixels は、(絵, { left, top, size }) → その四角の画素。1 つにつき 赤・緑・青・透明度 の 4 つ。
 * @returns {import("../../domain/land/land-repository.js").LandCoverRepository}
 */
const createGsiLandCover = ({ tilesUrl, readImage, readPixels }) => {
  const answer = (fields) => createAnswer({ source: "landCover", asOf: "meiji", ...fields });
  const unread = () => answer({ state: "unreachable", reason: "tileUnread" });

  const findAt = async (point) => {
    const { x, y } = positionOf(point, ZOOM), tileX = Math.floor(x), tileY = Math.floor(y);
    const tile = `${tilesUrl}/swale/${ZOOM}/${tileX}/${tileY}.png`, { state, image } = await readImage(tile);
    if (state === "absent") return answer({ state, evidence: { tile } });
    if (state !== "ok") return unread();

    const left = Math.floor((x - tileX) * TILE_SIZE), top = Math.floor((y - tileY) * TILE_SIZE);
    let pixel;
    // 届いた絵を画素にできなければ、読めなかったことにする
    try { pixel = readPixels(image, { left, top, size: 1 }); } catch { return unread(); }
    const [red, green, blue, alpha] = pixel, evidence = { tile, pixel: [tileX, tileY, left, top] };
    if (alpha === 0) return answer({ state: "empty", reason: "noClass", evidence });
    const value = findLandCover(red, green, blue);
    return value ? answer({ state: "ok", value, evidence }) : answer({ state: "empty", reason: "unknownColor", evidence });
  };

  return { findAt };
};

export { createGsiLandCover };
globalThis.KonjakuGsiLandCover = { createGsiLandCover };   // globalThis から引いている側（検査）のための橋
