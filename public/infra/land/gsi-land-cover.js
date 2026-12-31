// 国土地理院の「明治期の低湿地」を読む。住所と拡大率は、ここだけが持つ。
//
// 環境: ブラウザと Node。範囲で読む口だけは、絵を作るのでブラウザ。import で読む。橋は globalThis.KonjakuGsiLandCover

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuBounds from "../../domain/point/bounds.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import * as KonjakuSwale from "../../domain/land/land-cover-classes.js";
import * as KonjakuLandCover from "../../domain/land/land-cover.js";

const { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode, { findLandCover } = KonjakuLandCover, { SWALE, classify } = KonjakuSwale;
const { position: positionOf, longitude: lonAt, latitude: latAt, tilesWithin } = KonjakuGeo;

const ZOOM = 16, TILE_SIZE = 256;

/**
 * tilesUrl は、地理院タイルの入口。写真や標高も使うので、ここには書かない。
 * readImage は、(住所, 取得先の名) → 絵の答え。同じ住所は 1 回だけ読み、読めなかったことは覚えない。
 * readPixels は、(絵, { left, top, size }) → その四角の画素。1 つにつき 赤・緑・青・透明度 の 4 つ。
 * @returns {import("../../domain/land/land-repository.js").LandCoverRepository}
 */
const createGsiLandCover = ({ tilesUrl, readImage, readPixels }) => {
  const answer = (fields) => createAnswer({ source: "landCover", asOf: "meiji", ...fields });
  const urlOf = (x, y) => `${tilesUrl}/swale/${ZOOM}/${x}/${y}.png`;
  // 届いた絵を画素にできなければ、読めなかったことにする
  const unreadable = () => answer({ errorCode: ERROR_CODE.badResponse });

  const findAt = async (point) => {
    const { x, y } = positionOf(point, ZOOM), tileX = Math.floor(x), tileY = Math.floor(y);
    const tile = urlOf(tileX, tileY), found = await readImage(tile, "landCover");
    if (found.state !== "ok") return answer({ errorCode: found.errorCode, evidence: found.state === "absent" ? { tile } : found.evidence });

    const left = Math.floor((x - tileX) * TILE_SIZE), top = Math.floor((y - tileY) * TILE_SIZE);
    let pixel;
    try { pixel = readPixels(found.value, { left, top, size: 1 }); } catch { return unreadable(); }
    const [red, green, blue, alpha] = pixel, evidence = { tile, pixel: [tileX, tileY, left, top] };
    if (alpha === 0) return answer({ reason: "noClass", evidence });
    const value = findLandCover(red, green, blue);
    return value ? answer({ value, evidence }) : answer({ reason: "unknownColor", evidence });
  };

  // 1 枚を、映すための絵と、画素ごとの区分にする。どちらも同じ画素から作る。同じ 1 枚は 1 回だけ作る
  const pictures = new WeakMap();
  const pictureOf = (source) => {
    if (!pictures.has(source)) {
      const data = readPixels(source, { left: 0, top: 0, size: TILE_SIZE }), image = document.createElement("canvas");
      image.width = image.height = TILE_SIZE;
      image.getContext("2d").putImageData(new ImageData(data, TILE_SIZE, TILE_SIZE), 0, 0);
      const classes = new Uint8Array(TILE_SIZE * TILE_SIZE), numberByColor = new Map();
      for (let i = 0; i < classes.length; i++) {
        const [red, green, blue, alpha] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
        if (alpha === 0) continue;
        const color = (red << 16) | (green << 8) | blue;
        if (!numberByColor.has(color)) { const found = classify(red, green, blue); numberByColor.set(color, found ? SWALE.indexOf(found) + 1 : 255); }
        classes[i] = numberByColor.get(color);
      }
      pictures.set(source, { image, classes });
    }
    return pictures.get(source);
  };

  const readWithin = async (bounds, { signal, onMap }) => {
    // 並べて頼み、届いた順に渡す
    await Promise.all(tilesWithin(bounds, ZOOM).map(async ({ x, y }) => {
      if (signal?.aborted) return;
      const found = await readImage(urlOf(x, y), "landCover");
      if (signal?.aborted) return;
      if (found.state !== "ok") return onMap(answer({ errorCode: found.errorCode, evidence: found.evidence }));
      let picture;
      try { picture = pictureOf(found.value); } catch { return onMap(unreadable()); }
      onMap(answer({ value: { ...picture,
        bounds: KonjakuBounds.createBounds({ lon: lonAt(x, ZOOM), lat: latAt(y, ZOOM) }, { lon: lonAt(x + 1, ZOOM), lat: latAt(y + 1, ZOOM) }) } }));
    }));
    return { state: "ok", errorCode: null };
  };

  return { findAt, readWithin };
};

export { createGsiLandCover };
globalThis.KonjakuGsiLandCover = { createGsiLandCover };   // globalThis から引いている側（検査）のための橋
