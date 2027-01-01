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

// ボタンが 5 つのあいだの橋。画面の印と、タブの覚えには、この名を使う
const isPastName = (name) => submodesOf("past").some(({ key }) => key === name);
/** @param {Selection} selection @returns {ModeName} */
const toModeName = (selection) => (selection.mode === "past" ? findSubmode(selection) : selection.mode);
/** @param {Selection} selection @param {ModeName} name @returns {Selection} */
const selectByModeName = (selection, name) => (isPastName(name) ? selectSubmode(selection, "past", name) : selectMode(selection, name));
/** そのボタンの見かたが読む取得先。 @param {ModeName} name @returns {SourceName[]} */
const findReads = (name) => (isPastName(name) ? submodesOf("past").filter(({ key }) => key === name) : submodesOf(name)).flatMap(({ reads }) => reads);

export { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, toModeName, selectByModeName, findReads };
globalThis.KonjakuModes = { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, toModeName, selectByModeName, findReads };   // 検査が、import を外して読むための橋
