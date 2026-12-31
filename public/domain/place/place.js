// 選んだ場所。地球の上の 1 点と、どこから来たか。開いたときの最初の場所と、このタブが覚えておく字も、ここで決める。
//   町名は持たない（保存した場所だけが持つ）。画面の字は answer.js の WHERE。覚えの置き場は触らない。
//   使うのは application/place/select-place.js だけ。画面は、そちらを通す。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuPlace

import * as KonjakuPlaceArg from "./url.js";
import * as KonjakuPoint from "../point.js";

/**
 * hereEarlier は、前に現在地で選んだ場所。いまもそこに居るとは言えない。
 * @typedef {"default" | "link" | "saved" | "map" | "search" | "here" | "hereEarlier"} Origin
 * @typedef {{ readonly point: import("../point.js").Point, readonly origin: Origin }} Place
 * @typedef {"map" | "land" | "meiji" | "photo" | "near"} Mode  いま選べる見かたの名
 */

// 計測に送る入口は 5 つ。覚えの from にも、この 5 つの字を書く
const ENTRY_POINT_BY_ORIGIN = new Map([["default", "default"], ["link", "link"], ["saved", "link"], ["map", "map"], ["search", "search"], ["here", "here"], ["hereEarlier", "here"]]);
const ENTRY_POINTS = new Set(ENTRY_POINT_BY_ORIGIN.values());

/** 計測に渡してよいのは、この返りだけ。場所は渡さない。 */
const toEntryPoint = (origin) => ENTRY_POINT_BY_ORIGIN.get(origin);

/** 点が無いか、知らない origin なら null。 @returns {Place | null} */
const createPlace = ({ point, origin }) => (point && ENTRY_POINT_BY_ORIGIN.has(origin) ? Object.freeze({ point, origin }) : null);

/** 時がたったあとの origin。現在地だけが替わる。 */
const toEarlierOrigin = (origin) => (origin === "here" ? "hereEarlier" : origin);

const TOYOSU = KonjakuPoint.createPoint({ lon: 139.7967, lat: 35.6553 });

// 覚えの字から、使ってよい場所を取り出す。使わないとき、壊れているときは null。
//   場所つきの URL を新しく開いたときは、URL の場所が勝つ。読み直しと「戻る」のときだけ、
//   その URL を開いたあとに選んだ場所を出す。
const recall = ({ remembered, linked, ll, navigationType, modeNames }) => {
  try {
    const v = JSON.parse(remembered), { state, point } = KonjakuPlaceArg.readPlace({ ll: `${v.lat},${v.lon}` });
    if (state !== "ok" || !ENTRY_POINTS.has(v.from)) return null;
    const isContinuing = v.ll === ll && (navigationType === "reload" || navigationType === "back_forward");
    if (linked.state !== "none" && !isContinuing) return null;
    const origin = v.from === "link" && v.saved === true ? "saved" : toEarlierOrigin(v.from);
    return { place: createPlace({ point, origin }), mode: modeNames.includes(v.mode) ? v.mode : "map", isAnswerOpen: v.open === true, isFromMemory: true };
  } catch { return null; }
};

/**
 * 始まりの場所。覚えていた場所、URL の場所、豊洲の順。
 *   共有リンクや、保存した場所から開いたときは、答えまで出す。戻ってきたときは、さっきのまま。
 * @param {object} opening
 * @param {string | null} opening.remembered  覚えの字
 * @param {object} opening.linked  URL の場所（url.js の readPlace の答え）
 * @param {string} opening.ll  URL の場所の字のまま
 * @param {string} [opening.navigationType]  ブラウザの言う navigate・reload・back_forward
 * @param {string[]} opening.modeNames  いま選べる見かたの名
 * @param {boolean} opening.wasOnList  保存の一覧から来たか。同じ URL でも「共有リンクの場所」と言わない
 * @returns {{ place: Place, mode: Mode, isAnswerOpen: boolean, isFromMemory: boolean }}
 */
const decideStart = (opening) => recall(opening) ?? (opening.linked.state === "ok"
  ? { place: createPlace({ point: opening.linked.point, origin: opening.wasOnList ? "saved" : "link" }), mode: "map", isAnswerOpen: true, isFromMemory: false }
  : { place: createPlace({ point: TOYOSU, origin: "default" }), mode: "map", isAnswerOpen: false, isFromMemory: false });

/** 覚える字。前の版も読むので、欄の名も並びも変えない。ll は、開いた URL の場所の字。 */
const serializeMemory = ({ place: { point: { lat, lon }, origin }, ll, mode, isAnswerOpen }) =>
  JSON.stringify({ lat, lon, from: toEntryPoint(origin), ll, mode, open: isAnswerOpen, saved: origin === "saved" });

export { createPlace, toEntryPoint, toEarlierOrigin, decideStart, serializeMemory };
globalThis.KonjakuPlace = { createPlace, toEntryPoint, toEarlierOrigin, decideStart, serializeMemory };   // まだ globalThis から引いている側（検査）のための橋
