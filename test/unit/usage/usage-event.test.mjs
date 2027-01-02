// 使われ方の一覧と、1 件の作り方。場所と自由な字が、どう渡しても送る中身に入らないこと。

import { test } from "node:test";
import assert from "node:assert/strict";
import * as lists from "../../../public/domain/usage/usage-lists.js";
import { toReferrer, createUsageEvent, toUsageBody } from "../../../public/domain/usage/usage-event.js";
import { toEntryPoint } from "../../../public/application/place/place.js";
import { createPoint } from "../../../public/domain/point/point.js";
import * as server from "../../../server/events.js";
import { loadScript } from "../lib.mjs";

// いまの画面が使う計算
const { KonjakuMeasure: current } = loadScript("infra/measure/measure.js", { URL });
const plain = (value) => JSON.parse(JSON.stringify(value));

// 手で書いた一覧。製品の一覧から作らない。製品だけを間違えて足したとき、ここで落ちる
const EXPECTED = {
  EVENT_NAMES: ["page_load", "map_opened", "save_place", "shared", "border_judged"],
  PAGE_NAMES: ["about", "map", "deep", "saved", "take", "privacy", "terms"],
  ENTRY_POINTS: ["default", "link", "map", "search", "here"],
  REFERRERS: ["app-village", "tsukutta.app", "konjaku", "search", "share", "other", "direct"],
  BORDER_TEXTS: { found: "ok", tooFar: "遠い", outOfView: "見えない", noLandform: "足元が無い", unread: "読めなかった" },
};
const VISIT_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

test("使われ方の一覧: 手で書いた一覧と、値も順も同じ。あとから足せない", () => {
  assert.deepEqual(plain(lists), EXPECTED);
  for (const list of Object.values(lists)) assert.ok(Object.isFrozen(list));
});

test("使われ方の一覧: いまの画面とサーバーの一覧と同じ", () => {
  for (const now of [current, server]) assert.deepEqual(
    [now.EVENTS, now.PAGES, now.ENTRIES, now.SOURCES, now.BORDERS].map((list) => [...list]),
    [EXPECTED.EVENT_NAMES, EXPECTED.PAGE_NAMES, EXPECTED.ENTRY_POINTS, EXPECTED.REFERRERS, Object.values(EXPECTED.BORDER_TEXTS)]);
});

// 作れる 55 通り。[渡す欄, 送る出どころ, 送る metadata]
const EVENTS = [
  ...EXPECTED.PAGE_NAMES.flatMap((page) => [null, ...EXPECTED.ENTRY_POINTS].map((entryPoint) => [{ name: "page_load", page, entryPoint }, entryPoint, { page }])),
  ...[...EXPECTED.ENTRY_POINTS, null].map((entryPoint) => [{ name: "map_opened", entryPoint }, entryPoint, null]),
  [{ name: "save_place" }, null, null],
  [{ name: "shared" }, null, null],
  ...Object.entries(EXPECTED.BORDER_TEXTS).map(([border, text]) => [{ name: "border_judged", border }, null, { border: text }]),
];

test("送る中身: 55 通り × どこから来たか 7 つで、決めた字と、いまの画面が送る字の両方に、1 字も違わない", () => {
  assert.equal(EVENTS.length, 55);
  for (const [fields, entryPoint, metadata] of EVENTS) for (const referrer of EXPECTED.REFERRERS) for (const visitId of [VISIT_ID, null]) {
    const event = createUsageEvent(fields), sent = JSON.stringify(toUsageBody(event, { visitId, referrer }));
    assert.deepEqual(plain(event), fields);
    assert.ok(Object.isFrozen(event));
    assert.equal(sent, JSON.stringify({ event_type: fields.name, session_id: visitId, referrer, entry_point: entryPoint, metadata }));
    assert.equal(sent, JSON.stringify(current.body({ event: fields.name, visitId, referralSource: referrer, entry: entryPoint, page: metadata?.page ?? null, border: metadata?.border ?? null })));
  }
});

test("出どころを渡さない page_load は、出どころ無しで作る", () => {
  assert.deepEqual(plain(createUsageEvent({ name: "page_load", page: "map" })), { name: "page_load", page: "map", entryPoint: null });
});

