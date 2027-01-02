// 地図画面の見かたの表と、利用者が選んだ物。
//   表の reads は、その見かたが読む取得先の名。答えの source と同じ名を使う。
//   選んだ物は、見かたを替えても覚えておく。その場所に在るかは見ない。
//
// 環境: ブラウザと Node。import で読む

import { ERA_KEYS } from "../../domain/past/photo-history.js";

/**
 * @typedef {"map" | "past" | "land" | "near"} ModeKey
 * @typedef {"landform" | "landCover" | "photos" | "monuments" | "walks"} SourceName
 * @typedef {object} Selection
 * @property {ModeKey} mode
 * @property {Partial<Record<ModeKey, string>>} submodes  見かたごとに、最後に選んだサブモード。まだ選んでいなければ、欄が無い
 * @property {import("../../domain/past/photo-history.js").EraKey | null} eraKey  最後に選んだ写真の年代
 * @typedef {import("./place.js").Mode} ModeName  ボタンと、タブの覚えが使う名
 * @typedef {{ mode?: string | null, sub?: string | null, era?: string | null }} ModeView  URL に書く字。era は、写真のときだけ
 */

/** 画面に出せる物の全部。1 行に 1 つ。同じ見かたの中では、先の行が、はじめに出す物
 * @type {readonly { mode: ModeKey, submode: string, reads: SourceName[] }[]} */
const MODES = Object.freeze([
  { mode: "map", submode: "answer", reads: ["landform", "landCover", "photos"] },
  { mode: "past", submode: "meiji", reads: ["landCover"] },
  { mode: "past", submode: "photo", reads: ["photos"] },
  { mode: "land", submode: "color", reads: ["landform"] },
  { mode: "near", submode: "find", reads: ["monuments", "landform", "walks"] },
]);
const rowsOf = (mode) => MODES.filter((row) => row.mode === mode);

/** @type {Selection} */
const START_SELECTION = Object.freeze({ mode: "map", submodes: Object.freeze({}), eraKey: null });

/** いまの見かたで出すサブモード。まだ選んでいなければ、並びの先頭。 @param {Selection} selection */
const findSubmode = ({ mode, submodes }) => submodes[mode] ?? rowsOf(mode)[0].submode;
/** @returns {Selection} */
const selectMode = (selection, mode) => ({ ...selection, mode });
/** サブモードを選ぶ。見かたも、それが在る所へ移る。 @returns {Selection} */
const selectSubmode = (selection, mode, submode) => ({ ...selection, mode, submodes: { ...selection.submodes, [mode]: submode } });
/** 写真の年代を選ぶ。ほかは替えない。 @returns {Selection} */
const selectEra = (selection, eraKey) => ({ ...selection, eraKey });

/** @typedef {"ok" | "absent" | "unreachable" | "pending"} PastState  その点の答え。届いていなければ pending */
/** 「昔」を押したとき。前に選んだ物。まだ無ければ、明治期（無いと分かっていて、写真が在るときだけ写真）を、選んだ物にする。
 * @param {Selection} selection @param {{ meiji: PastState, photo: PastState }} states @returns {Selection} */
const selectPast = (selection, { meiji, photo }) =>
  selectSubmode(selection, "past", selection.submodes.past ?? (meiji === "absent" && photo === "ok" ? "photo" : "meiji"));
/** その場所の「昔」で出す物。選んだ物が無いと分かり、もう片方が在るときだけ、そちら。選んだ物は替えない。
 *   写真が無ければ、明治期を読めないときも明治期へ移る。写真が無いことは断りが、読めないことは見出しが言う。
 *   isHeld は、返事を待つあいだに押されたか。待っているあいだに押された明治期は、あとから写真に替えない。写真は、無ければ出せる物が無いので替える。
 * @param {Selection} selection @param {{ meiji: PastState, photo: PastState }} states @param {{ isHeld?: boolean }} [now] @returns {"meiji" | "photo"} */
const findPastToShow = ({ submodes: { past = "meiji" } }, { meiji, photo }, { isHeld = false } = {}) =>
  past === "photo" ? (photo === "absent" && (meiji === "ok" || meiji === "unreachable") ? "meiji" : "photo")
    : meiji === "absent" && photo === "ok" && !isHeld ? "photo" : "meiji";
