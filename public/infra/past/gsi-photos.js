// 国土地理院の空中写真を読む、ただ 1 か所。年代ごとの層の名、拡張子、拡大率、1 枚の住所の組み立ては、ここだけが持つ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiPhotos

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";
import { TILES } from "../gsi-tiles.js";

const { createAnswer } = KonjakuAnswerType, { isBlank } = KonjakuPhotoHistory, { position: positionOf } = KonjakuGeo;

// zoom は、ほかの絵と並べて見せるときの拡大率。年代の写真は、どの年代にも在る拡大率で、残っているかもこれで確かめる
const LAYERS = {
  1936: { layer: "ort_riku10", ext: "png", zoom: 16 },
  1945: { layer: "ort_USA10", ext: "png", zoom: 16 },
  1961: { layer: "ort_old10", ext: "png", zoom: 16 },
  1974: { layer: "gazo1", ext: "jpg", zoom: 16 },
  1979: { layer: "gazo2", ext: "jpg", zoom: 16 },
  1984: { layer: "gazo3", ext: "jpg", zoom: 16 },
  1987: { layer: "gazo4", ext: "jpg", zoom: 16 },
};
// いまの写真。昔の写真の年代には混ぜない。昔の写真が答えるのは「残っているか」で、混ぜると年代の数の意味が変わる。並べて見せるときの右端でしかない
const LATEST = { layer: "seamlessphoto", ext: "jpg", zoom: 16 };
const TILE_SIZE = 256, RADIUS = 7;   // 白紙かは、選んだ画素のまわり 15×15 で見る

/**
 * 絵の住所を引く口。確かめる 1 枚も、画面に出す絵も、ここから引く。
 * @returns {import("../../domain/past/photo-history.js").PhotoImages}
 */
const createGsiPhotoImages = () => ({
  of: (key) => {
    const { layer, ext, zoom } = key === "latest" ? LATEST : LAYERS[key];
    return { zoom, urlAt: (z, x, y) => `${TILES}/${layer}/${z}/${x}/${y}.${ext}` };
  },
});

/**
 * images は、絵の住所を引く口。
 * readImage は、(住所, 取得先の名) → 絵の答え。同じ住所は 1 回だけ読み、読めなかったことは覚えない。
 * readPixels は、(絵, { left, top, size }) → その四角の画素。絵の外は、黒くて透明な画素で埋める。
 * @returns {import("../../domain/past/photo-history.js").PhotoRepository}
 */
const createGsiPhotos = ({ images, readImage, readPixels }) => {
  const looksBlank = (image, column, row) => {
    const left = Math.max(0, column - RADIUS), top = Math.max(0, row - RADIUS);
    // 画素を読めないときは、白紙とは言わない
    try { return isBlank(readPixels(image, { left, top, size: 2 * RADIUS + 1 })); } catch { return false; }
  };

  const findAt = async (point, eraKey) => {
    const answer = (fields) => createAnswer({ source: "photos", ...fields });
    const { zoom, urlAt } = images.of(eraKey), { x, y } = positionOf(point, zoom);
    const tileX = Math.floor(x), tileY = Math.floor(y), url = urlAt(zoom, tileX, tileY);
    const found = await readImage(url, "photos");
    if (found.state !== "ok") return answer({ errorCode: found.errorCode, evidence: found.state === "unreachable" ? found.evidence : null });

    const evidence = { tile: url, zoom };
    return looksBlank(found.value, Math.floor((x - tileX) * TILE_SIZE), Math.floor((y - tileY) * TILE_SIZE))
      ? answer({ reason: "blank", evidence })
      : answer({ value: true, evidence });
  };

  return { findAt };
};

export { createGsiPhotoImages, createGsiPhotos };
globalThis.KonjakuGsiPhotos = { createGsiPhotoImages, createGsiPhotos };   // globalThis から引いている側（検査）のための橋
