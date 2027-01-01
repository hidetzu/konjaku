// 地図画面とくわしく画面の見出しと、その上下に出す字を作る。地図画面の板に出す字は、全部ここで決める。
//   どちらの資料を見出しに使うかは計算の側が、字は言語ごとの表が、キーから字にするのは字の表を引く部品が持つ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuHeadline

import * as KonjakuLandform from "../domain/land/landform.js";
import * as KonjakuSelectHeadline from "../domain/land/select-headline.js";
import * as KonjakuAnswer from "./answer.js";
import * as KonjakuEraNames from "./era-names.js";
import * as KonjakuFormatMessage from "./format-message.js";
import * as KonjakuLandNames from "./land-names.js";
import * as KonjakuWords from "./words.js";

const { findLandDisplay } = KonjakuLandform;
const { formatMessage, formatSentences, findHeadlineStyle } = KonjakuFormatMessage;
const { findLandformName, findLandCoverName } = KonjakuLandNames;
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
 * 見出しと、その上下に出す字。landform と landCover は共通の答えの形。どちらかがまだ届いていなければ null。
 * 国土地理院の区分名を添えるかは、呼ぶ側が決める。くわしく画面は区分名を別の行に出すので、添えると同じ名が 2 か所に出る。
 * failed は、見出しが地形を読めなかったことを言うとき。凡例が、同じ断りを重ねないために使う。shownNames は、字に出した区分名。
 */
