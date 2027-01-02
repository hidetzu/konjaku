// 地図画面の見かたの表と、利用者が選んだ物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { MODES, START_SELECTION, findSubmode, selectMode, selectSubmode, selectEra, selectPast, findPastToShow, findMissingPast, toModeName, selectByModeName, toModeView, selectByView, findReads } from "../../public/application/place/modes.js";
import { createAnswer } from "../../public/domain/answer.js";
import { viewPlace } from "../../public/application/land/view-place.js";
import { findEraToShow } from "../../public/text/era-names.js";
import { createAnswerIn } from "./lib.mjs";

const NAMES = ["map", "land", "meiji", "photo", "near"];

test("はじめは地図。サブモードも年代も、まだ選んでいない", () => assert.deepEqual(START_SELECTION, { mode: "map", submodes: {}, eraKey: null }));

test("ボタンの名で選ぶと、同じ名に戻る。明治期と写真は、どちらも「昔」になる", () => {
  for (const before of NAMES) for (const name of NAMES) {
    const selection = selectByModeName(selectByModeName(START_SELECTION, before), name);
    assert.equal(toModeName(selection), name, `${before} → ${name}`);
    assert.equal(selection.mode, name === "meiji" || name === "photo" ? "past" : name);
  }
});

test("URL に書いて読むと、選んだ物が戻る。知らない字は、地図か、その見かたの先頭か、年代なし", () => {
  const views = [[START_SELECTION, {}], [selectMode(START_SELECTION, "land"), { mode: "land" }], [selectMode(START_SELECTION, "near"), { mode: "near" }], [selectMode(START_SELECTION, "past"), { mode: "past" }],
    ...["meiji", "photo"].map((sub) => [selectSubmode(START_SELECTION, "past", sub), { mode: "past", sub }]),
    ...["1936", "1945", "1961", "1974", "1979", "1984", "1987"].map((era) => [selectEra(selectByModeName(START_SELECTION, "photo"), era), { mode: "past", sub: "photo", era }])];
  for (const [selection, view] of views) assert.deepEqual([toModeView(selection), selectByView(view)], [view, selection], JSON.stringify(view));
  for (const name of ["map", "land", "meiji", "near"]) assert.equal(toModeView(selectByModeName(selectEra(START_SELECTION, "1961"), name)).era, undefined, name);   // 年代は、写真のときだけ
  for (const mode of [null, undefined, "", "xyz", "Land", "meiji", "toString"]) assert.deepEqual(selectByView({ mode, sub: "photo", era: "1961" }).mode, "map", String(mode));
  for (const sub of [null, "", "xyz", "find"]) assert.deepEqual(selectByView({ mode: "past", sub, era: "1961" }), selectMode(START_SELECTION, "past"), String(sub));
  for (const era of [null, "", "1937", "写真", "toString"]) assert.deepEqual(selectByView({ mode: "past", sub: "photo", era }), selectByModeName(START_SELECTION, "photo"), String(era));
  assert.deepEqual(selectByView({ mode: "land", sub: "photo" }), selectMode(START_SELECTION, "land"));
});

test("選んだサブモードと年代は、ほかの見かたから戻っても残る。まだ選んでいなければ、並びの先頭を出す", () => {
  const photo = Object.freeze(selectEra(selectSubmode(START_SELECTION, "past", "photo"), "1961"));
  assert.deepEqual(photo, { mode: "past", submodes: { past: "photo" }, eraKey: "1961" });
  assert.deepEqual(selectMode(selectMode(photo, "near"), "past"), photo);
  for (const name of NAMES) assert.equal(selectByModeName(selectByModeName(photo, name), "photo").eraKey, "1961", name);
  assert.deepEqual(["map", "past", "land", "near"].map((mode) => findSubmode(selectMode(START_SELECTION, mode))), ["answer", "meiji", "color", "find"]);
  assert.deepEqual(selectEra(START_SELECTION, "1936"), { mode: "map", submodes: {}, eraKey: "1936" });   // 年代だけを替える
});

