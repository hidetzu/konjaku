// 地図画面の見かたの切り替え。利用者が選んだ物と、いま出している物を、分けて持つ。
//   選んだ物がその場所に無ければ、在る物を出す。選んだ物は替えないので、次の場所に在れば、そこへ戻る。
//   替えるのは、ここの 1 か所だけ。前の物をしまう → 画面が板の高さと見出しを直す → 次の物を敷く、の順。先に敷くと、ずれた範囲の絵を頼む。
//
// 環境: ブラウザと Node。import で読む

import { selectMode, selectPast, findPastToShow, findMissingPast } from "./modes.js";

/**
 * その見かたを出しているあいだ、画面がどうなっているか。
 * @typedef {object} MapState
 * @property {import("./modes.js").ModeName} name
 * @property {import("./modes.js").ModeKey} mode
 * @property {"land" | "meiji" | null} paint  地図に塗る色
 * @property {boolean} hasEras  年代の帯が在る
 * @property {boolean} showsPhoto
 * @property {boolean} hasNearMarks
 * @typedef {import("./modes.js").Selection} Selection
 * @typedef {Partial<Record<import("./modes.js").ModeName, { state: string }>>} Answers  見かたごとの、その場所の答え
 */

/** @type {Readonly<Record<import("./modes.js").ModeName, Readonly<MapState>>>} */
const STATES = Object.freeze(Object.fromEntries([
  { name: "map", mode: "map" }, { name: "meiji", mode: "past", paint: "meiji", hasEras: true }, { name: "photo", mode: "past", hasEras: true, showsPhoto: true },
  { name: "land", mode: "land", paint: "land" }, { name: "near", mode: "near", hasNearMarks: true },
].map((values) => [values.name, Object.freeze({ paint: null, hasEras: false, showsPhoto: false, hasNearMarks: false, ...values })])));

/**
 * @param {object} ports
 * @param {Selection} ports.selection  はじめに選ばれている物
 * @param {{ leave: (name: string) => void, enter: (name: string) => void }} ports.layers  地図に重ねる物。渡すのは、次に出す名
 * @param {(change: { before: MapState, missing: "meiji" | "photo" | null, lost: string | null }) => void} ports.changed  しまったあと、敷く前に呼ぶ。missing は、「昔」の中で選んだのに無い物。lost は、ボタンごと外れた見かた
 */
const createMapState = ({ selection, layers, changed }) => {
  let selected = selection, answers = {}, isHeld = false, isLost = false;   // isHeld は、返事を待つあいだに押された印。isLost は、選んだ見かたがその場所に無く、地図を出している印
  const pastAnswers = () => ({ meiji: answers.meiji?.state ?? "pending", photo: answers.photo?.state ?? "pending" });
  const choose = () => STATES[isLost ? "map" : selected.mode === "past" ? findPastToShow(selected, pastAnswers(), { isHeld }) : selected.mode];
  let shown = choose();
  const move = (asked, lost = null) => {
    const before = shown;
    shown = choose();
    layers.leave(shown.name);
    changed({ before, missing: shown.hasEras ? findMissingPast(asked, shown.name) : null, lost });
    layers.enter(shown.name);
  };
  return {
    /** @returns {Selection} */
    selected: () => selected,
    /** @returns {MapState} */
    current: () => shown,
    /** 下のボタンを押した。「昔」は、前に選んだ物。初めてなら、在るほう */
    press(mode) {
      const asked = selected;
      selected = mode === "past" ? selectPast(selected, pastAnswers()) : selectMode(selected, mode); isLost = false;
      isHeld = mode === "past" && pastAnswers()[selected.submodes.past] === "pending";
      move(asked);
    },
    /** 選んだ物を渡して切り替える。渡さなければ、いまの物で出し直す。 @param {Selection} [next] */
    go(next = selected) { if (next !== selected) { isHeld = next.mode === "past"; isLost = false; } selected = next; move(next); },
    /** 出している見かたが、この場所に無いと分かった。地図を出す。 @param {string} mode */
    lose(mode) { isLost = true; move(selected, mode); },
    /** 覚えるだけ。出している物の中で替わる物（写真の年代）は、画面が描く。 @param {Selection} next */
    select(next) { selected = next; isHeld = true; },
    /** 次の場所を調べ始めた。出している物は、答えが届くまで、そのまま */
    startPlace() { answers = {}; isHeld = false; },
    /** 答えが届いた。出す物が替わるときだけ、切り替える。 @param {Answers} next */
    receive(next) {
      answers = next;
      if (["ok", "unreachable"].includes(answers[selected.mode]?.state)) isLost = false;
      if (choose() !== shown) move(selected);
    },
  };
};

export { createMapState };
