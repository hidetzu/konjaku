// 地図の下地に、何を使うか。地図の部品 <konjaku-map> に渡す形（Base）にする。
//   描き手は、使いたい順。自前の描き方（線の地図）が読めなければ、部品が、淡色地図の画像へ丸ごと替える。
//   自前をやめて画像だけにするときは、painters の並びから外す。ほかのコードは、どれなのかを知らない。
//
// 環境: 作るのは、ブラウザと Node。描くのは、ブラウザだけ。自前の描き方のあとに読む

import * as KonjakuWords from "../text/words.js";

const TILE = 256;
const ZOOM = 16;   // 地図の縮尺。1 つだけ。どの資料も、この縮尺の画素に重ねる

// 範囲 { left, top, w, h, z } に映るタイルだけを敷き、外れた絵は消す。
function lay({ el, image }, { left, top, w, h, z }, urlAt) {
  const neededKeys = new Set();
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + w) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + h) / TILE); y++) {
      const k = `${z}/${x}/${y}`; neededKeys.add(k);
      let img = image.get(k);
      if (!img) {
        img = new Image();
        img.decoding = "async"; img.loading = "eager"; img.alt = "";
        img.style.cssText = `position:absolute;width:${TILE}px;height:${TILE}px`;   // 置く画面の CSS に頼らない
        img.src = urlAt(z, x, y);
        el.appendChild(img);
        image.set(k, img);
      }
      img.style.left = `${x * TILE - left}px`;
      img.style.top = `${y * TILE - top}px`;
    }
  for (const [k, img] of image) if (!neededKeys.has(k)) { img.remove(); image.delete(k); }
}

// 淡色地図の画像。面と字が 1 枚の絵なので、字は無い。色みも替わらない。画像も読めなければ、その先は無い。
function createRasterPainter({ urlAt }) {
  const el = document.createElement("div"), layer = { el, image: new Map() };
  el.className = "layer"; el.dataset.layer = "pale";
  return { surface: el, text: null, water: null, credit: { sentence: KonjakuWords.basemapCredits.raster, isProcessed: false },
    render: (range) => lay(layer, range, urlAt),
    colorScheme() {}, getStatus: () => "ok", dispose: () => el.remove() };
}

/**
 * 下地を作る。場所が決まる前に、読み始める。
 * @param {import("../domain/land/land-repository.js").BasemapRepository} source
 * @param {Function} [createVectorPainter]  自前の描き方。タイルを読む外の部品が届かなければ、無い
 * @returns {import("./konjaku-map.js").Base}
 */
function createBase({ readTile, preload, urlAt }, createVectorPainter = globalThis.KonjakuBasemapVector?.create) {
  const painters = [() => createRasterPainter({ urlAt })];
  if (createVectorPainter) { preload(); painters.unshift(({ changed }) => createVectorPainter({ readTile, changed })); }
  return { zoom: ZOOM, painters };
}

export { TILE, ZOOM, createBase };
globalThis.KonjakuBasemap = { TILE, ZOOM, createBase };   // まだ globalThis から引いている側（検査）のための橋
