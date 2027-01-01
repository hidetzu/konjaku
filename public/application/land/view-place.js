// 1 つの場所の答えと、いまの見かたから、板に出す物を全部決める。前に何が出ていたかは見ない。
//   返すのは、キーと、届いた答えだけ。字は作らない。
//
// 環境: ブラウザと Node。import で読む

import { selectHeadline } from "../../domain/land/select-headline.js";

/**
 * @template T
 * @typedef {import("../../domain/answer.js").Answer<T>} Answer
 */
/**
 * @typedef {import("../../domain/land/land-repository.js").LandformReading} LandformReading
 * @typedef {import("../../domain/land/land-cover.js").LandCover} LandCover
 * @typedef {import("../../domain/land/find-border.js").LandBorder} LandBorder
 * @typedef {import("../../domain/point/point.js").Point} Point
 *
 * @typedef {object} PlaceAnswer  届いていない物は null
 * @property {Point} point
 * @property {Answer<LandformReading> | null} landform
 * @property {Answer<LandCover> | null} landCover
 * @property {import("../../domain/past/photo-history.js").PhotoHistory | null} photoHistory
 * @property {Answer<LandBorder> | null} border
 * @property {Answer<{ direction: string, distance: number }> | null} nearestWater  明治期の地図に色が無いときだけ在る
 *
 * @typedef {{ kind: "loading" }
 *   | { kind: "headline", headline: import("../../domain/land/select-headline.js").Headline }
 *   | { kind: "landform", answer: Answer<LandformReading> }
 *   | { kind: "landCover", answer: Answer<LandCover>, nearestWater: { direction: string, distance: number } | null }
 *   | { kind: "photo", eraKey: string }
 *   | { kind: "photoUnread" }
 *   | { kind: "photoAbsent" }
 *   | { kind: "nearby", text: string }} Lead  見出しに出す物
 *
 * @typedef {object} PlaceView
 * @property {string} origin  どうやって選んだ場所か
 * @property {Lead} lead
 * @property {LandBorder | null} border
 * @property {Answer<LandformReading> | null} story  成り立ちの続き
 * @property {{ landform: Answer<LandformReading> | null, landCover: Answer<LandCover> | null, photoHistory: import("../../domain/past/photo-history.js").PhotoHistory | null }} sources  取得先ごとの答えの表。null の行は出さない。地形は、無い・読めないも、わけを出す
 * @property {{ landform: Answer<LandformReading> } | { landCover: Answer<LandCover> } | null} here  色の意味の「ここ」
 * @property {Point | null} link  くわしく画面の行き先
 * @property {boolean} canShare
 * @property {boolean} canExpand
 * @property {{ item: "landform" | "landCover", errorCode: string | null }[]} failures  読めなかった物
 * @property {"place" | "nearby" | null} voiceKey  読み上げてよい見出し。もう読んだかは、画面が見る
 */

const isUnread = (answer) => answer?.state === "unreachable";

/** @returns {Lead} */
const selectLead = ({ landform, landCover, nearestWater }, { mode, eraKey, availability, nearbyLead }) => {
  const loading = { kind: "loading" };
  // 写真が無くても、明治期の返事がまだなら、代わりに出す物が決まっていない
  if (mode === "photo") return eraKey ? { kind: "photo", eraKey } : availability.photo === "unreachable" ? { kind: "photoUnread" }
    : availability.photo === "absent" && landCover ? { kind: "photoAbsent" } : loading;
  if (mode === "near" && nearbyLead) return { kind: "nearby", text: nearbyLead.text };
  if (mode === "land") return landform ? { kind: "landform", answer: landform } : loading;
  if (mode === "meiji") return landCover ? { kind: "landCover", answer: landCover, nearestWater: nearestWater?.value ?? null } : loading;
  const headline = selectHeadline(landform, landCover);
  return headline ? { kind: "headline", headline } : loading;
};

// 明治期が無くても、写真がまだか、写真も無ければ読まない。写真が在れば写真が出て、どちらも無ければ、そのことを 1 つだけ読む
const isAwaitingPast = ({ kind, answer }, { photo }) => kind === "landCover" && answer.state === "absent" && (!photo || photo === "pending" || photo === "absent");
// 写真は、年代を出したときに、年代の列が読む
const selectVoiceKey = (lead, { nearbyLead, availability, isPastGone }) => {
  const { kind } = lead;
  return isPastGone || kind === "loading" || kind === "photo" || kind === "photoAbsent" || isAwaitingPast(lead, availability) ? null
    : kind === "nearby" ? (nearbyLead.isLoading ? null : "nearby")
    : "place";
};

const NOTHING = { point: null, landform: null, landCover: null, photoHistory: null, border: null, nearestWater: null };

/**
 * @param {object} state
 * @param {PlaceAnswer | null} state.answer  まだ何も出していなければ null
 * @param {string} state.origin
 * @param {"map" | "land" | "meiji" | "photo" | "near"} state.mode
 * @param {string | null} state.eraKey  出している写真の年代
 * @param {{ photo: "ok" | "absent" | "unreachable" | "pending" | null }} state.availability  いま調べている場所の物。answer より先に、次の場所へ替わる
 * @param {{ text: string, isLoading: boolean } | null} state.nearbyLead  「近く」の見出し。ふつうの場所と同じ答えを出すときは null
 * @param {boolean} [state.isPastGone]  昔の地図も写真も無いと、言ったところか
 * @returns {PlaceView}
 */
export const viewPlace = ({ answer, origin, mode, eraKey, availability, nearbyLead, isPastGone = false }) => {
  const shown = answer ?? NOTHING, { landform, landCover, photoHistory } = shown, hasLandform = !!landform?.value;
  const lead = selectLead(shown, { mode, eraKey, availability, nearbyLead });
  // 地形が無くても、見出しに使った明治期は、出典の表に出す
  const hasLandCoverRow = hasLandform || selectHeadline(landform, landCover)?.from === "landCover";
  return {
    origin, lead,
    border: shown.border?.value ?? null,
    story: hasLandform ? landform : null,
    sources: { landform, landCover: hasLandCoverRow ? landCover : null, photoHistory },
    here: mode === "meiji" ? landCover && { landCover } : hasLandform ? { landform } : null,
    link: shown.point,
    canShare: hasLandform,
    canExpand: !!answer,
    failures: Object.entries({ landform, landCover }).filter(([, found]) => isUnread(found)).map(([item, { errorCode = null }]) => ({ item, errorCode })),
    voiceKey: selectVoiceKey(lead, { nearbyLead, availability, isPastGone }),
  };
};
globalThis.KonjakuViewPlace = { viewPlace };   // globalThis から引いている側（検査）のための橋
