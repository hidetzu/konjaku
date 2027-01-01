// 土地の高さを、地図に薄い色で重ねる。渡された 2 つの器の中だけを触る。どこの高さか、どこから読んだかは知らない。
//
//   const height = createNearHeight(layerHost, descriptionHost, words, { readLevels, combineStates, onChange });
//     words                         説明に出す { name, lowLabel, highLabel }
//     readLevels(cell, boundaries) 1 枚を読む。返りは { state, levels }。levels は画素ごとの何番目の色か（0 は塗らない）で、読めなければ null
//     combineStates(states)         映っている枚の state を 1 つにまとめる。色を見せるのは ok のときだけ
//     onChange()                    色が出たか消えたときに呼ぶ（出典の字を合わせるため）
//   height.show(boundaries, cells);   地図を動かすたびに呼ぶ。boundaries は段の境で、null なら消す
//     cells は、映っている枚の { key, left, top, size }。key が同じなら、読み直さない
//
const TILE = 256;
const COLOR_COUNT = 8, opacity = .4, TOO_MANY = 60;

const create = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export const createNearHeight = globalThis.createNearHeight = (layerHost, descriptionHost, words, { readLevels, combineStates, onChange = () => {} }) => {
  const layer = create("div", "near-height"), cache = new Map();
  let boundaries = null, cells = [], colors = [];

  const readColors = () => {
    const e = create("i");
    layerHost.append(e);
    colors = Array.from({ length: COLOR_COUNT }, (_, i) => {
      e.style.color = `var(--height-${i + 1})`;
      return getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number);
    });
    e.remove();
  };

  const paint = (t) => {
    const p = t.el.getContext("2d"), d = p.createImageData(TILE, TILE);
    for (let i = 0; i < t.levels.length; i++) {
      const c = colors[t.levels[i] - 1];
      if (c) { d.data[i * 4] = c[0]; d.data[i * 4 + 1] = c[1]; d.data[i * 4 + 2] = c[2]; d.data[i * 4 + 3] = 255; }
    }
    p.putImageData(d, 0, 0);
  };

  async function insert(t, cell) {
    try {
      const { state, levels } = await readLevels(cell, boundaries);
      t.state = state;
      if (levels) { t.levels = levels; paint(t); }   // 色みが替わっても、読み直さずに塗れるように控える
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
    for (const cell of cells) {
      let t = cache.get(cell.key);
      if (!t) {
        t = { state: "pending", el: create("canvas", "near-height__tile") };
        t.el.width = t.el.height = TILE;
        cache.set(cell.key, t);
        insert(t, cell);
      }
      t.el.style.cssText = `left:${cell.left}px;top:${cell.top}px;width:${cell.size}px;height:${cell.size}px`;
      if (!t.el.isConnected) layer.append(t.el);
    }
    const neededKeys = new Set(cells.map(({ key }) => key));
    // 外れた所は外す。読めなかった所と、増えすぎた分は忘れる（戻ってきたら読み直す）
    for (const [k, t] of cache) if (!neededKeys.has(k)) { t.el.remove(); if (t.state === "unreachable" || cache.size > TOO_MANY) cache.delete(k); }
    const state = combineStates(cells.map(({ key }) => cache.get(key).state));
    // 動かして新しい所を読んでいる間は、前から出ている色を消さない。はじめの 1 回だけ、そろうまで待つ
    const shouldReveal = state === "ok" || (state === "pending" && !layer.hidden);
    const willSwitch = layer.hidden === shouldReveal;
    layer.dataset.state = state;
    layer.hidden = !shouldReveal;
    layer.style.opacity = opacity;
    if (!shouldReveal) descriptionHost.replaceChildren();
    else if (!descriptionHost.firstChild) descriptionHost.append(description());
    if (willSwitch) onChange();
  }

  const erase = () => {
    if (!boundaries) return;
    boundaries = null; cells = [];
    cache.clear(); layer.replaceChildren(); layer.remove(); descriptionHost.replaceChildren();
    onChange();
  };

  // 色は画素に焼いてあるので、明暗が替わったら塗り直す。読み直しはしない
  const repaint = () => { if (boundaries) { readColors(); for (const t of cache.values()) if (t.levels) paint(t); } };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  return {
    show(nextBoundaries, nextCells) {
      if (!nextBoundaries) return erase();
      if (boundaries !== nextBoundaries) {
        erase();
        boundaries = nextBoundaries; layer.hidden = true;
        layerHost.append(layer); readColors();
      }
      cells = nextCells;
      syncTiles();
    },
  };
};
