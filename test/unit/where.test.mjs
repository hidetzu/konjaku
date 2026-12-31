// どこから始めるかと、どこから来た場所だと名乗るか（public/domain/place/place.js）。字は answer.js、出どころの名は measure.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuPlaceArg } = loadScript(["domain/point.js", "domain/place/url.js"]), { KonjakuMeasure } = loadScript("source/measure/measure.js"), { WHERE } = loadScript("text/answer.js").KonjakuAnswer;
const read = loadScript("domain/place/place.js", { KonjakuPoint, KonjakuPlaceArg, KonjakuMeasure }).KonjakuWhere;
const copyTo = ({ point, ...o }) => ({ ...o, point: { ...point } });
const entrySource = [...KonjakuMeasure.ENTRIES], modeNames = ["map", "land", "meiji", "photo", "near"], navigationTypes = ["navigate", "reload", "back_forward", "prerender", undefined];
const GYOTOKU = { lat: 35.6536, lon: 139.9021 }, TOYOSU = { lat: 35.6553, lon: 139.7967 }, ofUrl = "35.70000,139.60000";
// ll は、開いた URL の場所の字。無ければ ""
const open = ({ ll = "", ...others } = {}) => copyTo(read.initial({ remembered: null, place: KonjakuPlaceArg.readPlace({ ll }), ll, navigationType: "navigate", modeNames, wasOnList: false, ...others }));
const memorized = (add = {}) => read.serializeMemory({ point: GYOTOKU, from: "map", ll: "", mode: "map", isAnswerOpen: false, isFromList: false, ...add });
const say = (begin) => WHERE[read.sourceLabel(begin)];

test("覚えが無いとき: URL の場所。無いか、読めなければ豊洲", () => {
  assert.deepEqual(open({ ll: ofUrl }), { point: { lat: 35.7, lon: 139.6 }, from: "link", mode: "map", isAnswerOpen: true, isFromList: false, isFromMemory: false });
  for (const ll of ["", "999,0", "駅"]) assert.deepEqual(open({ ll, wasOnList: true }), { point: TOYOSU, from: "default", mode: "map", isAnswerOpen: false, isFromList: false, isFromMemory: false });
});

test("出どころ、覚え、開き方のどの組でも、現在地で選んだ場所を、あとから「いまいる場所」と言わない", () => {
  for (const from of entrySource) for (const isFromList of [false, true]) {
    // その場で選んだとき
    assert.equal(say({ from, isFromMemory: false, isFromList }), from === "link" && isFromList ? "保存した場所" : WHERE[from]);
    for (const navigationType of navigationTypes) for (const ll of ["", ofUrl]) {
      const begin = open({ remembered: memorized({ from, isFromList, ll }), ll, navigationType }), active = ll === "" || navigationType === "reload" || navigationType === "back_forward";
      const reasonText = `${from}・一覧から ${isFromList}・${navigationType}・URL「${ll}」`;
      assert.equal(begin.isFromMemory, active, reasonText);
      assert.equal(begin.from, active ? from : "link", `${reasonText}: 計測の入口`);
      assert.notEqual(say(begin), "いまいる場所", reasonText);
      if (active) assert.equal(say(begin), from === "here" ? "現在地で選んだ場所" : from === "link" && isFromList ? "保存した場所" : WHERE[from], reasonText);
      else assert.equal(say(begin), "共有リンクの場所", reasonText);
    }
  }
});

test("覚えて思い出すと、場所・見かた・答えの段・名乗りが同じ。何度くり返しても変わらない", () => {
  const original = [
    ["地図で選んだ場所", { ...open(), point: GYOTOKU, from: "map" }],
    ["保存の一覧から開いた場所", open({ ll: ofUrl, wasOnList: true })],
    ["共有リンクの場所", open({ ll: ofUrl })],
    ["はじめの場所", open()],
  ];
  assert.deepEqual(original.map(([, begin]) => say(begin)), ["地図から選んだ場所", "保存した場所", "共有リンクの場所", "まずは東京・豊洲"]);
  for (const [caseName, beginning] of original) for (const mode of modeNames) for (const isAnswerOpen of [false, true]) for (const ll of ["", ofUrl]) {
    const before = { ...beginning, mode, isAnswerOpen };
    let current = before;
    for (let attempt = 0; attempt < 3; attempt++) {
      current = open({ remembered: read.serializeMemory({ ...current, ll }) });   // 読み物や一覧から、場所の付かない URL へ戻る
      assert.deepEqual(current, { ...before, isFromMemory: true }, caseName);
      assert.equal(say(current), say(before), caseName);
      assert.equal(KonjakuPlaceArg.placeLink(current.point), KonjakuPlaceArg.placeLink(before.point), caseName);
    }
  }
});

test("新しく開いたリンクは、覚えていた場所に勝つ。別のリンクの覚えは、読み直しても使わない", () => {
  for (const navigationType of navigationTypes) assert.equal(open({ remembered: memorized({ ll: "35.10000,139.10000" }), ll: ofUrl, navigationType }).point.lat, 35.7);
  assert.equal(open({ remembered: memorized({ ll: ofUrl }), ll: ofUrl }).point.lat, 35.7);
  // 読めない URL でも、黙って前の場所を出さない
  assert.equal(open({ remembered: memorized(), ll: "駅" }).from, "default");
});

test("壊れた覚えは、無いのと同じ。無くなった見かたは「地図」にする", () => {
  for (const remembered of [null, "", "{", "null", "[]", "3", '{"lat":35.7,"lon":999,"from":"map","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}',
    ...["toString", "kept", "saved", null].map((from) => memorized({ from }))]) assert.equal(open({ remembered }).from, "default", String(remembered));
  for (const mode of ["昔の見かた", null, 3]) assert.equal(open({ remembered: memorized({ mode }) }).mode, "map");
  assert.deepEqual([open({ remembered: memorized({ isAnswerOpen: "はい", isFromList: 1 }) })].map((r) => [r.isAnswerOpen, r.isFromList]), [[false, false]]);
});
