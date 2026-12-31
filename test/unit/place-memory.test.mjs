// タブが覚えている場所（sessionStorage の konjaku-place-v1）の字が、版をまたいで読めること。
//
// 下の字は、2026-12-31 の版が書いた形そのまま。いまのコードから作り直さない（作り直すと、形が変わっても気づけない）。
//   読む: この字を、前と同じ場所・計測の入口・見かたに読む。
//   書く: 同じ物からは、1 字も違わない字を書く。だから、版を戻しても、前の版がそのまま読める。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuPlaceArg, KonjakuPlace } = loadScript("application/place/place.js"), { WHERE } = loadScript("text/answer.js").KonjakuAnswer;

const MODES = ["map", "land", "meiji", "photo", "near"], LINK = "35.65360,139.90210";
// 名: [覚えた字, 計測の入口, 見かた, 答えを出していたか, 開いた URL の場所, 画面の字]
const WRITTEN = {
  "はじめの場所で、見かただけ替えた": ['{"lat":35.6553,"lon":139.7967,"from":"default","ll":"","mode":"land","open":false,"saved":false}', "default", "land", false, "", "まずは東京・豊洲"],
  "地図で選んだ": ['{"lat":35.65360000000001,"lon":139.90210000000002,"from":"map","ll":"","mode":"map","open":true,"saved":false}', "map", "map", true, "", "地図から選んだ場所"],
  "検索した": ['{"lat":36.5613,"lon":136.6563,"from":"search","ll":"","mode":"meiji","open":true,"saved":false}', "search", "meiji", true, "", "検索した場所"],
  "現在地で選んだ": ['{"lat":35.6536,"lon":139.9021,"from":"here","ll":"","mode":"near","open":true,"saved":false}', "here", "near", true, "", "現在地で選んだ場所"],
  "共有リンクから開いた": [`{"lat":35.6536,"lon":139.9021,"from":"link","ll":"${LINK}","mode":"photo","open":true,"saved":false}`, "link", "photo", true, LINK, "共有リンクの場所"],
  "保存の一覧から開いた": [`{"lat":35.6536,"lon":139.9021,"from":"link","ll":"${LINK}","mode":"map","open":true,"saved":true}`, "link", "map", true, LINK, "保存した場所"],
};
const open = (remembered, ll = "", navigationType = "navigate") => KonjakuPlace.decideStart({ remembered, linked: KonjakuPlaceArg.readPlace({ ll }), ll, navigationType, modeNames: MODES, wasOnList: false });
const seen = (start) => ({ ...start.place.point, entry: KonjakuPlace.toEntryPoint(start.place.origin), mode: start.mode, open: start.isAnswerOpen, says: WHERE[start.place.origin] });
const write = (start, ll) => KonjakuPlace.serializeMemory({ ...start, ll });

for (const [name, [written, entry, mode, isOpen, ll, says]] of Object.entries(WRITTEN)) test(`タブの覚え「${name}」は、前の版の字を読めて、同じ字を書く`, () => {
  const { lat, lon } = JSON.parse(written), wanted = { lat, lon, entry, mode, open: isOpen, says };
  // 場所の付かない URL へ戻ったときと、同じ URL を読み直したとき
  for (const [url, navigationType] of [["", "navigate"], [ll, "reload"], [ll, "back_forward"]]) {
    const start = open(written, url, navigationType);
    assert.deepEqual(seen(start), wanted, `${url}・${navigationType}`);
    assert.equal(write(start, ll), written);
  }
});

test("保存の一覧から開いて、別の場所へ動いたあとの覚えは、saved の印が在っても無くても、同じに読む", () => {
  const written = (from, saved) => JSON.stringify({ lat: 35.7, lon: 139.6, from, ll: LINK, mode: "map", open: true, saved });
  for (const from of ["map", "search", "here"]) for (const [url, navigationType] of [["", "navigate"], [LINK, "reload"]])
    assert.deepEqual(seen(open(written(from, true), url, navigationType)), seen(open(written(from, false), url, navigationType)), from);
  // 書くときは、動いたあとは false
  assert.equal(write(open(written("map", true)), LINK), written("map", false));
});

test("覚えの from に読めるのは、計測の入口の 5 つだけ。画面の字のための名は、読まない", () => {
  for (const from of ["saved", "hereEarlier", "kept", "toString", "", null, 1])
    assert.equal(seen(open(JSON.stringify({ lat: 35.7, lon: 139.6, from, ll: "", mode: "map", open: true, saved: false }))).entry, "default", String(from));
});

test("置き場が使えなければ、覚えていないのと同じ。いっぱいで置けなければ、前の場所も残さない", () => {
  const KEY = "konjaku-place-v1", from = (sessionStorage) => loadScript("source/place/place-memory.js", { sessionStorage }).KonjakuPlaceMemory;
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
