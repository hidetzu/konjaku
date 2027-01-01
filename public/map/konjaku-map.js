// 地図 <konjaku-map>。選んだ場所を真ん中に、空中写真と、その場所の ●、出典を置く。
//   何枚届いたかを数で知らせる。答え、見かた、写真の住所、画面の幅は知らない。id を持たず、1 画面に何枚も置ける。
//   中は 2 つ。振る舞い（何を敷くか、どの返事を数えるか。DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//   readonly は、利用者のクリック・指・矢印キーで動かない形。指はブラウザに任せ、ページの送りを止めない。画面からの頼みは効く。
//   いまは、この形だけ。readonly の無い形の操作は、まだ無い。
//
// 使い方: 画面の初めに defineMap() を 1 回呼ぶ。大きさは、画面の CSS が決める。器を測って合わせ、替わったら敷き直す。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineMap は、ブラウザだけ

import * as KonjakuGeo from "../domain/point/geo.js";
import { toMapCredit } from "../text/map-credit.js";
import { centerWindow, layTiles, pixelAt } from "./map-range.js";

/**
 * @typedef {{ lon: number, lat: number }} Point
 * @typedef {{ key: string, zoom: number, urlAt: (zoom: number, x: number, y: number) => string }} Photo  key は、どの写真か。同じ場所でも、key が違えば別の絵
 * @typedef {{ width: number, height: number }} Size
 * @typedef {"pending" | "loaded" | "failed"} Arrival
 * @typedef {{ x: number, y: number, url: string, left: string, top: string, width: string, height: string, arrival: Arrival }} Tile
 * @typedef {{ key: string, loaded: number, failed: number, total: number, center: Arrival }} PhotoArrive  center は、選んだ場所が乗っている 1 枚
 */

// ---- 振る舞い ----

const TILE = 256;

// 1 対 1。器の大きさの分だけ敷く。端がタイルの境にちょうど重なったら、隣の 1 列も頼む（すぐ動かせるように）
const layActualSize = ({ left, top, width, height }) => {
  const placed = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + height) / TILE); y++)
      placed.push({ x, y, left: `${x * TILE - left}px`, top: `${y * TILE - top}px`, width: `${TILE}px`, height: `${TILE}px` });
  return placed;
};
// 切り取る広さを決めて、器に合わせて伸ばす。1 画素も掛からない枚は頼まない
const layStretched = (frame, zoom) => layTiles(frame, zoom).map(({ x, y, left, top, width, height }) => (
  { x, y, left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }));

/**
 * @param {object} ports
 * @param {(shown: { tiles: Tile[], aimY: number | null, credit: { label: string, href: string } | null }) => void} ports.draw  いま要る絵の全部、印の高さ、出典。同じ 1 枚は、同じ物を渡す。もう在る絵は、この中で arrive を呼んでよい
 * @param {() => Size} ports.measure  器の大きさ。覚えておくと、高さと印が一緒に替わったときに、要らない枚まで頼む
 * @param {(detail: PhotoArrive) => void} ports.tell
 */
