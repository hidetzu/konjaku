// 土地の高さを、地図に薄い色で重ねる。渡された 2 つの器の中だけを触る。
//
//   const 高さ = createNearHeight(層の器, 説明の器, 言葉, 読む, 変わった);
//     言葉 は、説明に出す { 名, 低い, 高い }
//     読む(z, x, y) は標高タイル 1 枚。verify.js の loadImage の返り（{ state, image }）をそのまま渡す
//     changed() は、色が出たか消えたときに呼ぶ（出典の字を合わせるため）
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
  const LEVELS = { kanazawa: [10, 15, 20, 25, 30, 40, 50] };
  const COLOR_COUNT = 8, opacity = .4;
  // 10m メッシュの標高タイル（PNG）は縮尺 14 まで
  const max = 14, NONE = 2 ** 23, TOO_MANY = 60;

  const create = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // 標高タイルの 1 画素。x = R·2^16 + G·2^8 + B。2^23 は「値が無い」、それより大きければ海面より低い。0.01m 単位
  const elevation = (r, gg, b) => {
    const x = r * 65536 + gg * 256 + b;
    return x === NONE ? null : (x < NONE ? x : x - 2 ** 24) * .01;
  };

  g.createNearHeight = (layerHost, descriptionHost, words, loadHeight, changed = () => {}) => {
    const layer = create("div", "near-height"), cache = new Map();
    let datasetPath = null, range = null, colors = [];

    const readColors = () => {
      const e = create("i");
      layerHost.append(e);
      colors = Array.from({ length: COLOR_COUNT }, (_, i) => {
        e.style.color = `var(--height-${i + 1})`;
        return getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number);
      });
      e.remove();
    };

    // 何番目の色か。0 は「塗らない」。色みが替わっても、読み直さずに塗れるように控える
    const classify = (pixels) => {
      const levelNumbers = new Uint8Array(TILE * TILE), boundary = LEVELS[datasetPath];
      for (let i = 0; i < levelNumbers.length; i++) {
        const h = pixels[i * 4 + 3] ? elevation(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]) : null;
        if (h === null) continue;
        let n = 0;
        while (n < boundary.length && h >= boundary[n]) n++;
        levelNumbers[i] = n + 1;
      }
      return levelNumbers;
    };
    const paint = (t) => {
      const p = t.el.getContext("2d"), d = p.createImageData(TILE, TILE);
      for (let i = 0; i < t.number.length; i++) {
        const c = colors[t.number[i] - 1];
        if (c) { d.data[i * 4] = c[0]; d.data[i * 4 + 1] = c[1]; d.data[i * 4 + 2] = c[2]; d.data[i * 4 + 3] = 255; }
      }
      p.putImageData(d, 0, 0);
    };

    async function insert(t, z, x, y) {
      try {
        const r = await loadHeight(z, x, y);
        t.state = r.state;
        if (r.image) {
          const c = new OffscreenCanvas(TILE, TILE).getContext("2d", { willReadFrequently: true });
          c.drawImage(r.image, 0, 0);
          t.number = classify(c.getImageData(0, 0, TILE, TILE).data);
          paint(t);
        }
      } catch (e) {
        console.warn("土地の高さを出せない", e);
        t.state = "unreachable";
      }
      if ([...cache.values()].includes(t)) syncTiles();   // 待つ間に消したものは、もう出さない
    }

    function description() {
      const box = create("div", "near-height-key"), tick = create("p", "near-height-key__scale"), band = create("span", "near-height-key__bar");
      band.setAttribute("aria-hidden", "true");
      band.append(...Array.from({ length: COLOR_COUNT }, (_, i) => {
        const e = create("i"); e.style.background = `var(--height-${i + 1})`; e.style.opacity = opacity; return e;
      }));
      tick.append(create("span", "", words.lowLabel), band, create("span", "", words.highLabel));
      box.append(create("p", "near-height-key__name", words.name), tick);
      return box;
    }

    // 映っている分が全部そろい、色が 1 つでも在るときだけ見せる
    function syncTiles() {
      if (!range) return;
      const { left, top, w, h, z } = range, step = Math.max(0, z - max), S = TILE * 2 ** step, neededKeys = new Set();
      for (let x = Math.floor(left / S); x <= Math.floor((left + w) / S); x++)
        for (let y = Math.floor(top / S); y <= Math.floor((top + h) / S); y++) {
          const key = `${z - step}/${x}/${y}`; neededKeys.add(key);
          let t = cache.get(key);
          if (!t) {
            t = { state: "pending", el: create("canvas", "near-height__tile") };
            t.el.width = t.el.height = TILE;
            cache.set(key, t);
            insert(t, z - step, x, y);
          }
          t.el.style.cssText = `left:${x * S - left}px;top:${y * S - top}px;width:${S}px;height:${S}px`;
          if (!t.el.isConnected) layer.append(t.el);
        }
      const inView = [...neededKeys].map((k) => cache.get(k));
      // 外れた所は外す。読めなかった所と、増えすぎた分は忘れる（戻ってきたら読み直す）
      for (const [k, t] of cache) if (!neededKeys.has(k)) { t.el.remove(); if (t.state === "unreachable" || cache.size > TOO_MANY) cache.delete(k); }
      const exists = (s) => inView.some((t) => t.state === s);
      const state = exists("unreachable") ? "unreachable" : exists("pending") ? "pending" : exists("ok") ? "ok" : "absent";
      // 動かして新しい所を読んでいる間は、前から出ている色を消さない。はじめの 1 回だけ、そろうまで待つ
      const shouldReveal = state === "ok" || (state === "pending" && !layer.hidden);
      const willSwitch = layer.hidden === shouldReveal;
      layer.dataset.state = state;
      layer.hidden = !shouldReveal;
      layer.style.opacity = opacity;
      if (!shouldReveal) descriptionHost.replaceChildren();
      else if (!descriptionHost.firstChild) descriptionHost.append(description());
      if (willSwitch) changed();
    }

    const erase = () => {
      if (!datasetPath) return;
      datasetPath = range = null;
      cache.clear(); layer.replaceChildren(); layer.remove(); descriptionHost.replaceChildren();
      changed();
    };

    // 色は画素に焼いてあるので、明暗が替わったら塗り直す。読み直しはしない
    const repaint = () => { if (datasetPath) { readColors(); for (const t of cache.values()) if (t.number) paint(t); } };
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
    new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return {
      show(nextPath, nextRange) {
        if (!Object.hasOwn(LEVELS, nextPath)) return erase();
        if (datasetPath !== nextPath) {
          erase();
          datasetPath = nextPath; layer.hidden = true;
          layerHost.append(layer); readColors();
        }
        range = nextRange;
        syncTiles();
      },
    };
  };
})(window);
