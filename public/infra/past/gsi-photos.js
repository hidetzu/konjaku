// 国土地理院の年代別の空中写真を読む、ただ 1 か所。年代ごとの層の名と拡大率は、ここだけが持つ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiPhotos

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { createAnswer } = KonjakuAnswerType, { isBlank } = KonjakuPhotoHistory, { position: positionOf } = KonjakuGeo;

const LAYERS = {
  1936: { layer: "ort_riku10", ext: "png" },
  1945: { layer: "ort_USA10", ext: "png" },
  1961: { layer: "ort_old10", ext: "png" },
  1974: { layer: "gazo1", ext: "jpg" },
  1979: { layer: "gazo2", ext: "jpg" },
  1984: { layer: "gazo3", ext: "jpg" },
  1987: { layer: "gazo4", ext: "jpg" },
};
const ZOOM = 16;   // どの年代にも在る拡大率
const TILE_SIZE = 256, RADIUS = 7;   // 白紙かは、選んだ画素のまわり 15×15 で見る

/**
 * tilesUrl は、地理院タイルの入口。明治期や標高も使うので、ここには書かない。
 * readImage は、住所 → { state: "ok" | "absent" | "unreachable", image }。同じ住所は 1 回だけ読み、読めなかったことは覚えない。
 * readPixels は、(絵, { left, top, size }) → その四角の画素。絵の外は、黒くて透明な画素で埋める。
 * @returns {import("../../domain/past/photo-history.js").PhotoRepository}
 */
const createGsiPhotos = ({ tilesUrl, readImage, readPixels }) => {
  const looksBlank = (image, column, row) => {
    const left = Math.max(0, column - RADIUS), top = Math.max(0, row - RADIUS);
    // 画素を読めないときは、白紙とは言わない
    try { return isBlank(readPixels(image, { left, top, size: 2 * RADIUS + 1 })); } catch { return false; }
  };

  const findAt = async (point, eraKey) => {
    const answer = (fields) => createAnswer({ source: "photos", ...fields });
    const { layer, ext } = LAYERS[eraKey], { x, y } = positionOf(point, ZOOM), baseUrl = `${tilesUrl}/${layer}`;
    const tileX = Math.floor(x), tileY = Math.floor(y), url = `${baseUrl}/${ZOOM}/${tileX}/${tileY}.${ext}`;
    const { state, image } = await readImage(url);
    if (state !== "ok") return answer({ state, reason: state === "unreachable" ? "tileUnread" : null });

    const evidence = { tile: url, zoom: ZOOM };
    return looksBlank(image, Math.floor((x - tileX) * TILE_SIZE), Math.floor((y - tileY) * TILE_SIZE))
      ? answer({ state: "empty", reason: "blank", evidence })
      : answer({ state: "ok", value: { baseUrl, ext, zoom: ZOOM }, evidence });
  };

  return { findAt };
};

export { createGsiPhotos };
globalThis.KonjakuGsiPhotos = { createGsiPhotos };   // globalThis から引いている側（検査）のための橋
