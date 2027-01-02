// 使われ方の 1 件。何を数えるか、どこから来たか、訪問の印、送る中身。決めた一覧に在る値だけで作る。
//   点、場所の名、検索の字を入れる欄は無い。
//
// 環境: ブラウザと Node。import で読む

import { PAGE_NAMES, ENTRY_POINTS, REFERRERS, BORDER_TEXTS } from "./usage-lists.js";

// ---- どこから来たか。生の住所も、知らない印の字も返さない ----

// こちらが貼ったリンクの印（?from=）→ 名。share は「この場所を共有」から出た住所
const LINK_MARKS = { "app-village": "app-village", tsukutta: "tsukutta.app", "tsukutta.app": "tsukutta.app", share: "share" };

// 来た相手のホスト → 名。検索は、どの検索かを残さない。
//   検索の入口だけを合わせる。書類やメールや記事（docs.google.com、news.yahoo.co.jp など）は検索ではない。
const HOSTS = [
  [/(^|\.)app-village\.jp$/, "app-village"],
  [/(^|\.)tsukutta\.app$/, "tsukutta.app"],
  [/(^|\.)konjaku\.hidetzu\.work$/, "konjaku"],
  [/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/, "search"],   // 国ごとにホストが違う
  [/^(www\.)?bing\.com$/, "search"],
  [/^search\.yahoo\.(co\.jp|com)$/, "search"],
  [/^(html\.|lite\.)?duckduckgo\.com$/, "search"],
  [/^(www\.)?ecosia\.org$/, "search"],
  [/^(www\.)?startpage\.com$/, "search"],
];

/**
 * 知っている印、来た相手のホスト、の順に見る。
 * @param {{ from: string | null, referrer: string }} arrival  from は ?from= の字、referrer は来た相手の住所。どちらも、無ければ空
 * @returns {import("./usage-lists.js").Referrer}
 */
const toReferrer = ({ from, referrer }) => {
  const mark = from?.toLowerCase();
  if (mark && Object.hasOwn(LINK_MARKS, mark)) return LINK_MARKS[mark];   // constructor など、どの物も持つ名は、知らない印
  // 知らない印でも、リンクから来たことは分かっている。「どこからでもない」にしない
  if (!referrer) return from ? "other" : "direct";
  try {
    const { hostname } = new URL(referrer);
    return HOSTS.find(([pattern]) => pattern.test(hostname))?.[1] ?? "other";
  } catch { return "other"; }
};

// ---- 訪問の印。同じ日のあいだだけ、同じ印を使う。日が替われば別の印になり、昨日も来た人かは分からない ----

/** @typedef {{ id: string | null, day: string, isStored: boolean }} Visit  isStored は、端末に置けたか。端末の置き場に触れなければ id は null */

// 端末が作る印（crypto.randomUUID）の形
const VISIT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isVisitId = (id) => typeof id === "string" && VISIT_ID.test(id);

/**
 * 今日の印。無いか、形が違えば null で、新しく作る。
 * @param {{ day: string, stored: unknown, previous: Visit | null }} found  stored は端末に在った物、previous はこの画面で前に使った印
 * @returns {Visit | null}
 */
const findVisit = ({ day, stored, previous }) => {
  if (stored?.day === day && isVisitId(stored.id)) return { id: stored.id, day, isStored: true };
  // 置けなかった印は端末に無い。前の物を使わないと、1 件ごとに別の訪問になる
  return previous?.id && !previous.isStored && previous.day === day ? previous : null;
};

// ---- 1 件と、送る中身 ----

/**
 * @typedef {import("./usage-lists.js").EntryPoint} EntryPoint
 * @typedef { { name: "page_load", page: import("./usage-lists.js").PageName, entryPoint: EntryPoint | null }
 *   | { name: "map_opened", entryPoint: EntryPoint | null }  null は、どこから来たか分からない
 *   | { name: "save_place" } | { name: "shared" }
 *   | { name: "border_judged", border: import("./usage-lists.js").BorderResult } } UsageEvent  凍らせた素のデータ
 */

// 種類ごとの、持てる欄と、入れてよい値
const FIELDS = new Map(Object.entries({
  page_load: { page: PAGE_NAMES, entryPoint: [...ENTRY_POINTS, null, undefined] },   // undefined は、欄が無くてもよい
  map_opened: { entryPoint: [...ENTRY_POINTS, null] },
  save_place: {},
  shared: {},
  border_judged: { border: Object.keys(BORDER_TEXTS) },
}));

/** 一覧に無い値、足りない欄、知らない欄が 1 つでも在れば null。
 *  @returns {UsageEvent | null} */
const createUsageEvent = (fields) => {
  const given = { ...fields }, allowed = FIELDS.get(given.name);
  if (!allowed || Reflect.ownKeys(fields).some((key) => key !== "name" && !Object.hasOwn(allowed, key))) return null;
  const event = { name: given.name };
  for (const [key, values] of Object.entries(allowed)) {
    const value = given[key];
    if (!values.includes(value)) return null;
    event[key] = value ?? null;
  }
  return Object.freeze(event);
};

/** サーバーへ送る中身。event が UsageEvent でないか、referrer が一覧に無ければ null で、送らない。
 *  visitId が端末の作る形でなければ、印なしで送る。 */
const toUsageBody = (event, { visitId, referrer }) => {
  const valid = createUsageEvent(event);
  if (!valid || !REFERRERS.includes(referrer)) return null;
  const { name, entryPoint = null, page, border } = valid;
  return {
    event_type: name,
    session_id: isVisitId(visitId) ? visitId : null,
    referrer,
    entry_point: entryPoint,
    metadata: page ? { page } : border ? { border: BORDER_TEXTS[border] } : null,
  };
};

// ---- 送る口と、印を置く口の約束。どの口も待たせない。送れないことも、置けないことも、画面へは知らせない ----

/**
 * @typedef {object} VisitStore
 * @property {() => unknown} read  端末に在る印。無いか、壊れているか、置き場に触れなければ null
 * @property {(day: string) => Visit} create  新しい印を作って置く。置けなくても印は返す。置き場に触れなければ id は null
 *
 * @typedef {object} UsageRepository
 * @property {(body: object) => void} send  1 件を送る。呼んだその場で送り始め、届いたかは知らせない
 */

export { toReferrer, findVisit, createUsageEvent, toUsageBody };
globalThis.KonjakuUsageEvent = { toReferrer, findVisit, createUsageEvent, toUsageBody };   // 検査が、import を外して読むための橋
