// どこから始めるかと、どこから来た場所だと名乗るか（public/where.js）。字は answer.js、出どころの名は measure.js の本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuPlaceArg } = loadScript(["domain/point.js", "place-arg.js"]), { KonjakuMeasure } = loadScript("measure.js"), { WHERE } = loadScript("answer.js").KonjakuAnswer;
const 読む = loadScript("where.js", { KonjakuPoint, KonjakuPlaceArg, KonjakuMeasure }).KonjakuWhere;
const 写す = ({ point, ...o }) => ({ ...o, point: { ...point } });
const 出どころ = [...KonjakuMeasure.ENTRIES], 見かたたち = ["map", "land", "meiji", "photo", "near"], 開き方たち = ["navigate", "reload", "back_forward", "prerender", undefined];
const 行徳 = { lat: 35.6536, lon: 139.9021 }, 豊洲 = { lat: 35.6553, lon: 139.7967 }, URLの = "35.70000,139.60000";
// ll は、開いた URL の場所の字。無ければ ""
const 開く = ({ ll = "", ...ほか } = {}) => 写す(読む.始まり({ 覚え: null, 場所: KonjakuPlaceArg.readPlace({ ll }), ll, 開き方: "navigate", 見かたたち, 直前は一覧: false, ...ほか }));
const 覚えた = (足す = {}) => 読む.覚える字({ point: 行徳, from: "map", ll: "", 見方: "map", 答え: false, 一覧から: false, ...足す });
const 言う = (始) => WHERE[読む.名乗り(始)];

test("覚えが無いとき: URL の場所。無いか、読めなければ豊洲", () => {
  assert.deepEqual(開く({ ll: URLの }), { point: { lat: 35.7, lon: 139.6 }, from: "link", 見方: "map", 答え: true, 一覧から: false, 覚えから: false });
  for (const ll of ["", "999,0", "駅"]) assert.deepEqual(開く({ ll, 直前は一覧: true }), { point: 豊洲, from: "default", 見方: "map", 答え: false, 一覧から: false, 覚えから: false });
});

test("出どころ、覚え、開き方のどの組でも、現在地で選んだ場所を、あとから「いまいる場所」と言わない", () => {
  for (const from of 出どころ) for (const 一覧から of [false, true]) {
    // その場で選んだとき
    assert.equal(言う({ from, 覚えから: false, 一覧から }), from === "link" && 一覧から ? "保存した場所" : WHERE[from]);
    for (const 開き方 of 開き方たち) for (const ll of ["", URLの]) {
      const 始 = 開く({ 覚え: 覚えた({ from, 一覧から, ll }), ll, 開き方 }), 使う = ll === "" || 開き方 === "reload" || 開き方 === "back_forward";
      const 訳 = `${from}・一覧から ${一覧から}・${開き方}・URL「${ll}」`;
      assert.equal(始.覚えから, 使う, 訳);
      assert.equal(始.from, 使う ? from : "link", `${訳}: 計測の入口`);
      assert.notEqual(言う(始), "いまいる場所", 訳);
      if (使う) assert.equal(言う(始), from === "here" ? "現在地で選んだ場所" : from === "link" && 一覧から ? "保存した場所" : WHERE[from], 訳);
      else assert.equal(言う(始), "共有リンクの場所", 訳);
    }
  }
});

test("覚えて思い出すと、場所・見かた・答えの段・名乗りが同じ。何度くり返しても変わらない", () => {
  const 元 = [
    ["地図で選んだ場所", { ...開く(), point: 行徳, from: "map" }],
    ["保存の一覧から開いた場所", 開く({ ll: URLの, 直前は一覧: true })],
    ["共有リンクの場所", 開く({ ll: URLの })],
    ["はじめの場所", 開く()],
  ];
  assert.deepEqual(元.map(([, 始]) => 言う(始)), ["地図から選んだ場所", "保存した場所", "共有リンクの場所", "まずは東京・豊洲"]);
  for (const [何, はじめ] of 元) for (const 見方 of 見かたたち) for (const 答え of [false, true]) for (const ll of ["", URLの]) {
    const 前 = { ...はじめ, 見方, 答え };
    let いま = 前;
    for (let 回 = 0; 回 < 3; 回++) {
      いま = 開く({ 覚え: 読む.覚える字({ ...いま, ll }) });   // 読み物や一覧から、場所の付かない URL へ戻る
      assert.deepEqual(いま, { ...前, 覚えから: true }, 何);
      assert.equal(言う(いま), 言う(前), 何);
      assert.equal(KonjakuPlaceArg.場所のリンク(いま.point), KonjakuPlaceArg.場所のリンク(前.point), 何);
    }
  }
});

test("新しく開いたリンクは、覚えていた場所に勝つ。別のリンクの覚えは、読み直しても使わない", () => {
  for (const 開き方 of 開き方たち) assert.equal(開く({ 覚え: 覚えた({ ll: "35.10000,139.10000" }), ll: URLの, 開き方 }).point.lat, 35.7);
  assert.equal(開く({ 覚え: 覚えた({ ll: URLの }), ll: URLの }).point.lat, 35.7);
  // 読めない URL でも、黙って前の場所を出さない
  assert.equal(開く({ 覚え: 覚えた(), ll: "駅" }).from, "default");
});

test("壊れた覚えは、無いのと同じ。無くなった見かたは「地図」にする", () => {
  for (const 覚え of [null, "", "{", "null", "[]", "3", '{"lat":35.7,"lon":999,"from":"map","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}',
    ...["toString", "kept", "saved", null].map((from) => 覚えた({ from }))]) assert.equal(開く({ 覚え }).from, "default", String(覚え));
  for (const 見方 of ["昔の見かた", null, 3]) assert.equal(開く({ 覚え: 覚えた({ 見方 }) }).見方, "map");
  assert.deepEqual([開く({ 覚え: 覚えた({ 答え: "はい", 一覧から: 1 }) })].map((r) => [r.答え, r.一覧から]), [[false, false]]);
});
