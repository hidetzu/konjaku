// 地図に触る手。いまの状態は 1 つで、待つ・触れている・引いている・すべる のどれか。同じ合図でも、することは状態が決める。
//   動かすのは地図の真ん中だけ。場所を選ぶ、印を見分ける、続けて 2 回押したかを見るのは、使う側がする。
//   矢印キーは状態に入れない。指と同時に押せるので、別に覚え、すべりを見えている所で止めてから動かす。
//
// すべるあいだ、地図の真ん中はもう着く所に在る。描くときだけ、残っている分（offset）をずらす。
//
// 環境: ブラウザと Node。import で読む。画面には触らない

import * as KonjakuTap from "./tap.js";

/**
 * @typedef {{ x: number, y: number }} Distance  画面の画素
 * @typedef {{ pointerId: number, pointerType: string, clientX: number, clientY: number }} Pointer
 * @typedef {Distance & { fraction: number }} StoppedGlide  触られて止まったすべり。残りは x・y に fraction を掛けた分
 *
 * @typedef {object} HandState
 * @property {(e: Pointer) => void} press  指を置いた
 * @property {(e: Pointer) => void} move
 * @property {(e: Pointer) => boolean} release  離した。引かずに押したなら true
 * @property {() => void} stop  取り上げられたか、2 本目が触れた。押したことにはしない
 * @property {(distance: Distance) => void} glideTo  真ん中を移したあとに呼ぶ。distance は、移す前の真ん中から後の真ん中を引いた分
 * @property {() => void} settle  すべっている途中の、いま見えている所を真ん中にする
 * @property {() => void} drop  すべりを捨てる。真ん中（着く所）は、そのまま
 * @property {() => Distance} offset  描くときに真ん中へ足す分
 * @property {(key: string, options: { hasModifier: boolean }) => boolean} pressKey  矢印キーを押した。押したままの繰り返しでも呼ぶ。返すのは、地図を動かすキーだったか
 * @property {(key: string) => void} releaseKey  キーを離した。最後の矢印キーなら、引き終わったのと同じ
 * @property {() => void} releaseKeys  キーを受けられなくなった。全部離したことにする
 * @property {(dy: number) => void} shift  「ここ」の印が、画面の中で dy だけ動いた。すべっている途中なら、地面をとばさない
 */

// 引いたと見なす動き（px）。指は置いて離すだけで数 px ぶれるので、広く取る。マウスはぶれないので狭く取り、少しだけ引く操作を残す
const dragDistance = (e) => (e.pointerType === "mouse" ? 4 : 10);
const NO_OFFSET = Object.freeze({ x: 0, y: 0 });

/**
 * @param {object} ports
 * @param {() => number} ports.now  ミリ秒
 * @param {(run: () => void) => number} ports.requestFrame  次に描く時に 1 回呼ぶ
 * @param {(frame: number) => void} ports.cancelFrame
 * @param {(distance: Distance) => void} ports.moveCenter  地図の真ん中を、その分だけ動かす。描かない
 * @param {() => void} ports.redraw
 * @param {() => void} ports.hold  すべりを止めたか、矢印キーで動かし始めた。離すまで、場所を選んだと決めない
 * @param {() => void} ports.resume  すべりの続きを始めた。はじめから待ち直す
 * @param {() => void} ports.endDrag  引き終わった。いま見えている所を選ぶ
 * @param {(isSliding: boolean) => void} ports.showSliding  すべりが残っているか。触られて止まっているあいだも true
 * @returns {HandState}
 */
