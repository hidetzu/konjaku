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
  refused: ({ answer }) => addressNote(answer),
  hereUnavailable: () => "この端末では現在地を使えません",
  hereFailed: (_, origin) => whereFailed(origin),
  landUnread: () => MAP.tryLater,
  absent: ({ mode }) => ABSENT[mode],
  guiding: () => MAP.guidance,
};

/** note は、出すと決めた物。無ければ ""。origin は、いま出ている場所を、どこから選んだか。 */
const describeFindNote = (note, origin) => (note ? TEXTS[note.kind](note, origin) : "");

export { describeFindNote };
globalThis.KonjakuFindNotes = { describeFindNote };   // 検査が、import を外して読むための橋