const POINT = { lon: 139.7967, lat: 35.6553 };
const PLACE = { point: createPoint(POINT), origin: "saved" }, SAVED_PLACE = { ...PLACE, name: "豊洲" };
const FAILURE = Object.assign(new Error("35.6553,139.7967 豊洲を読めない"), { point: POINT });
const LEAKS = [PLACE, SAVED_PLACE, POINT, FAILURE, new Error("豊洲"), "豊洲", "35.65530,139.79670", 35.6553, "https://example.test/?ll=35.6553,139.7967",
  [PLACE], ["map"], [["map"]], { toString: () => "map" }, new String("map"), new Map([["map", PLACE]]), () => "map", Symbol("豊洲"), true, "", "constructor", "__proto__", "toString", "MAP", " map", "map "];

test("場所と自由な字: どの欄に、丸ごとの場所や例外を入れても、作れない", () => {
  for (const [fields] of EVENTS) for (const key of Object.keys(fields)) for (const leak of LEAKS)
    assert.equal(createUsageEvent({ ...fields, [key]: leak }), null, `${JSON.stringify(fields)} の ${key}`);
});

test("場所と自由な字: 知らない欄が 1 つでも付いていたら、作れない。見えない欄と、ほかの種類の欄も", () => {
  for (const [fields] of EVENTS) {
    for (const key of ["point", "lon", "lat", "origin", "place", "query", "message", "metadata", "session_id", Symbol("point")]) for (const leak of [...LEAKS, null, undefined])
      assert.equal(createUsageEvent({ ...fields, [key]: leak }), null, `${JSON.stringify(fields)} に ${String(key)}`);
    assert.equal(createUsageEvent(Object.defineProperty({ ...fields }, "point", { value: POINT })), null);
    for (const [key, value] of [["page", "map"], ["entryPoint", "map"], ["border", "found"]])
      if (!(key in fields)) assert.equal(createUsageEvent({ ...fields, [key]: value }), null, `${JSON.stringify(fields)} に ${key}`);
  }
});

test("場所と自由な字: 丸ごと渡しても、種類の名を付けて渡しても、作れない", () => {
  for (const leak of [...LEAKS, null, undefined, {}, []]) {
    assert.equal(createUsageEvent(leak), null);
    assert.equal(toUsageBody(leak, { visitId: VISIT_ID, referrer: "direct" }), null);
  }
  for (const name of EXPECTED.EVENT_NAMES) {
    for (const leak of [PLACE, SAVED_PLACE, POINT, { ...FAILURE }]) assert.equal(createUsageEvent({ ...leak, name }), null, name);
    assert.equal(createUsageEvent(Object.assign(new Error("豊洲"), { name })), null, name);
  }
  assert.equal(createUsageEvent(Object.create({ name: "shared" })), null);   // 自分の欄でない物は読まない
});

test("欄が足りないか、別の表の値なら、作れない", () => {
  for (const fields of [{ name: "page_load" }, { name: "page_load", entryPoint: "map" }, { name: "map_opened" }, { name: "map_opened", entryPoint: undefined }, { name: "border_judged" },
    { name: "border_judged", border: "遠い" }, { name: "map_opened", entryPoint: "saved" }, { name: "map_opened", entryPoint: "hereEarlier" }, { name: "detail_view" }, { name: "deep_accessed" }])
    assert.equal(createUsageEvent(fields), null, JSON.stringify(fields));
});

test("送る中身: 作る口を通さずに組んだ物、訪問の印、どこから来たかからも、場所と自由な字は入らない", () => {
  for (const [fields] of EVENTS) for (const leak of LEAKS) {
    assert.equal(toUsageBody({ ...fields, point: leak }, { visitId: VISIT_ID, referrer: "direct" }), null);
    assert.equal(toUsageBody(fields, { visitId: VISIT_ID, referrer: leak }), null);
    assert.equal(toUsageBody(fields, { visitId: leak, referrer: "direct", point: leak }).session_id, null);
  }
  for (const visitId of [undefined, `${VISIT_ID} 豊洲`, `豊洲${VISIT_ID}`, `${VISIT_ID}\n`, "Toyosu", "35-6553"]) assert.equal(toUsageBody({ name: "shared" }, { visitId, referrer: "direct" }).session_id, null);
});

