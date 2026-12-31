// どこから始めるかと、どこから来た場所だと名乗るか（public/where.js）。字は answer.js、出どころの名は measure.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuPlaceArg } = loadScript(["domain/point.js", "place-arg.js"]), { KonjakuMeasure } = loadScript("measure.js"), { WHERE } = loadScript("answer.js").KonjakuAnswer;
const read = loadScript("where.js", { KonjakuPoint, KonjakuPlaceArg, KonjakuMeasure }).KonjakuWhere;
const copyTo = ({ point, ...o }) => ({ ...o, point: { ...point } });
const entrySource = [...KonjakuMeasure.ENTRIES], modeNames = ["map", "land", "meiji", "photo", "near"], 開き方たち = ["navigate", "reload", "back_forward", "prerender", undefined];
const 行徳 = { lat: 35.6536, lon: 139.9021 }, TOYOSU = { lat: 35.6553, lon: 139.7967 }, URLの = "35.70000,139.60000";
// ll は、開いた URL の場所の字。無ければ ""
const open = ({ ll = "", ...others } = {}) => copyTo(read.initial({ remembered: null, place: KonjakuPlaceArg.readPlace({ ll }), ll, navigationType: "navigate", modeNames, wasOnList: false, ...others }));
const 覚えた = (add = {}) => read.serializeMemory({ point: 行徳, from: "map", ll: "", mode: "map", isAnswerOpen: false, isFromList: false, ...add });
const say = (begin) => WHERE[read.sourceLabel(begin)];

test("覚えが無いとき: URL の場所。無いか、読めなければ豊洲", () => {
  assert.deepEqual(open({ ll: URLの }), { point: { lat: 35.7, lon: 139.6 }, from: "link", mode: "map", isAnswerOpen: true, isFromList: false, isFromMemory: false });
  for (const ll of ["", "999,0", "駅"]) assert.deepEqual(open({ ll, wasOnList: true }), { point: TOYOSU, from: "default", mode: "map", isAnswerOpen: false, isFromList: false, isFromMemory: false });
});

test("出どころ、覚え、開き方のどの組でも、現在地で選んだ場所を、あとから「いまいる場所」と言わない", () => {
  for (const from of entrySource) for (const isFromList of [false, true]) {
    // その場で選んだとき
    assert.equal(say({ from, isFromMemory: false, isFromList }), from === "link" && isFromList ? "保存した場所" : WHERE[from]);
    for (const navigationType of 開き方たち) for (const ll of ["", URLの]) {
      const begin = open({ remembered: 覚えた({ from, isFromList, ll }), ll, navigationType }), active = ll === "" || navigationType === "reload" || navigationType === "back_forward";
      const 訳 = `${from}・一覧から ${isFromList}・${navigationType}・URL「${ll}」`;
      assert.equal(begin.isFromMemory, active, 訳);
      assert.equal(begin.from, active ? from : "link", `${訳}: 計測の入口`);
      assert.notEqual(say(begin), "いまいる場所", 訳);
      if (active) assert.equal(say(begin), from === "here" ? "現在地で選んだ場所" : from === "link" && isFromList ? "保存した場所" : WHERE[from], 訳);
      else assert.equal(say(begin), "共有リンクの場所", 訳);
    }
  }
});

test("覚えて思い出すと、場所・見かた・答えの段・名乗りが同じ。何度くり返しても変わらない", () => {
  const original = [
    ["地図で選んだ場所", { ...open(), point: 行徳, from: "map" }],
    ["保存の一覧から開いた場所", open({ ll: URLの, wasOnList: true })],
    ["共有リンクの場所", open({ ll: URLの })],
    ["はじめの場所", open()],
  ];
  assert.deepEqual(original.map(([, begin]) => say(begin)), ["地図から選んだ場所", "保存した場所", "共有リンクの場所", "まずは東京・豊洲"]);
  for (const [caseName, はじめ] of original) for (const mode of modeNames) for (const isAnswerOpen of [false, true]) for (const ll of ["", URLの]) {
    const before = { ...はじめ, mode, isAnswerOpen };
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
  for (const navigationType of 開き方たち) assert.equal(open({ remembered: 覚えた({ ll: "35.10000,139.10000" }), ll: URLの, navigationType }).point.lat, 35.7);
  assert.equal(open({ remembered: 覚えた({ ll: URLの }), ll: URLの }).point.lat, 35.7);
  // 読めない URL でも、黙って前の場所を出さない
  assert.equal(open({ remembered: 覚えた(), ll: "駅" }).from, "default");
});

test("壊れた覚えは、無いのと同じ。無くなった見かたは「地図」にする", () => {
  for (const remembered of [null, "", "{", "null", "[]", "3", '{"lat":35.7,"lon":999,"from":"map","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}',
    ...["toString", "kept", "saved", null].map((from) => 覚えた({ from }))]) assert.equal(open({ remembered }).from, "default", String(remembered));
  for (const mode of ["昔の見かた", null, 3]) assert.equal(open({ remembered: 覚えた({ mode }) }).mode, "map");
  assert.deepEqual([open({ remembered: 覚えた({ isAnswerOpen: "はい", isFromList: 1 }) })].map((r) => [r.isAnswerOpen, r.isFromList]), [[false, false]]);
});