const createMapBehavior = ({ draw, measure, tell }) => {
  let center = null, photo = null, span = null, aimY = null, size = null;   // size は、いま敷いてある大きさ
  let tiles = new Map(), isRunning = false, isDrawing = false;

  const place = () => {
    if (!photo || !center) return [];
    if (span) return layStretched(centerWindow(pixelAt(center, photo.zoom), span), photo.zoom);
    size = measure();
    if (!size.width || !size.height) return [];   // 隠れていて、測れない
    const { x, y } = KonjakuGeo.position(center, photo.zoom);
    return layActualSize({ left: x * TILE - size.width / 2, top: y * TILE - (aimY ?? size.height / 2), ...size });
  };
  const report = () => {
    if (!photo || !center) return;
    const all = [...tiles.values()], count = (arrival) => all.filter((tile) => tile.arrival === arrival).length;
    const at = KonjakuGeo.position(center, photo.zoom), x = Math.floor(at.x), y = Math.floor(at.y);
    tell({ key: photo.key, loaded: count("loaded"), failed: count("failed"), total: all.length,
      center: all.find((tile) => tile.x === x && tile.y === y)?.arrival ?? "pending" });
  };
  const sync = () => {
    if (!isRunning) return;
    const next = new Map();
    for (const spot of place()) {
      const id = [photo.key, photo.zoom, spot.x, spot.y].join("/"), known = tiles.get(id);
      next.set(id, known ? Object.assign(known, spot) : { ...spot, url: photo.urlAt(photo.zoom, spot.x, spot.y), arrival: "pending" });
    }
    tiles = next;
    isDrawing = true;
    try { draw({ tiles: [...tiles.values()], aimY, credit: toMapCredit({ hasPhoto: !!photo }) }); } finally { isDrawing = false; }
    report();
  };

  return {
    /** 真ん中の場所。 @param {Point} point */
    moveTo(point) { center = point; sync(); },
    /** 何を見せるか。渡した物だけが替わる。photo が null なら、写真をしまう。 @param {{ photo?: Photo | null, span?: Size | null }} next */
    show(next) { ({ photo, span } = { photo, span, ...next }); sync(); },
    /** 印の高さ。null なら、縦の真ん中。 @param {number | null} next */
    setAim(next) { if (next !== aimY) { aimY = next; sync(); } },
    /** 器の大きさが替わったかもしれない。替わっていなければ、何もしない。 */
    resize() { const next = measure(); if (!span && (next.width !== size?.width || next.height !== size?.height)) sync(); },
    /** 読めなかった絵だけを、頼み直す。 */
    reload() { for (const [id, tile] of tiles) if (tile.arrival === "failed") tiles.delete(id); sync(); },
    /** 1 枚の返事。もう敷いていない 1 枚（前の年代、前の場所）の返事は捨てる。 @param {Tile} tile @param {Arrival} arrival */
    arrive(tile, arrival) {
      if (![...tiles.values()].includes(tile)) return;
      tile.arrival = arrival;
      if (!isDrawing) report();
    },
    /** 画面に付いた。付く前に頼まれた物も、ここから敷く。 */
    start() { isRunning = true; sync(); },
    /** 画面から外れた。敷いた絵は捨てる。頼まれたことは覚えていて、付け直したら敷き直す。 */
    stop() { isRunning = false; tiles = new Map(); },
  };
};

// ---- 要素 ----

const TAG = "konjaku-map";
const createPart = (className, style, ...inside) => {
  const part = document.createElement("div");
  part.className = className; part.style.cssText = style; part.append(...inside);
  return part;
};
/** 出典のリンク。部品を使わない小さな地図も、ここから作る。見た目は、使う画面の CSS。 @param {{ label: string, href: string }} credit */
const createCreditLink = ({ label, href }) => {
  const link = document.createElement("a"), text = document.createElement("span");
  link.className = "frame__cite"; link.href = href; link.target = "_blank"; link.rel = "noopener";
  text.className = "frame__citeText"; text.textContent = label; link.append(text);
  return link;
};

/**
 * 要素を登録する。2 回呼んでもよい。
 * 属性（付けたときに読む）:
 *   readonly        利用者の操作では動かない。出典は、一覧へのリンクを 1 本出す
 *   loading="lazy"  見えるまで頼まない
 *   label="…"       ● の上に出す札の字。無ければ ● だけ
 * イベント（親へは上がらない）:
 *   photo-arrive    頼んだときと、1 枚の返事のたびに出る。detail は PhotoArrive
 */