test("読むたびに違う値を返す物を渡しても、確かめた値だけが入る", () => {
  let count = 0;
  const event = createUsageEvent({ name: "map_opened", get entryPoint() { return count++ ? "豊洲" : "map"; } });
  assert.deepEqual(plain(event), { name: "map_opened", entryPoint: "map" });
});

test("場所の出どころ 8 つを、数える 5 つと「分からない」にまとめる。知らない物と、丸ごとの場所では、送る 1 件を作れない", () => {
  const pairs = { default: "default", link: "link", opened: null, saved: "link", map: "map", search: "search", here: "here", hereEarlier: "here" };
  for (const [origin, entryPoint] of Object.entries(pairs)) {
    assert.equal(toEntryPoint(origin), entryPoint);
    assert.equal(createUsageEvent({ name: "map_opened", entryPoint: toEntryPoint(origin) }).entryPoint, entryPoint);
  }
  for (const leak of LEAKS.filter((value) => value !== "map")) {
    assert.equal(toEntryPoint(leak), undefined);
    assert.equal(createUsageEvent({ name: "map_opened", entryPoint: toEntryPoint(leak) }), null);
  }
});

// ---- どこから来たか。答えは手で書き、いまの画面とも比べる ----
const HOSTS = [
  ["", null],   // どこからでもない
  ["https://www.google.com/search?q=%E8%B1%8A%E6%B4%B2", "search"], ["https://google.co.jp/", "search"], ["https://www.google.co.uk/", "search"], ["https://www.bing.com/search?q=x", "search"],
  ["https://search.yahoo.co.jp/search", "search"], ["https://search.yahoo.com/", "search"], ["https://duckduckgo.com/", "search"], ["https://lite.duckduckgo.com/", "search"], ["https://html.duckduckgo.com/", "search"],
  ["https://www.ecosia.org/", "search"], ["https://startpage.com/", "search"],
  ["https://docs.google.com/document/d/1", "other"], ["https://mail.google.com/mail/u/0", "other"], ["https://news.yahoo.co.jp/articles/abc", "other"], ["https://notgoogle.com/", "other"],
  ["https://google.com.example.com/", "other"], ["https://example.com/?ll=35.6553,139.7967", "other"], ["https://tsukutta.app.example.com/", "other"], ["https://notsukutta.app/", "other"],
  ["https://www.app-village.jp/apps", "app-village"], ["https://app-village.jp/", "app-village"], ["https://tsukutta.app/apps/1", "tsukutta.app"],
  ["https://konjaku.hidetzu.work/about", "konjaku"], ["https://dev.konjaku.hidetzu.work/", "konjaku"],
  ["これは URL ではない", "other"], ["android-app://com.google.android.gm/", "other"],
];
const MARKS = [[null, null], ["", null], ["app-village", "app-village"], ["tsukutta", "tsukutta.app"], ["tsukutta.app", "tsukutta.app"], ["share", "share"], ["SHARE", "share"],
  ["note", "unknown"], ["x", "unknown"], ["豊洲", "unknown"], ["35.6553,139.7967", "unknown"], [" share", "unknown"]];

test("どこから来たか: 知っている印 → 相手のホスト → 知らない印、の順に決める。いまの画面とも同じ", () => {
  for (const [referrer, host] of HOSTS) for (const [from, mark] of MARKS) {
    const expected = mark && mark !== "unknown" ? mark : host ?? (mark ? "other" : "direct"), label = `${from} ${referrer}`;
    assert.equal(toReferrer({ from, referrer }), expected, label);
    assert.equal(current.referralSource({ from, referrer }), expected, label);
  }
});

test("どこから来たか: constructor のように、どの物も持つ名は、知らない印。いまの画面とも同じ", () => {
  for (const from of [...Object.getOwnPropertyNames(Object.prototype), "Constructor"]) for (const [referrer, host] of HOSTS) {
    assert.equal(toReferrer({ from, referrer }), host ?? "other", `${from} ${referrer}`);
    assert.equal(current.referralSource({ from, referrer }), host ?? "other", `${from} ${referrer}`);
  }
});
