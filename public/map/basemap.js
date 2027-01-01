// 地図の下地と、タイルの絵を敷くやり方を持つ、ただ 1 か所。
//   下地を何で描くか（ベクトル・画像）も、ここが決める。
//
// なぜ分けたか:
//   下地を薄くする・差し替えるときに、写真・塗り・印を描く側まで直さずに済むように。
//
// どこを映すか（中心・左上・倍率）は、ここでは決めない。頼まれた範囲に敷くだけ。
//   下地が座標を持つと、同じ計算が 2 つになり、印とずれる。
//
// 押しは受けない。受けるのは #map だけ（画面の「動かす」）。
//   絵が受けると、マウスで引いたとき、ブラウザが画像のドラッグとして取り上げ、地図が途中で止まる。
//
// 環境: ブラウザだけ。描き方の部品のあとに読む。import で読む。橋は globalThis.KonjakuBasemap

import * as KonjakuWords from "../text/words.js";

const TILE = 256;
const ZOOM = 16;   // 地図の縮尺。1 つだけ。どの資料も、この縮尺の画素に重ねる

// タイルの絵を入れる層。名 は、画面と検査が見分けるための名前（data-layer）。
const createLayer = (name) => {
  const el = document.createElement("div");
  el.className = "layer";
  el.dataset.layer = name;
  return { el, image: new Map() };
};

// 範囲 { left, top, w, h, z } に映るタイルだけを敷き、外れた絵は消す。
//   印 は、同じ場所でも別の絵になるものを分ける字（写真の年代）。
//   変わった は、絵が届いたか、届かなかったときに呼ぶ。
function lay(layer, { left, top, w, h, z }, { mark = "", url, changed = null }) {
  const neededKeys = new Set();
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + w) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + h) / TILE); y++) {
      const k = `${mark}/${z}/${x}/${y}`; neededKeys.add(k);
      let img = layer.image.get(k);
      if (!img) {
        img = new Image();
        img.decoding = "async"; img.loading = "eager"; img.alt = "";
        img.onload = img.onerror = changed;
        img.src = url(z, x, y);
        layer.el.appendChild(img);
        layer.image.set(k, img);
      }
      img.style.left = `${x * TILE - left}px`;
      img.style.top = `${y * TILE - top}px`;
    }
  for (const [k, img] of layer.image) if (!neededKeys.has(k)) { img.remove(); layer.image.delete(k); }
}

const clear = (layer) => { for (const img of layer.image.values()) img.remove(); layer.image.clear(); };

// ---- 描き方 ----
// 描き方の口。create({ changed, readTile, urlAt }) が、次を返す。readTile と urlAt は、受け取った下地のリポジトリの物。
//   面・字・水           置く物。字と水は、別に無ければ null。水は、水の所だけの絵（面に色を重ねるとき、その上に置く）
//   水を出す(する)       水の絵を作る・消す。水が null なら、呼ばれない
//   描く({ left, top, w, h, z, 上, photoMode })   置く・動かす・縮尺・大きさを、これ 1 つで受ける。上 は、上から隠れている高さ。photoMode なら、字は駅・町・寺社の名だけ
//   印の名を除く([{ 文, x, y }])   地図の上の印が名を出している所。同じ名の字を出さない。字が無ければ、持たない
//   色み("light"|"dark") 画面の明暗が替わった
//   status()               "pending" ／ "ok" ／ "unreachable"。替わったら changed() を呼ぶ。
//                        データに無いタイルは「無い」と読めたので ok のうち
//   出典                 { 文, 加工 }。加工 は、手を加えて描いているか
//   dispose()
// 使う描き方は、次の 1 行で決める。ほかのコードは、どれなのかを知らない。
const basemapKind = "selfHosted";
const renderers = { raster, selfHosted: globalThis.KonjakuBasemapVector?.create };

// 淡色地図の画像。面と字が 1 枚の絵なので、字は無い。色みも替わらない。
//   ほかの描き方が読めないときの、戻る先でもある。画像も読めなければ、その先は無い（いままでと同じ）。
function raster({ urlAt }) {
  const layer = createLayer("pale");
  return { surface: layer.el, text: null, water: null, credit: { sentence: KonjakuWords.basemapCredits.raster, isProcessed: false },
    render: (range) => lay(layer, range, { url: urlAt }),
    colorScheme() {}, getStatus: () => "ok", dispose: () => layer.el.remove() };
}

// 下地。渡し口は「面」と「字」の 2 つ。塗りや写真は、面の上・字の下に入れる。
//   水は、面に色を重ねて水の青が沈むときだけ、水を出す(その色の要素) で、すぐ上に差し込む。やめるときは 水を出す(null)。
//   要らないあいだと、画像の地図では、層ごと置かない（空の層が上に在ると、ほかの層が押しを受けても気づけない）。
//   描き方が読めないと言ったら、丸ごと画像へ替える。混ぜると、同じ画面に 2 つの描き方が並ぶ。
//   替えたら、開き直すまで画像のまま。出典も替わるので、changed() で知らせる。
/** source は、下地の地図のリポジトリ（BasemapRepository）。 */
function basemap({ source: { readTile, preload, urlAt }, changed }) {
  const surface = createLayer("base").el, text = createLayer("base-text").el, water = createLayer("base-water").el;
  const deviceScheme = matchMedia("(prefers-color-scheme: dark)");
  const readScheme = () => document.documentElement.dataset.theme || (deviceScheme.matches ? "dark" : "light");
  let current = null, range = null, underWater = null, markNames = "[]";

  function switchToRaster(reason) { console.warn("下地を画像の地図へ戻した", reason); attach(raster); }
  function attach(create) {
    current?.dispose();
    let d = null;
    try {
      d = create({ readTile, urlAt, changed: () => { if (d && d === current) verify(); } });
      current = d;
      surface.replaceChildren(d.surface);
      text.replaceChildren(...(d.text ? [d.text] : []));
      d.colorScheme(readScheme());
      placeWater();
      if (range) { d.render(range); changed(); }
    } catch (e) { if (create === raster) throw e; return switchToRaster(e); }
    verify();
  }
  function placeWater() {
    const shouldShowWater = !!(underWater && current.water);
    water.replaceChildren(...(current.water ? [current.water] : []));
    if (shouldShowWater) underWater.after(water); else water.remove();
    if (current.water) current.setWaterVisible(shouldShowWater);
  }
  const verify = () => { if (current.getStatus() === "unreachable") switchToRaster("読めない"); };

  // 場所が決まる前に読み始める。使わない描き方の配信元へは、読みに行かない
  if (renderers[basemapKind] && basemapKind === "selfHosted") preload();
  attach(renderers[basemapKind] ?? raster);
  const colorScheme = () => current.colorScheme(readScheme());
  deviceScheme.addEventListener("change", colorScheme);
  new MutationObserver(colorScheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return { surface, text, credit: () => current.credit,
    render(next) { range = next; current.render(next); },
    // 地図を引くたびに呼ばれるので、替わったときだけ置き直す
    excludeMarkNames(next) { const text = JSON.stringify(next); if (markNames !== text) { markNames = text; current.excludeMarkNames?.(next); } },
    setWaterVisible(bottom) { if (underWater !== bottom) { underWater = bottom; placeWater(); } },
  };
}

export { TILE, ZOOM, createLayer, lay, clear, basemap };
globalThis.KonjakuBasemap = { TILE, ZOOM, createLayer, lay, clear, basemap };   // まだ globalThis から引いている側（画面の検査）のための橋
