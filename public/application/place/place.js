// 選んだ場所。地球の上の 1 点と、どこから来たか。開いたときの最初の場所と、このタブが覚えておく字も、ここで決める。
//   町名は持たない（保存した場所だけが持つ）。画面の字も、覚えの置き場も知らない。
//   画面は直に読まず、場所を選ぶ手順を通す。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuPlace

import * as KonjakuPlaceArg from "./url.js";
import * as KonjakuPoint from "../../domain/point/point.js";

/**
 * hereEarlier は、前に現在地で選んだ場所。いまもそこに居るとは言えない。
 * link は共有したリンク、opened は、その印の無いリンク。
 * @typedef {"default" | "link" | "opened" | "saved" | "map" | "search" | "here" | "hereEarlier"} Origin
 * @typedef {{ readonly point: import("../../domain/point/point.js").Point, readonly origin: Origin }} Place
 * @typedef {"map" | "land" | "meiji" | "photo" | "near"} Mode  いま選べる見かたの名
 */

// 計測に送る入口は 5 つ。覚えの from にも、この 5 つの字を書く
const ENTRY_POINT_BY_ORIGIN = new Map([["default", "default"], ["link", "link"], ["opened", null], ["saved", "link"], ["map", "map"], ["search", "search"], ["here", "here"], ["hereEarlier", "here"]]);
const ENTRY_POINTS = new Set([...ENTRY_POINT_BY_ORIGIN.values()].filter(Boolean));

/** 計測に渡してよいのは、この返りだけ。場所は渡さない。印の無いリンクは、どこから来たか分からないので、null。 */
const toEntryPoint = (origin) => ENTRY_POINT_BY_ORIGIN.get(origin);

/** 点が無いか、知らない origin なら null。 @returns {Place | null} */
const createPlace = ({ point, origin }) => (point && ENTRY_POINT_BY_ORIGIN.has(origin) ? Object.freeze({ point, origin }) : null);

/** 時がたったあとの origin。現在地だけが替わる。 */
const toEarlierOrigin = (origin) => (origin === "here" ? "hereEarlier" : origin);

const TOYOSU = KonjakuPoint.createPoint({ lon: 139.7967, lat: 35.6553 });

const pickView = ({ linkedMode = "map", linkedEraKey = null }) => ({ mode: linkedMode, eraKey: linkedEraKey });
// 覚えの字から、使ってよい場所を取り出す。使わないとき、壊れているときは null。
//   場所と見かたは、URL に在れば、いつも URL。読み直しか「戻る」で、覚えと同じ場所のときだけ、名乗りと、答えを出していたかを、覚えから取る。
//   場所の無い URL では、場所も見かたも覚えから。
const isContinuing = ({ navigationType }) => navigationType === "reload" || navigationType === "back_forward";
const recall = (opening) => {
  const { remembered, linked, modeNames } = opening;
  try {
    const v = JSON.parse(remembered), { state, point } = KonjakuPlaceArg.readPlace({ ll: `${v.lat},${v.lon}` });
    if (state !== "ok" || !ENTRY_POINTS.has(v.from)) return null;
    const isSamePlace = linked.state === "ok" && isContinuing(opening) && KonjakuPlaceArg.placeLink(linked.point) === KonjakuPlaceArg.placeLink(point);
    if (linked.state !== "none" && !isSamePlace) return null;
    const origin = v.from === "link" && v.saved === true ? "saved" : v.from === "link" && v.opened === true ? "opened" : toEarlierOrigin(v.from);
    const view = isSamePlace ? pickView(opening) : { mode: modeNames.includes(v.mode) ? v.mode : "map", eraKey: v.view?.era ?? null };
    return { place: createPlace({ point, origin }), ...view, isAnswerOpen: v.open === true, isFromMemory: true };
  } catch { return null; }
};

/**
 * 始まりの場所。覚えていた場所、URL の場所、豊洲の順。
 *   共有リンクや、保存した場所から開いたときは、答えまで出す。戻ってきたときは、さっきのまま。
 * @param {object} opening
 * @param {string | null} opening.remembered  覚えの字
 * @param {object} opening.linked  URL の場所（readPlace の答え）
 * @param {boolean} [opening.isShared]  URL に、共有したリンクの印が在るか
 * @param {Mode} [opening.linkedMode]  URL の見かた
 * @param {string | null} [opening.linkedEraKey]  URL の写真の年代
 * @param {string} [opening.navigationType]  ブラウザの言う navigate・reload・back_forward
 * @param {string[]} opening.modeNames  いま選べる見かたの名
 * @param {boolean} opening.wasOnList  保存の一覧から来たか。同じ URL でも「リンクで開いた場所」と言わない
 * @returns {{ place: Place, mode: Mode, eraKey: string | null, isAnswerOpen: boolean, isFromMemory: boolean }}
 */
const decideStart = (opening) => recall(opening) ?? (opening.linked.state === "ok"
  ? { place: createPlace({ point: opening.linked.point, origin: opening.wasOnList && !isContinuing(opening) ? "saved" : opening.isShared ? "link" : "opened" }), ...pickView(opening), isAnswerOpen: true, isFromMemory: false }
  : { place: createPlace({ point: TOYOSU, origin: "default" }), mode: "map", eraKey: null, isAnswerOpen: false, isFromMemory: false });

/** 覚える字。前の版も読むので、前から在る欄の名も並びも変えない。ll は、URL に書いた場所の字。view は、URL に書いた見かた。 */
const serializeMemory = ({ place: { point, origin }, mode, view, isAnswerOpen }) =>
  JSON.stringify({ lat: point.lat, lon: point.lon, from: toEntryPoint(origin) ?? "link", ll: KonjakuPoint.formatPoint(point), mode, open: isAnswerOpen, saved: origin === "saved",
    ...(origin === "opened" && { opened: true }), ...(view?.mode && { view }) });

export { createPlace, toEntryPoint, toEarlierOrigin, decideStart, serializeMemory };
globalThis.KonjakuPlace = { createPlace, toEntryPoint, toEarlierOrigin, decideStart, serializeMemory };   // まだ globalThis から引いている側（検査）のための橋