const defineMap = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #images = new Map();
    #photoLayer = null;
    #marks = [];
    #creditBox = null;
    #credit = null;   // いま出している出典
    #boxes = [];   // 下が絵、上が印と出典。重なりは、この 2 つの順だけで決まる。絵を足すときは、下へ
    #listening = null;
    #sizes = null;
    #behavior = createMapBehavior({ draw: (shown) => this.#draw(shown), measure: () => ({ width: this.clientWidth, height: this.clientHeight }),
      tell: (detail) => this.dispatchEvent(new CustomEvent("photo-arrive", { detail })) });

    connectedCallback() {
      const label = this.getAttribute("label"), whole = "position:absolute;inset:0";
      this.#listening = new AbortController();
      this.#photoLayer = createPart("layer", `${whole};overflow:hidden`);
      this.#photoLayer.dataset.layer = "photo";
      this.#marks = [createPart("me", "position:absolute;left:50%;transform:translate(-50%,-50%)")];
      if (label !== null) { this.#marks.push(createPart("me-label", "position:absolute", label)); }
      this.#creditBox = createPart("", "pointer-events:auto"); this.#credit = null;
      this.#boxes = [createPart("", whole, this.#photoLayer), createPart("", `${whole};pointer-events:none`, ...this.#marks, this.#creditBox)];
      this.append(...this.#boxes);
      this.#sizes = new ResizeObserver(() => this.#behavior.resize());
      this.#sizes.observe(this);
      this.#behavior.start();
    }
    disconnectedCallback() {
      this.#listening.abort(); this.#sizes.disconnect(); this.#behavior.stop();
      for (const box of this.#boxes) box.remove();
      this.#images.clear();
    }

    /** 真ん中の場所。 @param {Point} point */
    moveTo(point) { this.#behavior.moveTo(point); }
    /** 何を見せるか。渡した物だけが替わる。span を渡すと、その広さ（タイルの画素）を器に合わせて伸ばす。無ければ 1 対 1。 @param {{ photo?: Photo | null, span?: Size | null }} next */
    show(next) { this.#behavior.show(next); }
    /** 印の高さ（上の端から px）。null なら、縦の真ん中。span を渡した地図では、いつも真ん中。 @param {number | null} aimY */
    setAim(aimY) { this.#behavior.setAim(aimY); }
    /** 読めなかった絵だけを、頼み直す。 */
    reloadPhoto() { this.#behavior.reload(); }

    #draw({ tiles, aimY, credit }) {
      if (this.hasAttribute("readonly") && this.#credit !== credit) {   // 同じなら作り直さない。焦点が飛ぶ
        this.#credit = credit; this.#creditBox.replaceChildren(...(credit ? [createCreditLink(credit)] : []));
      }
      for (const mark of this.#marks) mark.style.top = aimY === null ? "50%" : `${aimY}px`;
      for (const tile of tiles) {
        const image = this.#images.get(tile) ?? this.#request(tile);
        for (const side of ["left", "top", "width", "height"]) image.style[side] = tile[side];
      }
      const needed = new Set(tiles);
      for (const [tile, image] of this.#images) if (!needed.has(tile)) { image.remove(); this.#images.delete(tile); }
    }
    #request(tile) {
      const image = new Image(), signal = this.#listening.signal;
      const settle = (arrival) => { image.hidden = arrival === "failed"; this.#behavior.arrive(tile, arrival); };   // 隠さないと、灰色の枠が残る
      image.alt = ""; image.style.position = "absolute";
      if (this.getAttribute("loading") === "lazy") image.loading = "lazy"; else image.decoding = "async";
      image.addEventListener("load", () => settle("loaded"), { signal });
      image.addEventListener("error", () => settle("failed"), { signal });
      image.src = tile.url;
      this.#photoLayer.append(image);
      this.#images.set(tile, image);
      if (image.complete && image.naturalWidth) settle("loaded");   // ブラウザが持っていた。合図を待つと、届いた絵を、まだだと言う間ができる
      return image;
    }
  });
};

export { createCreditLink, createMapBehavior, defineMap };
