// 1 つの場所の答えと見かたから、板に出す物を決める計算。字は見ない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { viewPlace } from "../../../public/application/land/view-place.js";

const POINT = { lon: 139.7967, lat: 35.6553 }, UNREAD = createAnswer({ errorCode: "serverError" }), NO_CLASS = createAnswer({ reason: "noClass" });
const LANDFORM = createAnswer({ value: { natural: { key: "marsh", displayKey: "marsh" }, artificial: null, isCoarse: false } });
const LAND_COVER = createAnswer({ value: { key: "paddy", displayKey: "paddy", isLine: false } });
const BORDER = { point: POINT, displacement: { direction: "N", distance: 120 }, from: { key: "marsh" }, to: { key: "terrace" } };
const WATER = { direction: "E", distance: 300 };
const answerOf = (more = {}) => ({ point: POINT, landform: LANDFORM, landCover: LAND_COVER, photoHistory: null, border: null, nearestWater: null, ...more });
const view = (answer, state = {}) => viewPlace({ answer, origin: "map", mode: "map", eraKey: null, availability: { photo: null }, nearbyLead: null, ...state });
const kindOf = (answer, state) => view(answer, state).lead.kind;

test("まだ何も出していなければ、どの見かたでも「まだ」だけ。押せる物も読み上げる物も無い", () => {
  for (const mode of ["map", "land", "meiji", "photo", "near"])
    assert.deepEqual(view(null, { mode, origin: "here" }), { origin: "here", lead: { kind: "loading" }, border: null, story: null,
      sources: { landform: null, landCover: null, photoHistory: null }, here: null, link: null, canShare: false, canExpand: false, failures: [], voiceKey: null });
});

test("見出しに出す物は、見かたで決まる。その見かたの物が届いていなければ「まだ」", () => {
  const noCover = answerOf({ landCover: null });
  assert.deepEqual(["map", "land", "meiji", "photo", "near"].map((mode) => kindOf(answerOf(), { mode })), ["headline", "landform", "landCover", "loading", "headline"]);
  assert.deepEqual(["map", "land", "meiji", "photo", "near"].map((mode) => kindOf(noCover, { mode })), ["loading", "landform", "loading", "loading", "loading"]);
  assert.equal(view(answerOf()).lead.headline.from, "landCover");
});

test("写真の見出しは、出している年代。無ければ、1 つも読めなかったか、無いか。無くても、明治期の返事を待つあいだは「まだ」", () => {
  const photo = (state, answer = answerOf()) => view(answer, { mode: "photo", ...state });
  assert.deepEqual(photo({ eraKey: "1945", availability: { photo: "unreachable" } }).lead, { kind: "photo", eraKey: "1945" });
  assert.deepEqual([null, "ok", "absent", "unreachable"].map((state) => photo({ availability: { photo: state } }).lead.kind), ["loading", "loading", "photoAbsent", "photoUnread"]);
  assert.equal(photo({ availability: { photo: "absent" } }, answerOf({ landCover: null })).lead.kind, "loading");
  assert.deepEqual([photo({ eraKey: "1945" }).voiceKey, photo({ availability: { photo: "unreachable" } }).voiceKey, photo({ availability: { photo: "absent" } }).voiceKey], [null, "place", null]);
});

test("「近く」の見出しは、「近く」でだけ使う。調べているあいだは読み上げない", () => {
  const nearbyLead = { text: "字", isLoading: false };
  assert.deepEqual(view(answerOf(), { mode: "near", nearbyLead }).lead, { kind: "nearby", text: "字" });
  assert.equal(kindOf(answerOf(), { mode: "map", nearbyLead }), "headline");
  assert.deepEqual([false, true].map((isLoading) => view(answerOf(), { mode: "near", nearbyLead: { text: "字", isLoading } }).voiceKey), ["nearby", null]);
});

test("近くの水面が見つかると、明治期の見出しに入る", () => {
  const found = answerOf({ landCover: NO_CLASS, nearestWater: createAnswer({ value: WATER }) });
  assert.deepEqual([view(found, { mode: "meiji" }).lead.nearestWater, view(found, { mode: "meiji" }).voiceKey], [WATER, "place"]);
  assert.deepEqual([view(answerOf(), { mode: "meiji" }).lead.nearestWater, view(answerOf(), { mode: "meiji" }).voiceKey], [null, "place"]);
});

