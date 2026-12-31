// 地図画面とくわしく画面の見出しと、その上下に出す字を作る。
//   どちらの資料を見出しに使うかは domain/land/select-headline.js、字は ja.js、キーから字にするのは format-message.js。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuHeadline

import * as KonjakuAnswerType from "../domain/answer.js";
import * as KonjakuLandform from "../domain/land/landform.js";
import * as KonjakuSelectHeadline from "../domain/land/select-headline.js";
import * as KonjakuFormatMessage from "./format-message.js";
import * as KonjakuLandNames from "./land-names.js";

const { createAnswer } = KonjakuAnswerType, { findLandform, findLandDisplay } = KonjakuLandform;
const { formatMessage, formatSentences, findHeadlineStyle } = KonjakuFormatMessage;
const { findLandformName, findLandCoverName, findLandCoverByName } = KonjakuLandNames;
const LANGUAGE = "ja";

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
  if (from === "landform") return toLandformMessage("headline", value, findName && !findLandDisplay(value.displayKey).namesPast ? findName : null);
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

/**
 * 見出しと、その上下に出す字。landform と landCover は答えの形（domain/answer.js）。どちらかがまだ届いていなければ null。
 * 国土地理院の区分名を添えるかは、呼ぶ側が決める。くわしく画面は区分名を別の行に出すので、添えると同じ名が 2 か所に出る。
 * failed は、見出しが地形を読めなかったことを言うとき。凡例が、同じ断りを重ねないために使う。shownNames は、字に出した区分名。
 */
const composeHeadline = ({ landform, landCover }, { shouldIncludeClassName = false } = {}) => {
  const headline = KonjakuSelectHeadline.selectHeadline(landform, landCover);
  if (!headline) return null;
  const options = shouldIncludeClassName ? { findName: findLandformName } : {};
  const label = toLabelMessage(headline), head = toHeadlineMessage(headline, options), second = toSecondMessage(headline, options);
  const format = (message) => message ? formatMessage(message, LANGUAGE) : "";
  const { ending, canCut } = findHeadlineStyle(head, LANGUAGE);
  const landCoverName = headline.from === "landCover" ? findLandCoverName(headline.value.key) : null;
  return {
    label: format(label), head: format(head), ending, canTruncate: canCut, sub: format(second), note: formatSentences(toNoteMessages(headline), LANGUAGE),
    failed: head.key === "gap.landformUnread",
    shownNames: [landCoverName, head.values.name, second?.values.name].filter(Boolean),
  };
};

// いまの画面が持つ形（区分名と、言えないわけの名）を、答えの形に直す。画面が application/land/ の答えをそのまま持つようになったら消す。
//   表に無い名は、いまは来ない。来たら、明治期は「読み取れない」、地形は「まだ分類できていない」と言う。
const LAND_COVER_GAPS = { noClass: { state: "empty", reason: "noClass" }, absent: { state: "absent" }, unreachable: { state: "unreachable" } };
const UNKNOWN_LAND_COVER = { state: "unreachable", reason: "unknownColor" };
const toLandCoverAnswer = ({ value, reason }) => {
  const landCover = findLandCoverByName(value);
  return createAnswer(landCover ? { state: "ok", value: landCover } : LAND_COVER_GAPS[reason] ?? UNKNOWN_LAND_COVER);
};
const toLandformAnswer = (name, isCoarse) => {
  const natural = findLandform(name);
  return createAnswer(natural ? { state: "ok", value: { natural, artificial: null, isCoarse } } : { state: "empty", reason: "noClass" });
};
/** cannotIssue は、地形を言えないわけ: "absent"（区分が無い）か "unread"（読めなかった）。まだ届いていない物は null か undefined で渡す。 */
const toHeadlineAnswers = ({ landform, cannotIssue, isCoarseClass = false, meiji }) => ({
  landform: cannotIssue ? createAnswer({ state: cannotIssue === "unread" ? "unreachable" : "empty" }) : landform ? toLandformAnswer(landform, isCoarseClass) : null,
  landCover: meiji ? toLandCoverAnswer(meiji) : null,
});

export { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages, composeHeadline, toHeadlineAnswers };
globalThis.KonjakuHeadline = { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages, composeHeadline, toHeadlineAnswers };   // globalThis から引いている側（検査）のための橋