export const createHand = ({ now, requestFrame, cancelFrame, moveCenter, redraw, hold, resume, endDrag, showSliding }) => {
  /** @type {HandState} */
  let current;
  const change = (next) => { current = next; };

  const idle = {
    press(e) { change(createPressing(e)); },
    move() {}, release: () => false, stop() {},
    glideTo(distance) { change(createGliding(distance)); },
    settle() {}, drop() {}, offset: () => NO_OFFSET, shift() {},
  };

  /** @param {StoppedGlide | null} stopped */
  const createPressing = (start, stopped = null) => {
    const offset = () => (stopped ? { x: stopped.x * stopped.fraction, y: stopped.y * stopped.fraction } : NO_OFFSET);
    const drop = () => { if (stopped) { stopped = null; showSliding(false); } };
    const settle = () => { if (stopped) { moveCenter(offset()); drop(); } };
    // 引かずに離れたら、止めたすべりの続きへ
    const stop = () => {
      if (!stopped) { change(idle); return; }
      change(createGliding(offset())); resume();
    };
    return {
      press(e) { stop(); current.press(e); },
      // 幅を超えるまでは動かさない。超えたら、触ったところからの分をまとめて動かす
      move(e) {
        if (e.pointerId !== start.pointerId || Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < dragDistance(e)) return;
        settle();
        change(createDragging(start)); current.move(e);
      },
      release(e) {
        if (e.pointerId !== start.pointerId) return false;
        stop();
        return true;
      },
      stop,
      glideTo: drop,   // 触れているあいだは、すべらせない。すぐ着く
      settle, drop, offset,
      shift(dy) { if (stopped?.fraction) stopped.y += dy / stopped.fraction; },
    };
  };

  const createDragging = (start) => {
    let last = start;
    // 元の位置へは戻さない。取り上げられたときも、地図だけ動いて答えが前の場所のまま、にしない
    const stop = () => { change(idle); endDrag(); };
    return {
      press(e) { stop(); current.press(e); },
      move(e) {
        if (e.pointerId !== start.pointerId) return;
        moveCenter({ x: last.clientX - e.clientX, y: last.clientY - e.clientY });
        last = e;
        redraw();
      },
      release(e) { if (e.pointerId === start.pointerId) stop(); return false; },
      stop,
      glideTo() {}, settle() {}, drop() {}, offset: () => NO_OFFSET, shift() {},   // 引いているあいだは、すべらせない。指に付いたまま
    };
  };

  const createGliding = ({ x, y }) => {
    const begin = now(), remaining = () => KonjakuTap.rest(now() - begin);
    const offset = () => { const fraction = remaining(); return { x: x * fraction, y: y * fraction }; };
    const drop = () => { cancelFrame(frame); change(idle); showSliding(false); };
    const step = () => requestFrame(() => {
      if (remaining()) frame = step(); else { change(idle); showSliding(false); }
      redraw();
    });
    let frame = step();
    showSliding(true);
    return {
      // 触られたら、そこで止める
      press(e) {
        const stopped = { x, y, fraction: remaining() };
        cancelFrame(frame);
        change(createPressing(e, stopped));
        hold(); redraw();
      },
      move() {}, release: () => false, stop() {},
      glideTo(distance) { cancelFrame(frame); change(createGliding(distance)); },
      settle() { const distance = offset(); drop(); moveCenter(distance); },
      drop, offset,
      shift(dy) { const fraction = remaining(); if (fraction) y += dy / fraction; },
    };
  };

  let heldArrows = [];
  const releaseKey = (key) => {
    const { held, isEnd } = KonjakuTap.releaseArrow(heldArrows, key);
    heldArrows = held;
    if (isEnd) endDrag();
  };

  current = idle;
  return {
    press: (e) => current.press(e),
    move: (e) => current.move(e),
    release(e) { current.move(e); return current.release(e); },   // 最後の動きを受けてから離す
    stop: () => current.stop(),
    glideTo: (distance) => current.glideTo(distance),
    settle: () => current.settle(),
    drop: () => current.drop(),
    offset: () => current.offset(),
    shift: (dy) => current.shift(dy),
    pressKey(key, { hasModifier }) {
      const { held, step } = KonjakuTap.holdArrow(heldArrows, key, { isOnMap: true, isNarrow: false, hasModifier });
      if (!step) return false;
      heldArrows = held;
      hold(); current.settle(); moveCenter(step); redraw();
      return true;
    },
    releaseKey,
    releaseKeys() { for (const key of heldArrows) releaseKey(key); },
  };
};
globalThis.KonjakuHand = { createHand };   // 検査が、import を外して読むための橋