test("表の取得先の名は、答えの source に在る名だけ。サブモードの名は、見かたの中で重ならない", () => {
  const folder = new URL("../../public/infra/", import.meta.url);
  const sources = new Set(readdirSync(folder, { recursive: true }).filter((file) => file.endsWith(".js"))
    .flatMap((file) => [...readFileSync(new URL(file, folder), "utf8").matchAll(/\bsource: "(\w+)"/g)].map(([, name]) => name)));
  assert.equal(new Set(MODES.map(({ mode, submode }) => `${mode} ${submode}`)).size, MODES.length);
  for (const { mode, reads } of MODES) { assert.ok(reads.length, mode); for (const name of reads) assert.ok(sources.has(name), `${mode}: ${name}`); }
});

test("ボタンの見かたが読む取得先は、表から引く", () =>
  assert.deepEqual(NAMES.map(findReads), [["landform", "landCover", "photos"], ["landform"], ["landCover"], ["photos"], ["monuments", "landform", "walks"]]));

// ---- 「昔」で、はじめに出す 1 枚 ----

const PAST_STATES = ["ok", "absent", "unreachable", "pending"];
test("「昔」を初めて押すと明治期。明治期が無いと分かっていて、写真が在るときだけ、いちばん古い写真", () => {
  for (const meiji of PAST_STATES) for (const photo of PAST_STATES) {
    const selection = selectPast(START_SELECTION, { meiji, photo });
    assert.deepEqual(selection, { mode: "past", submodes: { past: meiji === "absent" && photo === "ok" ? "photo" : "meiji" }, eraKey: null }, `明治期 ${meiji} 写真 ${photo}`);
  }
});

test("「昔」で無いと断るのは、選んだ物が出ていないときだけ。初めてなら、明治期を選んだのと同じ", () => {
  const first = START_SELECTION, photo = selectSubmode(first, "past", "photo"), meiji = selectSubmode(first, "past", "meiji");
  assert.deepEqual([first, meiji, photo].map((selection) => ["meiji", "photo"].map((shown) => findMissingPast(selection, shown))), [[null, "meiji"], [null, "meiji"], ["photo", null]]);
});

test("2 度目からは、前に選んだ物。その場所に在るかでは替えない", () => {
  for (const chosen of ["meiji", "photo"]) for (const meiji of PAST_STATES) for (const photo of PAST_STATES)
    assert.equal(selectPast(selectMode(selectSubmode(START_SELECTION, "past", chosen), "land"), { meiji, photo }).submodes.past, chosen);
});

test("選んだ物が無いと分かり、もう片方が在るときだけ、もう片方を出す。写真が無ければ、明治期を読めないときも明治期。待つあいだに押された明治期は、写真に替えない", () => {
  for (const meiji of PAST_STATES) for (const photo of PAST_STATES) for (const isHeld of [false, true]) {
    const shownFor = (chosen) => findPastToShow(selectSubmode(START_SELECTION, "past", chosen), { meiji, photo }, { isHeld }), name = `明治期 ${meiji} 写真 ${photo} ${isHeld}`;
    assert.equal(shownFor("meiji"), meiji === "absent" && photo === "ok" && !isHeld ? "photo" : "meiji", name);
    assert.equal(shownFor("photo"), photo === "absent" && ["ok", "unreachable"].includes(meiji) ? "meiji" : "photo", name);
  }
  assert.equal(findPastToShow(START_SELECTION, { meiji: "absent", photo: "ok" }), "photo");   // まだ選んでいないとき
});

// ---- 見かた × 昔の中の選び × その場所の資料（在る・無い・読めない・まだ）。出す物は、選びと、その資料だけで決まる ----

const ERA_KEYS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"], STATES = ["ok", "absent", "unreachable", null];
const answerOf = (state, value) => state && createAnswerIn(createAnswer, state, { value });
// 在るときは 1945 と 1974 だけが残る
const photosOf = (state) => state && { eras: ERA_KEYS.map((key) => ({ key, answer: answerOf(state === "ok" && !["1945", "1974"].includes(key) ? "absent" : state, true) })) };
const PASTS = [["meiji", null], ["meiji", "1974"], ["photo", null], ["photo", "1974"], ["photo", "1961"]];

