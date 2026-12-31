// 地図の「映っている範囲」と「選んだ場所」が変わったことを、登録した受け手へ知らせる。
//   受け手が何をするかは知らない。見かたと年代の切り替えは、位置ではないので扱わない。
//   知らせる側（createPosition）は、地図の真ん中を持たない。いつも readPoint で読むので、地図とずれない。
//   真ん中を持つのは createCamera。こちらは、知らせない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuPosition

import { createPoint } from "../domain/point/point.js";

/**
 * @typedef {import("../domain/point/point.js").Point} Point
 *
 * @typedef {object} SelectedPlace
 * @property {"moving" | "selected"} state  moving は、次の場所を選んでいる途中。前の答えを消してよい合図ではない
 * @property {Point | null} point  いま答えを出している場所。moving のあいだは前の場所。まだ 1 つも選んでいなければ null
 * @property {AbortSignal | null} signal  次の場所が決まるか discard を呼ぶと、止まる。遅れて届いた答えは、これを見て捨てる
 *
 * @typedef {object} MapView  映っている範囲。知らせるたびに新しく作る
 * @property {number} left  左上の、地面での位置（縮尺 z の画素）
 * @property {number} top
 * @property {number} w  幅と高さ（画素）
 * @property {number} h
 * @property {number} z  縮尺
 * @property {number} coveredTop  地図の上の端から、検索欄に隠れる高さ
 */

/** 止まってから選んだと決めるまで（ミリ秒）。動かしているあいだは調べない。 */
const SETTLE_MS = 350;

const startTimer = (run, ms) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); };
// 受け手の間違いは、ほかの受け手を止めずに、ふつうの間違いとして外へ出す
const throwLater = (error) => setTimeout(() => { throw error; });

/** 知らせの口 1 つ。登録した受け手へ、値を届ける。 */
const createChannel = (reportTo = throwLater) => {
  // 知らせる口が落ちても、後ろの受け手へ届ける
  const report = (error) => { try { reportTo(error); } catch (failure) { throwLater(error); throwLater(failure); } };
  const listeners = new Set();
  let version = 0, current;
  const tell = (listener) => {
    try { Promise.resolve(listener(current)).catch(report); } catch (error) { report(error); }
  };
  return {
    publish(value) {
      const told = ++version;
      current = value;
      for (const listener of [...listeners]) {
        if (told !== version) return;   // 受け手の中で次の知らせが出た。古い値を、あとから届けない
        if (listeners.has(listener)) tell(listener);
      }
    },
    /** 登録した順に届く。もう知らせた値が在れば、すぐ届く。返すのは、解除する関数。 */
    subscribe(listener) {
      listeners.add(listener);
      if (version) tell(listener);
      return () => { listeners.delete(listener); };
    },
  };
};

// 地面の位置（縮尺 z の画素）と、画面の位置（地図の左上から）の行き来。印を置く所も、指した所を読む所も、ここを通す
/** @type {(view: MapView, ground: [number, number]) => [number, number]} */
export const toScreen = (view, [x, y]) => [x - view.left, y - view.top];
/** @type {(view: MapView, screen: [number, number]) => [number, number]} */
export const toGround = (view, [x, y]) => [view.left + x, view.top + y];

/**
 * 地図の真ん中を、縮尺ひとつの画素で持つ。動かしたあとに、描くことと、場所を選んだと決めることは、使う側がする。
 * @param {object} ports
 * @param {Point} ports.point  はじめの真ん中
 * @param {(point: Point) => { x: number, y: number }} ports.toPixel
 * @param {(pixel: { x: number, y: number }) => { lon: number, lat: number }} ports.toPoint
 */
