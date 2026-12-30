// 土地の高さを、地図に薄い色で重ねる。渡された 2 つの器の中だけを触る。
//
//   const 高さ = createNearHeight(層の器, 説明の器, 言葉, 読む, 変わった);
//     言葉 は、説明に出す { 名, 低い, 高い }
//     読む(z, x, y) は標高タイル 1 枚。verify.js の loadImage の返り（{ state, image }）をそのまま渡す
//     変わった() は、色が出たか消えたときに呼ぶ（出典の字を合わせるため）
//   高さ.出す("kanazawa", { left, top, w, h, z });   地図を動かすたびに、同じ形で呼ぶ
//     段の無い道と null では、消す
//
// 段を決めてある散歩道でだけ出す。段は、その町の高い所と低い所が分かれるように選んだもので、
//   ほかの町に当てると、町じゅうが 1 色になる。知らない道なら、読み込みもしない。
//
// 映っている所を 1 枚でも読めなければ、色も説明も出さない。
//   残りだけ塗ると、色の無い所が「低い所」に見える。
// 値の無い所は塗らない。
(function (g) {
  "use strict";

  const TILE = 256;
  // 標高（m）の段。この値より低ければ、その番目の色。最後の色は上限なし
  const 段 = { kanazawa: [10, 15, 20, 25, 30, 40, 50] };
  const 色数 = 8, 濃さ = .4;
  // 10m メッシュの標高タイル（PNG）は縮尺 14 まで
  const 最大 = 14, 無し = 2 ** 23, 多すぎ = 60;

  const 作る = (tag, cls, 字) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (字 != null) e.textContent = 字;
    return e;
  };

  // 標高タイルの 1 画素。x = R·2^16 + G·2^8 + B。2^23 は「値が無い」、それより大きければ海面より低い。0.01m 単位
  const 標高 = (r, gg, b) => {
    const x = r * 65536 + gg * 256 + b;
    return x === 無し ? null : (x < 無し ? x : x - 2 ** 24) * .01;
  };

  g.createNearHeight = (層の器, 説明の器, 言葉, 読む, 変わった = () => {}) => {
    const 層 = 作る("div", "near-height"), 控え = new Map();
    let 道 = null, 範囲 = null, 色 = [];

    const 色を読む = () => {
      const e = 作る("i");
      層の器.append(e);
      色 = Array.from({ length: 色数 }, (_, i) => {
        e.style.color = `var(--height-${i + 1})`;
        return getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number);
      });
      e.remove();
    };

    // 何番目の色か。0 は「塗らない」。色みが替わっても、読み直さずに塗れるように控える
    const 見分ける = (画素) => {
      const 番 = new Uint8Array(TILE * TILE), 境 = 段[道];
      for (let i = 0; i < 番.length; i++) {
        const h = 画素[i * 4 + 3] ? 標高(画素[i * 4], 画素[i * 4 + 1], 画素[i * 4 + 2]) : null;
        if (h === null) continue;
        let n = 0;
        while (n < 境.length && h >= 境[n]) n++;
        番[i] = n + 1;
      }
      return 番;
    };
    const 塗る = (t) => {
      const p = t.el.getContext("2d"), d = p.createImageData(TILE, TILE);
      for (let i = 0; i < t.番.length; i++) {
        const c = 色[t.番[i] - 1];
        if (c) { d.data[i * 4] = c[0]; d.data[i * 4 + 1] = c[1]; d.data[i * 4 + 2] = c[2]; d.data[i * 4 + 3] = 255; }
      }
      p.putImageData(d, 0, 0);
    };

    async function 入れる(t, z, x, y) {
      try {
        const r = await 読む(z, x, y);
        t.state = r.state;
        if (r.image) {
          const c = new OffscreenCanvas(TILE, TILE).getContext("2d", { willReadFrequently: true });
          c.drawImage(r.image, 0, 0);
          t.番 = 見分ける(c.getImageData(0, 0, TILE, TILE).data);
          塗る(t);
        }
      } catch (e) {
        console.warn("土地の高さを出せない", e);
        t.state = "unreachable";
      }
      if ([...控え.values()].includes(t)) 置く();   // 待つ間に消したものは、もう出さない
    }

    function 説明() {
      const 箱 = 作る("div", "near-height-key"), 目盛 = 作る("p", "near-height-key__scale"), 帯 = 作る("span", "near-height-key__bar");
      帯.setAttribute("aria-hidden", "true");
      帯.append(...Array.from({ length: 色数 }, (_, i) => {
        const e = 作る("i"); e.style.background = `var(--height-${i + 1})`; e.style.opacity = 濃さ; return e;
      }));
      目盛.append(作る("span", "", 言葉.低い), 帯, 作る("span", "", 言葉.高い));
      箱.append(作る("p", "near-height-key__name", 言葉.名), 目盛);
      return 箱;
    }

    // 映っている分が全部そろい、色が 1 つでも在るときだけ見せる
    function 置く() {
      if (!範囲) return;
      const { left, top, w, h, z } = 範囲, 段差 = Math.max(0, z - 最大), S = TILE * 2 ** 段差, 要る = new Set();
      for (let x = Math.floor(left / S); x <= Math.floor((left + w) / S); x++)
        for (let y = Math.floor(top / S); y <= Math.floor((top + h) / S); y++) {
          const 鍵 = `${z - 段差}/${x}/${y}`; 要る.add(鍵);
          let t = 控え.get(鍵);
          if (!t) {
            t = { state: "pending", el: 作る("canvas", "near-height__tile") };
            t.el.width = t.el.height = TILE;
            控え.set(鍵, t);
            入れる(t, z - 段差, x, y);
          }
          t.el.style.cssText = `left:${x * S - left}px;top:${y * S - top}px;width:${S}px;height:${S}px`;
          if (!t.el.isConnected) 層.append(t.el);
        }
      const 映る = [...要る].map((k) => 控え.get(k));
      // 外れた所は外す。読めなかった所と、増えすぎた分は忘れる（戻ってきたら読み直す）
      for (const [k, t] of 控え) if (!要る.has(k)) { t.el.remove(); if (t.state === "unreachable" || 控え.size > 多すぎ) 控え.delete(k); }
      const ある = (s) => 映る.some((t) => t.state === s);
      const state = ある("unreachable") ? "unreachable" : ある("pending") ? "pending" : ある("ok") ? "ok" : "absent";
      // 動かして新しい所を読んでいる間は、前から出ている色を消さない。はじめの 1 回だけ、そろうまで待つ
      const 見せる = state === "ok" || (state === "pending" && !層.hidden);
      const 替わる = 層.hidden === 見せる;
      層.dataset.state = state;
      層.hidden = !見せる;
      層.style.opacity = 濃さ;
      if (!見せる) 説明の器.replaceChildren();
      else if (!説明の器.firstChild) 説明の器.append(説明());
      if (替わる) 変わった();
    }

    const 消す = () => {
      if (!道) return;
      道 = 範囲 = null;
      控え.clear(); 層.replaceChildren(); 層.remove(); 説明の器.replaceChildren();
      変わった();
    };

    // 色は画素に焼いてあるので、明暗が替わったら塗り直す。読み直しはしない
    const 塗り直す = () => { if (道) { 色を読む(); for (const t of 控え.values()) if (t.番) 塗る(t); } };
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", 塗り直す);
    new MutationObserver(塗り直す).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return {
      出す(次の道, 次の範囲) {
        if (!Object.hasOwn(段, 次の道)) return 消す();
        if (道 !== 次の道) {
          消す();
          道 = 次の道; 層.hidden = true;
          層の器.append(層); 色を読む();
        }
        範囲 = 次の範囲;
        置く();
      },
    };
  };
})(window);