test("どの見かたと昔の選びでも、出す物は、選んだ物の資料だけで決まる。無い・読めない・まだを、ほかの資料で埋めない", () => {
  let count = 0;
  for (const mode of ["map", "past", "land", "near"]) for (const [kind, eraKey] of PASTS) for (const landCover of STATES) for (const photo of STATES) {
    const selection = selectMode(selectSubmode(selectEra(START_SELECTION, eraKey), "past", kind), mode), name = `${mode} ${kind} ${eraKey} 明治期 ${landCover} 写真 ${photo}`;
    const answer = { point: { lon: 139.8, lat: 35.6 }, landform: null, landCover: answerOf(landCover, { key: "paddy", displayKey: "paddy", isLine: false }), photoHistory: photosOf(photo), border: null, nearestWater: null };
    const era = toModeName(selection) === "photo" && photo ? findEraToShow(answer.photoHistory, selection.eraKey) : null;
    const { lead } = viewPlace({ answer, origin: "tap", mode: toModeName(selection), eraKey: era?.key ?? null, availability: { photo }, nearbyLead: mode === "near" ? { text: "近くの字", isLoading: false } : null });
    const expected = mode === "near" ? { kind: "nearby", text: "近くの字" }
      : mode === "land" ? { kind: "loading" }   // 地形は、まだ届いていない
      : mode === "map" ? null   // 2 つの資料から選ぶ所。ここでは、昔の選びで替わらないことだけを見る
      : kind === "meiji" ? (landCover ? { kind: "landCover", answer: answer.landCover, nearestWater: null } : { kind: "loading" })
      : photo === "ok" ? { kind: "photo", eraKey: eraKey === "1974" ? "1974" : "1945" }   // 選んだ年代が無ければ、いちばん古い物
      : photo === "unreachable" ? { kind: "photoUnread" } : photo === "absent" && landCover ? { kind: "photoAbsent" } : { kind: "loading" };
    if (expected) assert.deepEqual(lead, expected, name);
    else assert.deepEqual(lead, viewPlace({ answer, origin: "tap", mode: "map", eraKey: null, availability: { photo }, nearbyLead: null }).lead, name);
    assert.deepEqual([selection.submodes.past, selection.eraKey], [kind, eraKey], name);   // 資料が無くても、選んだ物は替わらない
    count++;
  }
  assert.equal(count, 4 * 5 * 4 * 4);
});

test("「昔」で、明治期と写真の返事がそろえば、どの組でも「調べています」は残らない。写真が無いことと、明治期を読めないことは、どちらも言う", () => {
  for (const chosen of ["meiji", "photo"]) for (const isHeld of [false, true]) for (const landCover of STATES) for (const photo of STATES) {
    const selection = selectSubmode(START_SELECTION, "past", chosen), name = `${chosen} 明治期 ${landCover} 写真 ${photo} ${isHeld}`;
    const shown = findPastToShow(selection, { meiji: landCover ?? "pending", photo: photo ?? "pending" }, { isHeld });
    const answer = { point: { lon: 139.8, lat: 35.6 }, landform: null, landCover: answerOf(landCover, { key: "paddy", displayKey: "paddy", isLine: false }), photoHistory: photosOf(photo), border: null, nearestWater: null };
    const era = shown === "photo" && photo ? findEraToShow(answer.photoHistory, null) : null;
    const { lead } = viewPlace({ answer, origin: "tap", mode: shown, eraKey: era?.key ?? null, availability: { photo }, nearbyLead: null });
    if (landCover && photo) assert.notEqual(lead.kind, "loading", name);
    if (chosen === "photo" && photo === "absent" && landCover === null) assert.equal(lead.kind, "loading", name);
    if (chosen === "photo" && photo === "absent" && ["ok", "unreachable"].includes(landCover)) assert.deepEqual([lead.kind, lead.answer.state, findMissingPast(selection, shown)], ["landCover", landCover, "photo"], name);
  }
});
