// どこから始めるかと、選んだ場所がどこから来たか。字と計測の入口は、作り物でなく本物を使う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPoint, KonjakuPlaceArg } = loadScript(["domain/point/point.js", "application/place/url.js"]), { KonjakuMeasure } = loadScript("infra/measure/measure.js"), { WHERE } = loadScript("text/answer.js").KonjakuAnswer;
const read = loadScript("application/place/place.js", { KonjakuPoint, KonjakuPlaceArg }).KonjakuPlace;
const copyTo = ({ place: { point, origin }, ...o }) => ({ ...o, place: { point: { ...point }, origin } });
const entrySource = [...KonjakuMeasure.ENTRIES], modeNames = ["map", "land", "meiji", "photo", "near"], navigationTypes = ["navigate", "reload", "back_forward", "prerender", undefined];
const GYOTOKU = { lat: 35.6536, lon: 139.9021 }, ofGyotoku = "35.65360,139.90210", TOYOSU = { lat: 35.6553, lon: 139.7967 }, ofUrl = "35.70000,139.60000";
// ll は、URL の場所の字。無ければ ""
const open = ({ ll = "", ...others } = {}) => copyTo(read.decideStart({ remembered: null, linked: KonjakuPlaceArg.readPlace({ ll }), navigationType: "navigate", modeNames, wasOnList: false, ...others }));
// 端末に在る覚えの字。前の版が書いた物も在るので、いまのコードから作らない
const memorized = ({ from = "map", ll = "", mode = "map", isAnswerOpen = false, isFromList = false } = {}) => JSON.stringify({ ...GYOTOKU, from, ll, mode, open: isAnswerOpen, saved: isFromList });
const say = ({ place }) => WHERE[place.origin], entryOf = ({ place }) => read.toEntryPoint(place.origin);

// origin: [画面の字, 計測の入口, 覚えの from, 覚えの saved, 時がたったあとの字]
const ORIGINS = {
  default: ["まずは東京・豊洲", "default", "default", false, "まずは東京・豊洲"],
  link: ["共有リンクの場所", "link", "link", false, "共有リンクの場所"],
  opened: ["リンクで開いた場所", null, "link", false, "リンクで開いた場所"],
  saved: ["保存した場所", "link", "link", true, "保存した場所"],
  map: ["地図から選んだ場所", "map", "map", false, "地図から選んだ場所"],
  search: ["検索した場所", "search", "search", false, "検索した場所"],
  here: ["いまいる場所", "here", "here", false, "現在地で選んだ場所"],
  hereEarlier: ["現在地で選んだ場所", "here", "here", false, "現在地で選んだ場所"],
};
test("どこから来たかの 8 つは、画面の字・計測の入口・覚えの字が決まっている", () => {
  assert.deepEqual(Object.keys(WHERE).sort(), Object.keys(ORIGINS).sort());
  for (const [origin, [text, entry, from, saved, later]] of Object.entries(ORIGINS)) {
    const place = read.createPlace({ point: GYOTOKU, origin }), kept = JSON.parse(read.serializeMemory({ place, mode: "map", isAnswerOpen: false }));
    assert.deepEqual([WHERE[origin], read.toEntryPoint(origin), kept.from, kept.saved, WHERE[read.toEarlierOrigin(origin)]], [text, entry, from, saved, later], origin);
    assert.ok(entry === null || KonjakuMeasure.ENTRIES.has(entry), `${origin}: 計測が受けない入口`);
  }
});

test("場所は、点と、知っている来た所がそろったときだけ作れて、書き替えられない", () => {
  for (const [point, origin] of [[null, "map"], [undefined, "map"], [GYOTOKU, "kept"], [GYOTOKU, "toString"], [GYOTOKU, undefined]]) assert.equal(read.createPlace({ point, origin }), null);
  assert.ok(Object.isFrozen(read.createPlace({ point: GYOTOKU, origin: "map" })));
  assert.deepEqual(Object.keys(read.createPlace({ point: GYOTOKU, origin: "map", name: "江東区" })), ["point", "origin"]);
});

test("覚えが無いとき: URL の場所。無いか、読めなければ豊洲", () => {
  const linked = (origin) => ({ place: { point: { lat: 35.7, lon: 139.6 }, origin }, mode: "map", eraKey: null, isAnswerOpen: true, isFromMemory: false });
  assert.deepEqual([open({ ll: ofUrl }), open({ ll: ofUrl, isShared: true }), open({ ll: ofUrl, wasOnList: true })], ["opened", "link", "saved"].map(linked));
  assert.deepEqual(open({ ll: ofUrl, linkedMode: "photo", linkedEraKey: "1961" }), { ...linked("opened"), mode: "photo", eraKey: "1961" });
  for (const navigationType of ["reload", "back_forward"]) assert.equal(open({ ll: ofUrl, wasOnList: true, navigationType }).place.origin, "opened", "読み直したときは、もう別の場所へ動いていたかもしれない");
  for (const ll of ["", "999,0", "駅"]) assert.deepEqual(open({ ll, wasOnList: true }), { place: { point: TOYOSU, origin: "default" }, mode: "map", eraKey: null, isAnswerOpen: false, isFromMemory: false });
});