const createCamera = ({ point: first, toPixel, toPoint }) => {
  let { x, y } = toPixel(first);
  return {
    /** いまの真ん中。世界の端より外へ動いていたら、経度は端で止める。 @returns {Point} */
    point() {
      const { lon, lat } = toPoint({ x, y });
      return createPoint({ lon: Math.max(-180, Math.min(180, lon)), lat });
    },
    /** その場所を真ん中にする。返すのは、移す前の真ん中から後の真ん中を引いた分。すべらせるときは、これだけずらして描き始める。 */
    moveTo(point) {
      const before = { x, y };
      ({ x, y } = toPixel(point));
      return { x: before.x - x, y: before.y - y };
    },
    /** 真ん中を、画素で動かす。 */
    moveBy(distance) { x += distance.x; y += distance.y; },
    /**
     * 映っている範囲。真ん中は、横は幅の半分、縦は aimY の所に来る。
     * @param {{ w: number, h: number, z: number, aimY: number, coveredTop: number, offset: { x: number, y: number } }} seen  offset は、すべりの残り
     * @returns {MapView}
     */
    viewOf: ({ w, h, z, aimY, coveredTop, offset }) => ({ left: x - w / 2 + offset.x, top: y - aimY + offset.y, w, h, z, coveredTop }),
  };
};

/**
 * 範囲を受ける物の一式を、名で入れ替える。名の意味は知らない。
 *   外してから登録するまでのあいだに、板を測り直して範囲を知らせられるように、2 つに分けてある。
 *   いま出している名をもう一度渡しても、何もしない。出ている物を、消して作り直さない。
 * @param {(listener: (view: MapView) => void) => (() => void)} onView
 * @param {Record<string, { draw: (view: MapView) => void, hide: () => void }[]>} layersOf  hide は、外したときに 1 回呼ぶ
 */
export const createLayerSwitch = (onView, layersOf) => {
  let shown = null, removals = [];
  const leave = (next) => {
    if (next === shown) return;
    for (const remove of removals) remove();
    shown = null; removals = [];
  };
  return {
    /** 次に出す名を渡す。いまの一式を外す。 */
    leave,
    /** 登録する。もう知らせた範囲が在れば、すぐ 1 回届く。 */
    enter(name) {
      if (name === shown) return;
      leave(name);
      shown = name;
      removals = layersOf[name].map(({ draw, hide }) => { const stop = onView(draw); return () => { stop(); hide(); }; });
    },
  };
};

/**
 * @param {object} ports
 * @param {() => Point} ports.readPoint  いまの地図の真ん中。決まった時に読む
 * @param {(run: () => void, ms: number) => (() => void)} [ports.startWait]  返すのは、待つのをやめる関数
 * @param {(error: unknown) => void} [ports.report]
 */
const createPosition = ({ readPoint, startWait = startTimer, report = throwLater }) => {
  const view = createChannel(report), place = createChannel(report);
  let cancelWait = () => {}, controller = null, point = null, selections = 0;

  const settleNow = () => {
    cancelWait();
    selections++;
    controller?.abort();
    controller = new AbortController();
    point = readPoint();
    place.publish({ state: "selected", point, signal: controller.signal });
  };
  const wait = () => { cancelWait(); cancelWait = startWait(settleNow, SETTLE_MS); };

  return {
    /** 映っている範囲。地図を描くたびに届く。 */
    onView: view.subscribe,
    /** 選んだ場所（SelectedPlace）。止まってから 1 回届く。 */
    onPlace: place.subscribe,
    showView: view.publish,
    /** 地図を動かし終えた。止まるのを待って、選んだと知らせる。 */
    settleLater() {
      const selection = ++selections;
      cancelWait();
      place.publish({ state: "moving", point, signal: controller?.signal ?? null });
      if (selection === selections) wait();   // 受け手の中で選び直されていたら、そちらに任せる
    },
    /** 開いたとき。待たずに知らせる。 */
    settleNow,
    /** 触られているあいだは、選んだと決めない。 */
    hold() { cancelWait(); },
    /** 離された。はじめから待ち直す。 */
    resume: wait,
    /** いま調べている場所の答えは、もう要らない。 */
    discard() { controller?.abort(); },
  };
};

export { createPosition, createCamera, createChannel, SETTLE_MS };
globalThis.KonjakuPosition = { createPosition, createCamera, createChannel, createLayerSwitch, toScreen, toGround, SETTLE_MS };   // globalThis から引いている側（検査）のための橋
