// 「答えが出た」の知らせ。場所の知らせと答えの組み立ては本物で、読む口だけが偽物。

import { test } from "node:test";
import assert from "node:assert/strict";
import * as KonjakuPosition from "../../../public/application/position.js";
import * as KonjakuAnswerPoint from "../../../public/application/land/answer-point.js";

const wait = () => new Promise((done) => setTimeout(done, 2));
const LAND = { state: "ok", value: { natural: { key: "marsh", displayKey: "marsh" }, artificial: null, isCoarse: false } }, COVER = { state: "ok", value: { key: "field", displayKey: "field", isLine: false } };
const setUp = ({ withPhotos = false } = {}) => {
  const map = { center: "A", pass() {} }, calls = [], seen = [], sent = {};
  const read = (name) => (point) => { calls.push(`${name} ${point}`); return new Promise((done, fail) => { sent[`${name} ${point}`] = { done, fail }; }); };
  const position = KonjakuPosition.createPosition({ readPoint: () => map.center, startWait: (run) => { map.pass = run; return () => { map.pass = () => {}; }; } });
  const notice = KonjakuAnswerPoint.createAnswerNotice({ onPlace: position.onPlace, answerPoint: KonjakuAnswerPoint.createAnswerPoint({ answerLandform: read("地形"), findLandCover: read("明治期"), answerPhotoHistory: withPhotos ? read("写真") : undefined, photosAfter: "landform" }), answerBorder: read("境目") });
  notice.onAnswer((answer) => { seen.push(answer); });
  return { map, calls, seen, sent, position, notice };
};
const brief = ({ point, landform, landCover, headline, findBorder }) => [point, landform?.state ?? null, landCover?.state ?? null, !!headline, !!findBorder].join();
const borderCalls = ({ calls }) => calls.filter((call) => call.startsWith("境目")).length;

test("地形と明治期は同時に頼む。見出しは、どちらが先でも、そろってから。境目を頼む口は、地形が届いてから", async () => {
  for (const [order, expected] of [[["地形", "明治期"], ["A,ok,,false,true", "A,ok,ok,true,true"]], [["明治期", "地形"], ["A,,ok,false,false", "A,ok,ok,true,true"]]]) {
    const { calls, seen, sent, position } = setUp();
    position.settleNow(); assert.deepEqual(calls, ["地形 A", "明治期 A"]);
    for (const name of order) { sent[`${name} A`].done(name === "地形" ? LAND : COVER); await wait(); }
    assert.deepEqual(seen.map(brief), expected);
  }
});

test("途中では何も知らせず、前の答えも届く。次が決まると、前の答えは届かないが、約束には届く", async () => {
  const { map, seen, sent, position, notice } = setUp();
  assert.equal(notice.readLatest(), null);
  position.settleNow(); const first = notice.readLatest(); map.center = "B"; position.settleLater();
  sent["地形 A"].done(LAND); await wait(); assert.deepEqual(seen.map(brief), ["A,ok,,false,true"]);
  map.pass(); sent["明治期 A"].done(COVER); await wait(); assert.equal(seen.length, 1);
  assert.deepEqual([first.point, (await first.landCover).state, notice.readLatest().point], ["A", "ok", "B"], "先に保存した場所へ、書き足せない");
  sent["地形 B"].done(LAND); await wait(); assert.equal(brief(seen.at(-1)), "B,ok,,false,true");
});

