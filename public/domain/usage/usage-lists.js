// 使われ方として数えてよい、種類と値の一覧。ここに無い物は、送らないし、残さない。
//   いまは画面とサーバーも同じ一覧を持つ。ずれたら検査が落とす。足すときは、検査の側に手で書いた一覧と、/privacy も直す。
//
// 環境: ブラウザと Node とサーバー。import で読む

/**
 * @typedef {"page_load" | "map_opened" | "save_place" | "shared" | "border_judged"} UsageEventName
 * @typedef {"about" | "map" | "deep" | "saved" | "take" | "privacy" | "terms"} PageName
 * @typedef {"default" | "link" | "map" | "search" | "here"} EntryPoint
 * @typedef {"app-village" | "tsukutta.app" | "konjaku" | "search" | "share" | "other" | "direct"} Referrer
 * @typedef {"found" | "tooFar" | "outOfView" | "noLandform" | "unread"} BorderResult
 */

// page_load: 画面を開いた ／ map_opened: 地図で場所の答えが出た ／ save_place: 端末に保存できた
// shared: 共有を押した ／ border_judged: 土地の境目を調べ終えた（見つからなかったときも送る）
const EVENT_NAMES = Object.freeze(["page_load", "map_opened", "save_place", "shared", "border_judged"]);
const PAGE_NAMES = Object.freeze(["about", "map", "deep", "saved", "take", "privacy", "terms"]);
// 場所の出どころ
const ENTRY_POINTS = Object.freeze(["default", "link", "map", "search", "here"]);
// どこから来たか。other は、知らない所から。direct は、どこからでもない
const REFERRERS = Object.freeze(["app-village", "tsukutta.app", "konjaku", "search", "share", "other", "direct"]);
// 境目の結果 → 送って残す字。前の記録と続けて数えるので、字は替えない
const BORDER_TEXTS = Object.freeze({ found: "ok", tooFar: "遠い", outOfView: "見えない", noLandform: "足元が無い", unread: "読めなかった" });

export { EVENT_NAMES, PAGE_NAMES, ENTRY_POINTS, REFERRERS, BORDER_TEXTS };
globalThis.KonjakuUsageLists = { EVENT_NAMES, PAGE_NAMES, ENTRY_POINTS, REFERRERS, BORDER_TEXTS };   // 検査が、import を外して読むための橋
