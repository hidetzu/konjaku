// 地図の下地と、タイルの絵を敷くやり方を持つ、ただ 1 か所。
//   下地を何で描くか（ベクトル・画像）も、ここが決める。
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
// 環境: ブラウザだけ。描き方（basemap-vector.js）のあとに読む。<script src="./basemap.js"></script> → globalThis.KonjakuBasemap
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

  // ---- 描き方 ----
  // 描き方の口。作る({ 変わった }) が、次を返す。
  //   面・字・水           置く物。字と水は、別に無ければ null。水は、水の所だけの絵（面に色を重ねるとき、その上に置く）
  //   水を出す(する)       水の絵を作る・消す。水が null なら、呼ばれない
  //   描く({ left, top, w, h, z, 上, photoMode })   置く・動かす・縮尺・大きさを、これ 1 つで受ける。上 は、上から隠れている高さ。photoMode なら、字は駅・町・寺社の名だけ
  //   印の名を除く([{ 文, x, y }])   地図の上の印が名を出している所。同じ名の字を出さない。字が無ければ、持たない
  //   色み("light"|"dark") 画面の明暗が替わった
  //   様子()               "pending" ／ "ok" ／ "unreachable"。替わったら 変わった() を呼ぶ。
  //                        データに無いタイルは「無い」と読めたので ok のうち
  //   出典                 { 文, 加工 }。加工 は、手を加えて描いているか
  //   片づける()
  // 使う描き方は、次の 1 行で決める。ほかのコードは、どれなのかを知らない。
  const 使う = "自前";
  const 描き方 = { 画像, 自前: g.KonjakuBasemapVector?.作る };

  if (使う === "自前") g.KonjakuBasemapVector?.先に読む?.();   // 使わない描き方の配信元へは、読みに行かない

  // 淡色地図の画像。面と字が 1 枚の絵なので、字は無い。色みも替わらない。
  //   ほかの描き方が読めないときの、戻る先でもある。画像も読めなければ、その先は無い（いままでと同じ）。
  function 画像() {
    const 層 = 層を作る("pale");
    return { 面: 層.el, 字: null, 水: null, 出典: { 文: g.KonjakuWords.下地の出典.画像, 加工: false },
      描く: (範囲) => 敷く(層, 範囲, { url: (z, x, y) => `${g.Konjaku.GSI}/pale/${z}/${x}/${y}.png` }),
      色み() {}, 様子: () => "ok", 片づける: () => 層.el.remove() };
  }

  // 下地。渡し口は「面」と「字」の 2 つ。塗りや写真は、面の上・字の下に入れる。
  //   水は、面に色を重ねて水の青が沈むときだけ、水を出す(その色の要素) で、すぐ上に差し込む。やめるときは 水を出す(null)。
  //   要らないあいだと、画像の地図では、層ごと置かない（空の層が上に在ると、ほかの層が押しを受けても気づけない）。
  //   描き方が読めないと言ったら、丸ごと画像へ替える。混ぜると、同じ画面に 2 つの描き方が並ぶ。
  //   替えたら、開き直すまで画像のまま。出典も替わるので、変わった() で知らせる。
  function 下地({ 変わった }) {
    const 面 = 層を作る("base").el, 字 = 層を作る("base-text").el, 水 = 層を作る("base-water").el;
    const 端末 = matchMedia("(prefers-color-scheme: dark)");
    const 明暗 = () => document.documentElement.dataset.theme || (端末.matches ? "dark" : "light");
    let いま = null, 範囲 = null, 水の下 = null, 印の名 = "[]";

    function 画像へ(理由) { console.warn("下地を画像の地図へ戻した", 理由); 差す(画像); }
    function 差す(作る) {
      いま?.片づける();
      let d = null;
      try {
        d = 作る({ 変わった: () => { if (d && d === いま) 確かめる(); } });
        いま = d;
        面.replaceChildren(d.面);
        字.replaceChildren(...(d.字 ? [d.字] : []));
        d.色み(明暗());
        水を置く();
        if (範囲) { d.描く(範囲); 変わった(); }
      } catch (e) { if (作る === 画像) throw e; return 画像へ(e); }
      確かめる();
    }
    function 水を置く() {
      const 出す = !!(水の下 && いま.水);
      水.replaceChildren(...(いま.水 ? [いま.水] : []));
      if (出す) 水の下.after(水); else 水.remove();
      if (いま.水) いま.水を出す(出す);
    }
    const 確かめる = () => { if (いま.様子() === "unreachable") 画像へ("読めない"); };

    差す(描き方[使う] ?? 画像);
    const 色み = () => いま.色み(明暗());
    端末.addEventListener("change", 色み);
    new MutationObserver(色み).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return { 面, 字, 出典: () => いま.出典,
      描く(次) { 範囲 = 次; いま.描く(次); },
      // 地図を引くたびに呼ばれるので、替わったときだけ置き直す
      印の名を除く(次) { const 字 = JSON.stringify(次); if (印の名 !== 字) { 印の名 = 字; いま.印の名を除く?.(次); } },
      水を出す(下) { if (水の下 !== 下) { 水の下 = 下; 水を置く(); } },
    };
  }

  g.KonjakuBasemap = { TILE, 層を作る, 敷く, 空にする, 下地 };
})(window);
