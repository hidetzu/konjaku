// 地図の「映っている範囲」と「選んだ場所」が変わったことを、登録した受け手へ知らせる。
//   受け手が何をするかは知らない。見かたと年代の切り替えは、位置ではないので扱わない。
//   地図の真ん中は持たない。いつも readPoint で読むので、地図とずれない。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {import("../domain/point.js").Point} Point
 *
 * @typedef {object} SelectedPlace
 * @property {"moving" | "selected"} state  moving は、次の場所を選んでいる途中。前の答えを消してよい合図ではない
 * @property {Point | null} point  いま答えを出している場所。moving のあいだは前の場所。まだ 1 つも選んでいなければ null
 * @property {AbortSignal | null} signal  次の場所が決まるか discard を呼ぶと、止まる。遅れて届いた答えは、これを見て捨てる
 */

/** 止まってから選んだと決めるまで（ミリ秒）。動かしているあいだは調べない。 */
const SETTLE_MS = 350;

const startTimer = (run, ms) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); };
// 受け手の間違いは、ほかの受け手を止めずに、ふつうの間違いとして外へ出す
const throwLater = (error) => setTimeout(() => { throw error; });

const createChannel = (reportTo) => {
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

export { createPosition, SETTLE_MS };