/** 「昔」で、無いと断る物。選んだ物（初めてなら明治期）と、出している物が違うときだけ。
 * @param {Selection} selection  押す前の物 @param {"meiji" | "photo"} shown @returns {"meiji" | "photo" | null} */
const findMissingPast = ({ submodes: { past = "meiji" } }, shown) => (past === shown ? null : past);

// タブの覚えは、「昔」を中の物の名（meiji・photo）で書く。前の版とも読み合える
/** 「昔」の中の物の名か。 @param {ModeName} name */
const isPastName = (name) => rowsOf("past").some(({ submode }) => submode === name);
/** @param {Selection} selection @returns {ModeName} */
const toModeName = (selection) => (selection.mode === "past" ? findSubmode(selection) : selection.mode);
/** @param {Selection} selection @param {ModeName} name @returns {Selection} */
const selectByModeName = (selection, name) => (isPastName(name) ? selectSubmode(selection, "past", name) : selectMode(selection, name));
/** URL に書く字にする。地図なら空。「昔」の中は、選んであるときだけ書く。 @param {Selection} selection @returns {ModeView} */
const toModeView = ({ mode, submodes: { [mode]: sub }, eraKey }) =>
  mode === "map" ? {} : { mode, ...(sub && { sub }), ...(sub === "photo" && eraKey && { era: eraKey }) };
/** URL の字から、選んだ物にする。知らない見かたは地図、知らない中の物と年代は、無いのと同じ。 @param {ModeView} view @returns {Selection} */
const selectByView = ({ mode, sub, era }) => {
  if (!rowsOf(mode).length) return START_SELECTION;
  const selection = isPastName(sub) && mode === "past" ? selectSubmode(START_SELECTION, mode, sub) : selectMode(START_SELECTION, mode);
  return sub === "photo" && ERA_KEYS.includes(era) ? selectEra(selection, era) : selection;
};
/** そのボタンの見かたが読む取得先。 @param {ModeName} name @returns {SourceName[]} */
const findReads = (name) => (isPastName(name) ? rowsOf("past").filter(({ submode }) => submode === name) : rowsOf(name)).flatMap(({ reads }) => reads);

// 選んだ点の答えの availability を、見かたごとの状態にする。「近く」は、画面が別に足す。
//   在るかは、その見かたが読む取得先の答えで決める。1 つでも在れば在る。「無い」は、どれも無いときだけ。
//   まだ届いていない物（null）は「途中」、知らない字は「読めない」。どちらも「無い」とは言わない
const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";
const stateOf = (availability) => availability == null ? PENDING : availability === OK || availability === ABSENT ? availability : UNREACHABLE;
const AVAILABILITY_KEYS = { landform: "landform", landCover: "landCover", photos: "photo" };
const toModeStates = (availability = {}) => {
  const summarize = (name) => {
    const states = findReads(name).map((source) => stateOf(availability[AVAILABILITY_KEYS[source]]));
    return { state: [OK, PENDING, UNREACHABLE].find((state) => states.includes(state)) ?? ABSENT };
  };
  return { map: { state: OK }, past: summarize("past"), land: summarize("land"), meiji: summarize("meiji"), photo: summarize("photo") };   // 地図は、いつも在る。meiji と photo は「昔」の中の物
};
/** 見かたごとの状態を、ボタンの並びへ渡す様子に直す。外してよいのは、無いと分かった物だけ。読めなかった物は出す。
 * @param {Record<string, { state: string }>} states @returns {Record<string, "shown" | "waiting" | "gone">} */
const toSeatStates = (states) => Object.fromEntries(Object.entries(states).map(([name, { state }]) => [name, state === ABSENT ? "gone" : state === PENDING ? "waiting" : "shown"]));

export { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, selectPast, findPastToShow, findMissingPast, isPastName, toModeName, selectByModeName, toModeView, selectByView, findReads, toModeStates, toSeatStates };
globalThis.KonjakuModes = { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, selectPast, findPastToShow, findMissingPast, isPastName, toModeName, selectByModeName, toModeView, selectByView, findReads, toModeStates, toSeatStates };   // 検査が、import を外して読むための橋