test("出どころ、覚え、開き方のどの組でも、現在地で選んだ場所を、あとから「いまいる場所」と言わない", () => {
  for (const from of entrySource) for (const isFromList of [false, true]) {
    for (const navigationType of navigationTypes) for (const ll of ["", ofGyotoku, ofUrl]) {
      const begin = open({ remembered: memorized({ from, isFromList, ll }), ll, navigationType }), active = ll === "" || (ll === ofGyotoku && (navigationType === "reload" || navigationType === "back_forward"));
      const reasonText = `${from}・一覧から ${isFromList}・${navigationType}・URL「${ll}」`;
      assert.equal(begin.isFromMemory, active, reasonText);
      assert.equal(entryOf(begin), active ? from : null, `${reasonText}: 計測の入口`);
      assert.notEqual(say(begin), "いまいる場所", reasonText);
      if (active) assert.equal(say(begin), from === "here" ? "現在地で選んだ場所" : from === "link" && isFromList ? "保存した場所" : WHERE[from], reasonText);
      else assert.equal(say(begin), "リンクで開いた場所", reasonText);
    }
  }
});

test("覚えて思い出すと、場所・見かた・答えの段・名乗りが同じ。何度くり返しても変わらない", () => {
  const original = [
    ["地図で選んだ場所", { ...open(), place: { point: GYOTOKU, origin: "map" } }],
    ["保存の一覧から開いた場所", open({ ll: ofUrl, wasOnList: true })],
    ["共有リンクの場所", open({ ll: ofUrl, isShared: true })],
    ["リンクで開いた場所", open({ ll: ofUrl })],
    ["はじめの場所", open()],
  ];
  assert.deepEqual(original.map(([, begin]) => say(begin)), ["地図から選んだ場所", "保存した場所", "共有リンクの場所", "リンクで開いた場所", "まずは東京・豊洲"]);
  for (const [caseName, beginning] of original) for (const mode of modeNames) for (const isAnswerOpen of [false, true]) {
    const before = { ...beginning, mode, isAnswerOpen };
    let current = before;
    for (let attempt = 0; attempt < 3; attempt++) {
      current = open({ remembered: read.serializeMemory(current) });   // 読み物や一覧から、場所の付かない URL へ戻る
      assert.deepEqual(current, { ...before, isFromMemory: true }, caseName);
      assert.equal(say(current), say(before), caseName);
      assert.equal(KonjakuPlaceArg.placeLink(current.place.point), KonjakuPlaceArg.placeLink(before.place.point), caseName);
    }
  }
});

test("新しく開いたリンクは、覚えていた場所に勝つ。別の場所の覚えは、読み直しても使わない", () => {
  for (const navigationType of navigationTypes) assert.equal(open({ remembered: memorized({ ll: "35.10000,139.10000" }), ll: ofUrl, navigationType }).place.point.lat, 35.7);
  assert.equal(open({ remembered: memorized(), ll: ofGyotoku }).place.origin, "opened", "同じ場所でも、新しく開いたなら、覚えの名乗りは使わない");
  // 読めない URL でも、黙って前の場所を出さない
  assert.equal(open({ remembered: memorized(), ll: "駅" }).place.origin, "default");
});

test("読み直すと、見かたと年代は URL から、名乗りと答えの段は覚えから。場所の無い URL では、見かたも覚えから", () => {
  const remembered = JSON.stringify({ ...JSON.parse(memorized({ mode: "photo", isAnswerOpen: false })), view: { mode: "past", sub: "photo", era: "1961" } });
  const pick = ({ place, mode, eraKey, isAnswerOpen }) => [place.origin, mode, eraKey, isAnswerOpen];
  for (const navigationType of ["reload", "back_forward"]) {
    assert.deepEqual(pick(open({ remembered, ll: ofGyotoku, navigationType, linkedMode: "land" })), ["map", "land", null, false]);
    assert.deepEqual(pick(open({ remembered, ll: ofGyotoku, navigationType, linkedMode: "photo", linkedEraKey: "1974" })), ["map", "photo", "1974", false]);
  }
  assert.deepEqual(pick(open({ remembered })), ["map", "photo", "1961", false]);
});

test("壊れた覚えは、無いのと同じ。無くなった見かたは「地図」にする", () => {
  for (const remembered of [null, "", "{", "null", "[]", "3", '{"lat":35.7,"lon":999,"from":"map","ll":""}', '{"lat":null,"lon":null,"from":"map","ll":""}',
    ...["toString", "kept", "saved", "hereEarlier", null].map((from) => memorized({ from }))]) assert.equal(open({ remembered }).place.origin, "default", String(remembered));
  for (const mode of ["昔の見かた", null, 3]) assert.equal(open({ remembered: memorized({ mode }) }).mode, "map");
  const odd = open({ remembered: memorized({ from: "link", isAnswerOpen: "はい", isFromList: 1 }) });
  assert.deepEqual([odd.isAnswerOpen, odd.place.origin], [false, "link"]);
});