test("いちばん新しい調べ物は、選び直したその時から新しい場所の物。前の場所の答えが、先に届いても、あとで届いても混ざらない", async () => {
  const { map, sent, position, notice } = setUp({ withPhotos: true });
  const landOf = (key) => ({ ...LAND, value: { ...LAND.value, natural: { key, displayKey: key } } }), coverOf = (key) => ({ ...COVER, value: { ...COVER.value, key, displayKey: key } });
  position.settleNow(); sent["地形 A"].done(landOf("A の地形")); await wait();
  map.center = "B"; position.settleLater(); map.pass();
  const latest = notice.readLatest(), told = []; assert.equal(latest.point, "B", "選び直したのに、前の場所の物を返した");
  for (const name of ["landform", "landCover", "photoHistory"]) latest[name].then((answer) => { told.push([name, answer.value?.natural?.key ?? answer.value?.key ?? answer.eras].join()); });
  sent["明治期 A"].done(coverOf("A の明治期")); sent["写真 A"].done({ eras: "A の写真" }); await wait();
  assert.deepEqual([told, notice.readLatest() === latest], [[], true], "前の場所の答えが混ざった");
  sent["地形 B"].done(landOf("B の地形")); await wait(); sent["明治期 B"].done(coverOf("B の明治期")); sent["写真 B"].done({ eras: "B の写真" }); await wait();
  assert.deepEqual(told.sort(), ["landCover,B の明治期", "landform,B の地形", "photoHistory,B の写真"]);
});

test("地形が届いたら、写真 → 境目の順に頼む", async () => {
  const { calls, sent, position, notice } = setUp({ withPhotos: true });
  notice.onAnswer(({ findBorder }) => { findBorder?.(); });
  position.settleNow(); sent["地形 A"].done(LAND); await wait();
  assert.deepEqual(calls, ["地形 A", "明治期 A", "写真 A", "境目 A"]);
});

test("待つあいだに何度選び直しても、最後の場所の見出しは出る", async () => {
  const { map, seen, sent, position } = setUp();
  position.settleNow();
  for (const next of ["B", "C", "D"]) { map.center = next; position.settleLater(); map.pass(); await wait(); }
  for (const point of ["A", "B", "C", "D"]) { sent[`地形 ${point}`].done(LAND); sent[`明治期 ${point}`].done(COVER); }
  await wait();
  assert.deepEqual([seen.map(({ point }) => point), !!seen.at(-1).headline], [["D", "D"], true]);
});

test("読めなくても知らせる。明治期だけ読めなくても、地形は届く", async () => {
  const { seen, sent, position } = setUp();
  position.settleNow(); sent["地形 A"].done(LAND); await wait(); sent["明治期 A"].fail(new Error("x")); await wait();
  assert.deepEqual(seen.map(brief), ["A,ok,,false,true", "A,ok,unreachable,true,true"]);
});

test("境目は、だれが何度聞いても 1 回。もう一度のときだけ頼み直す", async () => {
  const s = setUp();
  s.position.settleNow(); s.sent["地形 A"].done(LAND); await wait(); assert.equal(borderCalls(s), 0, "聞かれる前に頼んでいる");
  const first = s.seen.at(-1).findBorder(); s.sent["明治期 A"].done(COVER); await wait();
  assert.equal(s.seen.at(-1).findBorder(), first); assert.equal(borderCalls(s), 1);
  const second = s.seen.at(-1).findBorder({ isRetry: true }); assert.equal(borderCalls(s), 2); assert.equal(s.seen.at(-1).findBorder(), second);
});

test("足元の区分が無い・読めないときは、境目を頼まずに答える。読めないときに「もう一度」と言われたら頼む", async () => {
  for (const [state, border] of [["empty", ["absent", "noLandformHere"]], ["absent", ["absent", "noLandformHere"]], ["unreachable", ["unreachable", "tileUnread"]]]) {
    const s = setUp(); s.position.settleNow(); s.sent["地形 A"].done({ state, value: null, reason: "noClass" }); await wait();
    const { state: actual, reason } = await s.seen.at(-1).findBorder(); assert.deepEqual([actual, reason, borderCalls(s)], [...border, 0]);
    s.seen.at(-1).findBorder({ isRetry: true }); assert.equal(borderCalls(s), 1);
  }
});

test("同じ場所を選び直すと、調べ直す。あとから聞き始めても、いまの答えがすぐ届く", async () => {
  const { map, calls, sent, position, notice } = setUp();
  position.settleNow(); sent["地形 A"].done(LAND); await wait();
  const late = []; notice.onAnswer((answer) => { late.push(brief(answer)); }); assert.deepEqual(late, ["A,ok,,false,true"]);
  position.settleLater(); map.pass(); assert.equal(calls.filter((call) => call === "地形 A").length, 2);
});
