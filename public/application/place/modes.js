// 地図画面の見かたの表と、利用者が選んだ物。
//   表の reads は、その見かたが読む取得先の名。答えの source と同じ名を使う。
//   選んだ物は、見かたを替えても覚えておく。その場所に在るかは見ない。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {"map" | "past" | "land" | "near"} ModeKey
 * @typedef {"landform" | "landCover" | "photos" | "monuments" | "walks"} SourceName
 * @typedef {{ key: string, reads: SourceName[] }} Submode
 * @typedef {object} Selection
 * @property {ModeKey} mode
 * @property {Partial<Record<ModeKey, string>>} submodes  見かたごとに、最後に選んだサブモード。まだ選んでいなければ、欄が無い
 * @property {import("../../domain/past/photo-history.js").EraKey | null} eraKey  最後に選んだ写真の年代
 * @typedef {import("./place.js").Mode} ModeName  ボタンと、タブの覚えが使う名
 */

/** @type {readonly { key: ModeKey, submodes: Submode[] }[]}  サブモードは、並びの先頭が、はじめに出す物 */
const MODES = Object.freeze([
  { key: "map", submodes: [{ key: "answer", reads: ["landform", "landCover", "photos"] }] },
  { key: "past", submodes: [{ key: "meiji", reads: ["landCover"] }, { key: "photo", reads: ["photos"] }] },
  { key: "land", submodes: [{ key: "color", reads: ["landform"] }] },
  { key: "near", submodes: [{ key: "find", reads: ["monuments", "landform"] }, { key: "walk", reads: ["walks"] }] },
]);
const submodesOf = (mode) => MODES.find(({ key }) => key === mode).submodes;

/** @type {Selection} */
const START_SELECTION = Object.freeze({ mode: "map", submodes: Object.freeze({}), eraKey: null });

/** いまの見かたで出すサブモード。まだ選んでいなければ、並びの先頭。 @param {Selection} selection */
const findSubmode = ({ mode, submodes }) => submodes[mode] ?? submodesOf(mode)[0].key;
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
const isPastName = (name) => submodesOf("past").some(({ key }) => key === name);
/** @param {Selection} selection @returns {ModeName} */
const toModeName = (selection) => (selection.mode === "past" ? findSubmode(selection) : selection.mode);
/** @param {Selection} selection @param {ModeName} name @returns {Selection} */
const selectByModeName = (selection, name) => (isPastName(name) ? selectSubmode(selection, "past", name) : selectMode(selection, name));
/** そのボタンの見かたが読む取得先。 @param {ModeName} name @returns {SourceName[]} */
const findReads = (name) => (isPastName(name) ? submodesOf("past").filter(({ key }) => key === name) : submodesOf(name)).flatMap(({ reads }) => reads);

export { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, selectPast, findPastToShow, findMissingPast, toModeName, selectByModeName, findReads };
globalThis.KonjakuModes = { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, selectPast, findPastToShow, findMissingPast, toModeName, selectByModeName, findReads };   // 検査が、import を外して読むための橋
