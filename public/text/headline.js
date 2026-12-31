// 選んだ見出し（domain/land/select-headline.js）を、字のキーに直す。字は ja.js、キーから字にするのは format-message.js。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuHeadline

import * as KonjakuLandform from "../domain/land/landform.js";

const { findLandDisplay } = KonjakuLandform;

/**
 * @typedef {{ key: string, values: Record<string, string> }} Message
 * @typedef {(key: string) => string} FindName  資料キーから、国土地理院の区分名を引く
 */
const createMessage = (key, values = {}) => ({ key, values });

// 説明は今昔キー、国土地理院の区分名は資料キーから引く。名を添えるのは、findName を渡されたときだけ
const toLandformMessage = (role, { key, displayKey }, findName) => findName
  ? createMessage(`${role}WithName.landform.${displayKey}`, { name: findName(key) })
  : createMessage(`${role}.landform.${displayKey}`);
const toGapMessage = (gap, other) => createMessage(gap === "line" ? `gap.line.${other.displayKey}` : `gap.${gap}`);

/** 見出し。昔の姿を名指す区分には、名を添えない。 @returns {Message} */
const toHeadlineMessage = ({ from, value, other, gaps }, { findName = null } = {}) => {
  if (from === "landCover") return createMessage(`headline.landCover.${value.displayKey}`);
  if (from === "landform") return toLandformMessage("headline", value, findLandDisplay(value.displayKey).namesPast ? null : findName);
  return toGapMessage(gaps[0], other);
};

/** 見出しの上の、資料の名。見出しが、答えられないわけなら null。 @returns {Message | null} */
const toLabelMessage = ({ from }) => from && createMessage(`label.${from}`);

/** 2 行目。明治期を見出しにしたときの、いまの地形。 @returns {Message | null} */
const toSecondMessage = ({ from, other }, { findName = null } = {}) =>
  from === "landCover" && other ? toLandformMessage("second", other, findName) : null;

/** 見出しの下の断り。1 つが 1 文。 @returns {Message[]} */
const toNoteMessages = ({ from, other, gaps }) => (from ? gaps : gaps.slice(1))
  .map((gap, i) => toGapMessage(gap === "coarse" && i > 0 ? "coarseAfterNote" : gap, other));

export { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages };
globalThis.KonjakuHeadline = { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages };   // globalThis から引いている側（検査）のための橋
