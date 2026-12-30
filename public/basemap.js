// 地図の下地（淡色地図）と、タイルの絵を敷くやり方を持つ、ただ 1 か所。
//
// なぜ分けたか:
//   下地を薄くする・差し替えるときに、写真・塗り・印を描く側まで直さずに済むように。
//
// どこを映すか（中心・左上・倍率）は、ここでは決めない。頼まれた範囲に敷くだけ。
//   下地が座標を持つと、同じ計算が 2 つになり、印とずれる。
//
// 押しは受けない。受けるのは #map だけ（top.js の「動かす」）。
//   絵が受けると、マウスで引いたとき、ブラウザが画像のドラッグとして取り上げ、地図が途中で止まる。
//
// 環境: ブラウザだけ。<script src="./basemap.js"></script> → globalThis.KonjakuBasemap
(function (g) {
  "use strict";

  const TILE = 256;

  // タイルの絵を入れる層。名 は、画面と検査が見分けるための名前（data-layer）。
  const 層を作る = (名) => {
    const el = document.createElement("div");
    el.className = "layer";
    el.dataset.layer = 名;
    return { el, 絵: new Map() };
  };

  // 範囲 { left, top, w, h, z } に映るタイルだけを敷き、外れた絵は消す。
  //   印 は、同じ場所でも別の絵になるものを分ける字（写真の年代）。
  //   変わった は、絵が届いたか、届かなかったときに呼ぶ。
  function 敷く(層, { left, top, w, h, z }, { 印 = "", url, 変わった = null }) {
    const 要る = new Set();
    for (let x = Math.floor(left / TILE); x <= Math.floor((left + w) / TILE); x++)
      for (let y = Math.floor(top / TILE); y <= Math.floor((top + h) / TILE); y++) {
        const k = `${印}/${z}/${x}/${y}`; 要る.add(k);
        let img = 層.絵.get(k);
        if (!img) {
          img = new Image();
          img.decoding = "async"; img.loading = "eager"; img.alt = "";
          img.onload = img.onerror = 変わった;
          img.src = url(z, x, y);
          層.el.appendChild(img);
          層.絵.set(k, img);
        }
        img.style.left = `${x * TILE - left}px`;
        img.style.top = `${y * TILE - top}px`;
      }
    for (const [k, img] of 層.絵) if (!要る.has(k)) { img.remove(); 層.絵.delete(k); }
  }

  const 空にする = (層) => { for (const img of 層.絵.values()) img.remove(); 層.絵.clear(); };

  // 下地。渡し口は「面」と「字」の 2 つ。塗りや写真は、面の上・字の下に入れる。
  //   淡色地図は、面と字が 1 枚の絵なので、字は無い（null）。
  function 下地() {
    const 面 = 層を作る("base");
    return { 面: 面.el, 字: null,
      描く: (範囲) => 敷く(面, 範囲, { url: (z, x, y) => `${g.Konjaku.GSI}/pale/${z}/${x}/${y}.png` }) };
  }

  g.KonjakuBasemap = { TILE, 層を作る, 敷く, 空にする, 下地 };
})(window);
