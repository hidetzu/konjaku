// 場所を探しているときと、見かたが無いときの 1 行を、字にする。どれを出すかは、ここでは決めない。
//
// 環境: ブラウザと Node。import で読む

import { MAP, SOURCE, meijiNone, whereFailed } from "./answer.js";
import { addressNote, photo } from "./words.js";

const ABSENT = {
  land: MAP.noLandClass,
  meiji: meijiNone("absent", SOURCE.meiji),
  photo: photo({ remaining: 0, failedCount: 0 }).heading,
  near: MAP.nothingNearby,
};

const TEXTS = {
  asking: () => "いまいる場所を調べています",
  hereUnavailable: () => "この端末では現在地を使えません",
  hereFailed: (_, origin) => whereFailed(origin),
  landUnread: () => MAP.tryLater,
  absent: ({ mode }) => ABSENT[mode],
  guiding: () => MAP.guidance,
};

/** note は、出すと決めた物。無ければ ""。origin は、いま出ている場所を、どこから選んだか。 */
const describeFindNote = (note, origin) => (note ? TEXTS[note.kind](note, origin) : "");

/** 検索欄に出す物。候補か、読めなかった 1 行か、どちらも無いか。探していることと、見つからないことは、画面に出さない。 @returns {{ candidates?: { key: string, label: string }[], message?: string }} */
const describeSearch = (state) => {
  if (state.kind === "refused" && state.answer.state !== "empty") return { message: addressNote(state.answer) };
  return state.kind === "choosing" ? { candidates: state.items.map(({ title }, i) => ({ key: String(i), label: title })) } : {};
};

/** 読み上げだけで言う字。見つからないとき。無ければ ""。 */
const describeSearchVoice = (state) => (state.kind === "refused" && state.answer.state === "empty" ? addressNote(state.answer) : "");

export { describeFindNote, describeSearch, describeSearchVoice };
globalThis.KonjakuFindNotes = { describeFindNote };   // 検査が、import を外して読むための橋