test("境目は、この答えに在るときだけ。一部だけ読めて見つかった物も出す", () => {
  assert.deepEqual([{}, { errorCode: "serverError" }].map((unread) => view(answerOf({ border: createAnswer({ value: BORDER, ...unread }) })).border), [BORDER, BORDER]);
  for (const border of [null, UNREAD, createAnswer({ reason: "notFullySeen" }), createAnswer({ reason: "noBorderWithin" })]) assert.equal(view(answerOf({ border })).border, null);
});

test("地形が無いか読めなければ、続きと共有は出さず、表の地形の行には、その答えを渡す。くわしくへの行き先と、板を開くことはできる", () => {
  const partial = createAnswer({ errorCode: "serverError", value: LANDFORM.value });
  for (const landform of [LANDFORM, partial]) {
    const { story, sources, canShare } = view(answerOf({ landform }));
    assert.deepEqual([story, sources.landform, sources.landCover, canShare], [landform, landform, LAND_COVER, true]);
  }
  for (const landform of [NO_CLASS, createAnswer({ errorCode: "notFound" }), UNREAD]) {
    const { story, sources, canShare, link, canExpand } = view(answerOf({ landform }));
    assert.deepEqual([story, sources.landform, canShare, link, canExpand], [null, landform, false, POINT, true]);
  }
});

test("地形が無いか読めないとき、表の明治期の行は、見出しに使った区分が在るときだけ出す", () => {
  const levee = createAnswer({ value: { key: "levee", displayKey: "levee", isLine: true } });
  for (const landform of [NO_CLASS, createAnswer({ errorCode: "notFound" }), UNREAD]) {
    for (const mode of ["map", "land", "meiji", "photo", "near"]) assert.equal(view(answerOf({ landform }), { mode }).sources.landCover, LAND_COVER, mode);
    for (const landCover of [UNREAD, NO_CLASS, createAnswer({ reason: "unknownColor" }), createAnswer({ errorCode: "notFound" }), levee, null])
      assert.equal(view(answerOf({ landform, landCover })).sources.landCover, null);
  }
});

test("色の意味の「ここ」は、明治期では明治期の答え、ほかは地形", () => {
  assert.deepEqual(["map", "land", "photo", "near", "meiji"].map((mode) => Object.keys(view(answerOf(), { mode }).here)[0]), ["landform", "landform", "landform", "landform", "landCover"]);
  assert.deepEqual([view(answerOf({ landform: UNREAD })).here, view(answerOf({ landCover: null }), { mode: "meiji" }).here], [null, null]);
});

test("読めなかった物だけを並べる。無い物は入れない。わけの名が在れば、そのまま渡す", () => {
  assert.deepEqual(view(answerOf({ landform: { ...UNREAD, errorCode: "a" }, landCover: { state: "unreachable", value: null } })).failures, [{ item: "landform", errorCode: "a" }, { item: "landCover", errorCode: null }]);
  assert.deepEqual(view(answerOf({ landform: NO_CLASS, landCover: createAnswer({ errorCode: "notFound" }) })).failures, []);
});

test("前の場所の物は残らない。同じ答えと見かたなら、前に何を描いていても同じ", () => {
  const next = answerOf({ landform: NO_CLASS, landCover: UNREAD }), first = view(next);
  view(answerOf({ border: createAnswer({ value: BORDER }) }), { mode: "land" });
  assert.deepEqual(view(next), first);
  assert.equal(first.border, null);
});

test("読み上げ: 明治期が無いことは、写真が在るか読めないと分かってから。どちらも無いと言ったあとは、見出しを重ねて読まない", () => {
  const found = answerOf({ landCover: createAnswer({ errorCode: "notFound" }) }), voice = (photo, state) => view(found, { mode: "meiji", availability: { photo }, ...state }).voiceKey;
  assert.deepEqual([null, "pending", "absent", "ok", "unreachable"].map((photo) => voice(photo)), [null, null, null, "place", "place"]);
  assert.equal(view(answerOf(), { mode: "meiji", availability: { photo: "pending" } }).voiceKey, "place", "明治期が在れば、待たない");
  assert.deepEqual([false, true].map((isPastGone) => view(found, { isPastGone }).voiceKey), ["place", null]);
});