const composeHeadline = ({ landform, landCover }, { shouldIncludeClassName = false } = {}) => {
  const headline = KonjakuSelectHeadline.selectHeadline(landform, landCover);
  return headline && formatHeadline(headline, { shouldIncludeClassName });
};
const formatHeadline = (headline, { shouldIncludeClassName }) => {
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

// 見出しと、その上下の字。字は、見出しに出す物ごとに、もう在る組み立てを使う
const LEAD_LINES = {
  loading: () => ({ head: KonjakuAnswer.MAP.loading }),
  headline: ({ headline }) => formatHeadline(headline, { shouldIncludeClassName: true }),
  landform: ({ answer }) => {
    const { state, value, isCoarse } = KonjakuLandNames.toLandformView(answer);
    return value ? KonjakuAnswer.landLines({ landform: value, isCoarseClass: isCoarse }) : KonjakuAnswer.landformGap(state === "unreachable" ? "unread" : "absent");
  },
  landCover: ({ answer, nearestWater }) => KonjakuAnswer.meijiLines(KonjakuLandNames.toLandCoverView(answer), nearestWater && { bearing: nearestWater.direction, m: nearestWater.distance }),
  photo: ({ eraKey }) => {
    const era = KonjakuEraNames.findEraName(eraKey);
    return { head: KonjakuAnswer.photoNow({ label: era.label }), sub: era.sub };
  },
  photoUnread: () => {
    const { heading, ending } = KonjakuWords.photo({ failedCount: null });
    return { head: heading, ending };
  },
  photoAbsent: () => ({ head: KonjakuWords.photo({ failedCount: 0 }).heading }),
  nearby: ({ text }) => ({ head: text }),
};

// 「なぜそう言える？」の表の 1 行。name は強める区分名、text はそのあとの字。isMissing は、区分を言えないわけ
const createSourceRow = ({ name = "", text = "", isMissing = false }) => (name || text ? { name, text, isMissing } : null);
const toLandformRow = (answer) => {
  const { state, value } = KonjakuLandNames.toLandformView(answer);
  return value ? createSourceRow({ name: value, text: KonjakuAnswer.WHY.landform }) : createSourceRow({ text: KonjakuAnswer.WHY.landformNone[state], isMissing: true });
};
const toLandCoverRow = (answer) => {
  const { kind, value, reason } = KonjakuLandNames.toLandCoverView(answer);
  if (kind === "area") return createSourceRow({ name: value, text: KonjakuAnswer.WHY.entrySource });
  // 線（堤防）は読めているので、わけの代わりに、描かれているとだけ言う
  return kind === "structure" ? createSourceRow({ text: KonjakuAnswer.MEIJI_DRAWN[value] }) : createSourceRow({ text: KonjakuAnswer.MEIJI_NONE[reason], isMissing: true });
};
// 写真が在る場所では、年代の列が言う
const toPhotoRow = (photoHistory) => {
  const { remaining, failedCount } = KonjakuEraNames.toPhotosView(photoHistory);
  return remaining.length ? null : createSourceRow({ text: KonjakuWords.photo({ failedCount }).heading, isMissing: true });
};

/**
 * 板に出す字。出さない物は、空の字か null。
 * @param {import("../application/land/view-place.js").PlaceView} view
 * title は、途中で折り返さない区切りごとの並び。isHeadUnread は、見出しが、塗っている取得先を読めないと言っているか。here は、色の意味の「ここ」の区分名
 */
const toPlaceText = ({ origin, lead, border, story, sources, here, failures, voiceKey }) => {
  const { label = "", head, ending = "", sub = "", note = "", canTruncate = false, failed = false } = LEAD_LINES[lead.kind](lead);
  const isUnread = (item) => failures.some((failure) => failure.item === item);
  return {
    origin: KonjakuAnswer.WHERE[origin],
    label, title: [head.slice(0, head.length - ending.length), ending].filter(Boolean), text: sub, note, canTruncate, isHeadUnread: failed,
    detail: border ? KonjakuAnswer.BORDER.oneLine({ bearing: border.displacement.direction, m: border.displacement.distance, landClass: findLandformName(border.to.key) }) : "",
    story: story ? KonjakuAnswer.landStory(KonjakuLandNames.toLandformView(story)) : [],
    sources: {
      landform: sources.landform && toLandformRow(sources.landform),
      landCover: sources.landCover && toLandCoverRow(sources.landCover),
      photo: sources.photoHistory && toPhotoRow(sources.photoHistory),
    },
    here: !here ? null : here.landCover ? KonjakuLandNames.toLandCoverView(here.landCover).value ?? null : KonjakuLandNames.toLandformView(here.landform).value,
    // 地形が在れば、明治期だけ読めなくても言わない
    retry: isUnread("landform") || (!story && isUnread("landCover")) ? KonjakuAnswer.MAP.tryLater : "",
    voice: voiceKey ? [head, sub].filter(Boolean).join("。") : "",
  };
};

/**
 * 次に読み上げる字。見出しと、もう一度試すように言う断りを、1 回で読む。別々に書くと、返事の順で断りが消える。
 *   見出しは種類ごとに 1 度。断りは、見出しを読むたびに添える。見出しのあとで断りが増えたら、見出しから読み直す。
 *   写真の年代（era）は、出すたびに読む。断りを添えるのは、まだ一度も読んでいないときだけ。
 * @typedef {{ place?: boolean, nearby?: boolean, retry?: boolean }} Told  その場所で、もう読んだ物
 * @param {Told} told
 * @param {{ voiceKey: "place" | "nearby" | "era" | null, voice: string, retry: string, isHeadless?: boolean }} now
 *   retry は、いま見えている断り。isHeadless は、見出しを待たずに、断りだけを読んでよいか（写真）
 * @returns {{ told: Told, text: string }}  読む物が無ければ、text は空
 */
const selectVoice = (told, { voiceKey, voice, retry, isHeadless = false }) => {
  const isEra = voiceKey === "era", isHeadNew = !!voiceKey && !told[voiceKey], isRetryNew = !!retry && !told.retry && (!!voiceKey || isHeadless);
  if (!isHeadNew && !isRetryNew) return { told, text: "" };
  return {
    told: { ...told, ...(voiceKey && !isEra && { [voiceKey]: true }), ...(retry && { retry: true }) },
    text: [voice, isEra && told.retry ? "" : retry].filter(Boolean).join("。"),
  };
};

export { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages, composeHeadline, toPlaceText, selectVoice };
globalThis.KonjakuHeadline = { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages, composeHeadline, toPlaceText, selectVoice };   // globalThis から引いている側（検査）のための橋
