// 地図画面で、場所を選ぶ。始める、選び直す、画面がそのまま返ってくる、覚える字を作る。
//   画面が持つのは Place 1 つ。覚えの置き場（source/place/place-memory.js）を読み書きするのは画面で、ここは字を受け取り、字を返す。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuSelectPlace

import * as KonjakuPlace from "../../domain/place/place.js";

/** @typedef {import("../../domain/place/place.js").Place} Place */

/** 開いたとき。覚えていた場所、URL の場所、豊洲の順。渡す物と返りは、place.js の decideStart。 */
const startPlace = (opening) => KonjakuPlace.decideStart(opening);

/** 選んだとき。 @returns {Place | null} */
const selectPlace = (point, origin) => KonjakuPlace.createPlace({ point, origin });

/** 「戻る」で画面がそのまま返ってきたとき。現在地で選んだ場所を、もう「いまいる場所」と言わない。 @returns {Place} */
const resumePlace = ({ point, origin }) => KonjakuPlace.createPlace({ point, origin: KonjakuPlace.toEarlierOrigin(origin) });

/** 覚える字。まだ何も選んでいなければ null。isFromMemory は、覚えていた場所から始めたか。 */
const describeMemory = ({ place, ll, mode, isAnswerOpen, isFromMemory }) =>
  (place.origin === "default" && !isAnswerOpen && mode === "map" && !isFromMemory ? null : KonjakuPlace.serializeMemory({ place, ll, mode, isAnswerOpen }));

/** 計測に渡してよいのは、この返りだけ。 */
const toEntryPoint = (origin) => KonjakuPlace.toEntryPoint(origin);

export { startPlace, selectPlace, resumePlace, describeMemory, toEntryPoint };
globalThis.KonjakuSelectPlace = { startPlace, selectPlace, resumePlace, describeMemory, toEntryPoint };   // まだ globalThis から引いている側（検査）のための橋
