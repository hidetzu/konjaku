// タブが覚えている場所（sessionStorage の konjaku-place-v1）の字が、版をまたいで読めること。
//
// 下の字は、手で書いて持つ。いまのコードから作り直さない（作り直すと、形が変わっても気づけない）。
//   書く: 前の版が読む欄（lat・lon・from・ll・mode・open・saved）は、名も並びも替えない。足した欄（opened・view）は、そのあと。
//   読む: 足した欄の無い、前の版の字も読む。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPlaceArg, KonjakuPlace } = loadScript("application/place/place.js"), { WHERE } = loadScript("text/answer.js").KonjakuAnswer;

const MODES = ["map", "land", "meiji", "photo", "near"], LINK = "35.65360,139.90210";
// 名: [覚えた字, 計測の入口, 見かた, 答えを出していたか, 画面の字]
const WRITTEN = {
  "はじめの場所で、見かただけ替えた": ['{"lat":35.6553,"lon":139.7967,"from":"default","ll":"35.65530,139.79670","mode":"land","open":false,"saved":false,"view":{"mode":"land"}}', "default", "land", false, "まずは東京・豊洲"],
  "地図で選んだ": ['{"lat":35.65360000000001,"lon":139.90210000000002,"from":"map","ll":"35.65360,139.90210","mode":"map","open":true,"saved":false}', "map", "map", true, "地図から選んだ場所"],
  "検索した": ['{"lat":36.5613,"lon":136.6563,"from":"search","ll":"36.56130,136.65630","mode":"meiji","open":true,"saved":false,"view":{"mode":"past","sub":"meiji"}}', "search", "meiji", true, "検索した場所"],
  "現在地で選んだ": ['{"lat":35.6536,"lon":139.9021,"from":"here","ll":"35.65360,139.90210","mode":"near","open":true,"saved":false,"view":{"mode":"near"}}', "here", "near", true, "現在地で選んだ場所"],
  "共有リンクから開いた": [`{"lat":35.6536,"lon":139.9021,"from":"link","ll":"${LINK}","mode":"photo","open":true,"saved":false,"view":{"mode":"past","sub":"photo","era":"1961"}}`, "link", "photo", true, "共有リンクの場所"],
  "印の無いリンクから開いた": [`{"lat":35.6536,"lon":139.9021,"from":"link","ll":"${LINK}","mode":"map","open":true,"saved":false,"opened":true}`, null, "map", true, "リンクで開いた場所"],
  "保存の一覧から開いた": [`{"lat":35.6536,"lon":139.9021,"from":"link","ll":"${LINK}","mode":"map","open":true,"saved":true}`, "link", "map", true, "保存した場所"],
};
const viewOf = (written) => JSON.parse(written).view, linkedOf = (written) => ({ linkedMode: JSON.parse(written).mode, linkedEraKey: viewOf(written)?.era ?? null });
const open = (remembered, ll = "", navigationType = "navigate", others = {}) => KonjakuPlace.decideStart({ remembered, linked: KonjakuPlaceArg.readPlace({ ll }), navigationType, modeNames: MODES, wasOnList: false, ...others });
const seen = (start) => ({ ...start.place.point, entry: KonjakuPlace.toEntryPoint(start.place.origin), mode: start.mode, open: start.isAnswerOpen, says: WHERE[start.place.origin] });
const write = (start, view) => KonjakuPlace.serializeMemory({ ...start, view });

for (const [name, [written, entry, mode, isOpen, says]] of Object.entries(WRITTEN)) test(`タブの覚え「${name}」は、読んで書くと、同じ字になる。前の版の字も、同じに読む`, () => {
  const { lat, lon, ll } = JSON.parse(written), wanted = { lat, lon, entry, mode, open: isOpen, says }, view = viewOf(written);
  // 場所の付かない URL へ戻ったときと、場所の付いた URL を読み直したとき
  for (const [url, navigationType] of [["", "navigate"], [ll, "reload"], [ll, "back_forward"]]) {
    const start = open(written, url, navigationType, linkedOf(written));
    assert.deepEqual(seen(start), wanted, `${url}・${navigationType}`);
    assert.equal(start.eraKey, view?.era ?? null);
    assert.equal(write(start, view), written);
  }
  const { opened, ...before } = JSON.parse(written); delete before.view;   // 前の版は、この 2 つを書かない
  if (!opened) assert.deepEqual(seen(open(JSON.stringify({ ...before, ll: "" }))), wanted);
});

test("保存の一覧から開いて、別の場所へ動いたあとの覚えは、saved の印が在っても無くても、同じに読む", () => {
  const written = (from, saved) => JSON.stringify({ lat: 35.7, lon: 139.6, from, ll: "35.70000,139.60000", mode: "map", open: true, saved });
  for (const from of ["map", "search", "here"]) for (const [url, navigationType] of [["", "navigate"], ["35.70000,139.60000", "reload"]])
    assert.deepEqual(seen(open(written(from, true), url, navigationType)), seen(open(written(from, false), url, navigationType)), from);
  // 書くときは、動いたあとは false
  assert.equal(write(open(written("map", true))), written("map", false));
});

test("覚えの from に読めるのは、計測の入口の 5 つだけ。画面の字のための名は、読まない", () => {
  for (const from of ["saved", "hereEarlier", "kept", "toString", "", null, 1])
    assert.equal(seen(open(JSON.stringify({ lat: 35.7, lon: 139.6, from, ll: "", mode: "map", open: true, saved: false }))).entry, "default", String(from));
});

test("置き場が使えなければ、覚えていないのと同じ。いっぱいで置けなければ、前の場所も残さない", () => {
  const KEY = "konjaku-place-v1", from = (sessionStorage) => loadScript("infra/place/place-memory.js", { sessionStorage }).KonjakuPlaceMemory;
  const store = (kept, setItem = (k, v) => kept.set(k, v)) => ({ getItem: (k) => kept.get(k) ?? null, removeItem: (k) => kept.delete(k), setItem });
  const refuse = () => { throw new Error("使えない"); }, broken = from({ getItem: refuse, removeItem: refuse, setItem: refuse });
  assert.equal(broken.readPlaceMemory(), null);
  broken.writePlaceMemory("字");

  const kept = new Map(), usual = from(store(kept));
  usual.writePlaceMemory("前の字"); usual.writePlaceMemory("字");
  assert.deepEqual([[...kept], usual.readPlaceMemory()], [[[KEY, "字"]], "字"]);
  from(store(kept, refuse)).writePlaceMemory("次の字");
  assert.equal(usual.readPlaceMemory(), null);
});
