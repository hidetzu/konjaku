// 地図画面で、いま何を見せるか。画面の大きさと、選んだ物と、届いた答えだけで決める。
//   画面は、値を読んで渡し、返りのとおりに描く。字も、置く高さも、ここでは決めない。
//
// 環境: ブラウザと Node。import で読む

import { selectEra } from "../../domain/past/photo-history.js";

/**
 * @typedef {{ width: number, height: number, textSize: number }} Screen  px。textSize は、利用者が選んだ字の大きさ（1rem）
 * @typedef {import("./modes.js").ModeName} ModeName
 * @typedef {"map" | "hint" | "more"} PanelHeight  狭い幅の板。地図だけ・答えの段・説明まで
 */

const WIDE_FROM = 700;   // 板が横に並ぶ幅
const isNarrowScreen = ({ width }) => width < WIDE_FROM;
const linesOf = ({ height, textSize }) => height / textSize;   // 字の何個分の高さか

/** 板の畳み方。isNarrow は、板が下から上がる形。
 * @param {Screen} screen @returns {{ isNarrow: boolean }} */
const describePanel = (screen) => ({ isNarrow: isNarrowScreen(screen) });

const isPastMode = (mode) => mode === "meiji" || mode === "photo";
/** 狭い幅の「昔」で、年代の帯の上に板を開いているか。答え、3 つのボタン、色の意味の全部を、この中に出す。 @param {{ isNarrow: boolean, mode: ModeName, height: PanelHeight }} now */
const isPastOpen = ({ isNarrow, mode, height }) => isNarrow && isPastMode(mode) && height === "more";

/** 見かたを替えたあとの板の高さ。「昔」の中で替えたら開いたまま、「昔」に入るか出るときは閉じる。「近く」の断りは答えの段に在る。
 * @param {{ isNarrow: boolean, from: ModeName, mode: ModeName, height: PanelHeight }} now  from は、替える前の見かた @returns {PanelHeight} */
const choosePanelHeight = ({ isNarrow, from, mode, height }) => {
  if (height === "more" && isPastMode(from) !== isPastMode(mode)) return "hint";
  return isNarrow && mode === "near" && height === "map" ? "hint" : height;
};

/** 色の意味に出す区分の数。残りは「ほか」へ回す。いちばん狭い幅で 3 種にすると、2 段になり、見える地図が減る。「昔」の板の中では、全部出す。
 * @param {Screen} screen @param {{ isPastOpen: boolean }} now */
const countLegendRows = (screen, { isPastOpen }) => {
  if (isPastOpen) return Infinity;
  if (!isNarrowScreen(screen)) return 6;
  if (linesOf(screen) < 35) return 1;
  return screen.width < 344 ? 2 : 3;
};

/** 狭い幅の「昔」で、答えの行を出すか。明治期の答えは、色の意味の「ここ」が言っていれば重ねない。説明を上げているあいだは、その見出しとして残す。
 *   塗り終わる前は、区分が分かっていれば「ここ」が出るものとして扱い、出してすぐ消すことをしない。
 * @param {{ isNarrow: boolean, mode: ModeName, height: PanelHeight, here: string | null, isPainted: boolean, paintedNames: string[] }} now  here は、その点の区分名。paintedNames は、地図に映っている区分名 */
const shouldShowAnswerRow = ({ isNarrow, mode, height, here, isPainted, paintedNames }) => {
  if (!isNarrow || !isPastMode(mode) || height === "more") return true;
  if (mode === "photo") return false;
  return !here || (isPainted && !paintedNames.includes(here));
};

/** 「保存」の置き場所。地図の上に浮かべるか、板の中か、「くわしく」「共有」の並びか。低い画面には浮かべる所が無い。
 *   縦長の「写真」だけは、年代の帯に幅が要り、色の意味も無いので、低くても浮かべる。
 * @param {Screen} screen @param {{ mode: ModeName, height: PanelHeight }} now @returns {"map" | "panel" | "actions"} */
const placeSaveButton = (screen, { mode, height }) => {
  if (!isNarrowScreen(screen)) return "panel";
  if (isPastOpen({ isNarrow: true, mode, height })) return "actions";
  return linesOf(screen) >= 20.5 || (mode === "photo" && screen.width < 480) ? "map" : "panel";
};

/** 板を開くボタンの置き場所。狭い幅の「昔」で閉じているあいだだけ、「保存」の隣に「説明」と書いて出す。ほかは、答えの行に重ねる。
 * @param {Screen} screen @param {{ mode: ModeName, height: PanelHeight }} now @returns {"map" | "panel" | "answer"} */
const placeOpenButton = (screen, { mode, height }) => {
  if (!isNarrowScreen(screen) || !isPastMode(mode) || height === "more") return "answer";
  return placeSaveButton(screen, { mode, height }) === "map" ? "map" : "panel";
};

/** 色の意味の置き場所。狭い幅では地図の左下、「昔」の板を開いているあいだは板の中。 @param {{ isNarrow: boolean, mode: ModeName, height: PanelHeight }} now @returns {"map" | "panel" | "past"} */
const placeLegend = (now) => !now.isNarrow ? "panel" : isPastOpen(now) ? "past" : "map";

/** 出す写真の年代。写真の返事がまだなら、いま出している年代のまま。出さないなら null。
 * @param {object} now
 * @param {ModeName} now.mode
 * @param {"ok" | "absent" | "unreachable" | "pending" | null} now.photoState  その点の写真の答え
 * @param {import("../../domain/past/photo-history.js").PhotoHistory | null} now.photoHistory
 * @param {string | null} now.selectedKey  利用者が最後に選んだ年代
 * @param {string | null} now.shownKey  いま出している年代
 * @returns {string | null} */
const chooseEra = ({ mode, photoState, photoHistory, selectedKey, shownKey }) => {
  if (mode !== "photo") return null;
  if (!photoState || photoState === "pending") return shownKey;
  return selectEra(photoHistory, selectedKey)?.key ?? null;
};

/** 地図が、写真で全部隠れているか。土地の色・色の意味・境目の輪は、年代でなく、これを見て引っ込む。 @param {string | null} eraKey  出している年代 */
const isMapCovered = (eraKey) => eraKey !== null;

/** 地図に、土地の境目の輪を出すか。狭い幅では、その 1 行が見える、説明を上げたときだけ（「昔」の板には、その 1 行が無い）。
 * @param {{ hasBorder: boolean, mode: ModeName, isCovered: boolean, isNarrow: boolean, height: PanelHeight }} now */
const shouldShowBorder = ({ hasBorder, mode, isCovered, isNarrow, height }) =>
  hasBorder && !isCovered && mode !== "meiji" && mode !== "near" && (!isNarrow || (height === "more" && !isPastMode(mode)));

/** 資料の色を、画面に塗る形にする。 @param {import("../../domain/land/land-cover.js").Color} color */
const toCssColor = ({ red, green, blue }) => `rgb(${red},${green},${blue})`;

export { describePanel, isPastOpen, choosePanelHeight, countLegendRows, shouldShowAnswerRow, placeSaveButton, placeOpenButton, placeLegend, chooseEra, isMapCovered, shouldShowBorder, toCssColor };
