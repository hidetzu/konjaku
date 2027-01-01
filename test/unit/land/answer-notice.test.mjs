// 「答えが出た」の知らせ。場所の知らせと答えの組み立ては本物で、読む口だけが偽物。

import { test } from "node:test";
import assert from "node:assert/strict";
import * as KonjakuPosition from "../../../public/application/position.js";
import * as KonjakuAnswerPoint from "../../../public/application/land/answer-point.js";

const wait = () => new Promise((done) => setTimeout(done, 2));
const LAND = { state: "ok", value: { natural: { key: "marsh", displayKey: "marsh" }, artificial: null, isCoarse: false } }, COVER = { state: "ok", value: { key: "paddy", displayKey: "paddy", isLine: false } };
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
  sent["明治期 A"].done(coverOf("wetland")); sent["写真 A"].done({ eras: "A の写真" }); await wait();
  assert.deepEqual([told, notice.readLatest() === latest], [[], true], "前の場所の答えが混ざった");
  sent["地形 B"].done(landOf("B の地形")); await wait(); sent["明治期 B"].done(coverOf("openWater")); sent["写真 B"].done({ eras: "B の写真" }); await wait();
  assert.deepEqual(told.sort(), ["landCover,openWater", "landform,B の地形", "photoHistory,B の写真"]);
});

test("地形が届いたら、写真 → 境目の順に頼む。境目を聞く受け手が居ても居なくても、同じ", async () => {
  for (const isAsked of [true, false]) {
    const { calls, sent, position, notice } = setUp({ withPhotos: true });
    if (isAsked) notice.onAnswer(({ findBorder }) => { findBorder?.(); });
    position.settleNow(); await wait(); assert.deepEqual(calls, ["地形 A", "明治期 A"], "地形を待たずに頼んでいる");
    sent["地形 A"].done(LAND); await wait();
    assert.deepEqual(calls, ["地形 A", "明治期 A", "写真 A", "境目 A"]);
  }
});

const BORDER = { state: "ok", value: { point: "境目" } }, LATER_BORDER = { state: "ok", value: { point: "頼み直した境目" } }, WATER = { state: "ok", value: { direction: "E", distance: 120 } };

test("境目は、届いたら同じ知らせに入る。ほかの物が先でも後でも、新しい 1 つに全部そろう", async () => {
  for (const order of [["境目", "明治期", "写真"], ["明治期", "写真", "境目"], ["写真", "境目", "明治期"]]) {
    const { seen, sent, position } = setUp({ withPhotos: true }), answers = { "境目": BORDER, "明治期": COVER, "写真": { eras: [] } }, keys = { "境目": "border", "明治期": "landCover", "写真": "photoHistory" };
    position.settleNow(); sent["地形 A"].done(LAND); await wait(); assert.deepEqual([seen.length, seen[0].border], [1, null]);
    for (const [i, name] of order.entries()) {
      sent[`${name} A`].done(answers[name]); await wait();
      assert.equal(seen.length, i + 2, `${name} が届いて、知らせが 1 回でない`);
      assert.deepEqual(order.map((x) => !!seen.at(-1)[keys[x]]), order.map((_, k) => k <= i), `${name} が届いたとき、そろい方が違う`);
    }
    assert.deepEqual([seen.at(-1).border, seen[0].border, new Set(seen).size, !!seen.at(-1).headline], [BORDER, null, 4, true], "前の知らせを書き替えたか、境目が違う");
  }
});

test("前の場所の境目は、次が決まったあとには知らせに出ない。次の場所は、境目が空の答えから始まる", async () => {
  const { map, seen, sent, position } = setUp();
  position.settleNow(); sent["地形 A"].done(LAND); await wait();
  map.center = "B"; position.settleLater(); map.pass(); sent["境目 A"].done(BORDER); await wait(); assert.equal(seen.length, 1, "遅れた境目が出た");
  sent["地形 B"].done(LAND); await wait(); assert.deepEqual([seen.at(-1).point, seen.at(-1).border], ["B", null]);
});

test("境目を頼み直したら、前の頼みの答えは、あとから届いても先に届いても、頼み直した答えを消さない", async () => {
  for (const isOldFirst of [true, false]) {
    const s = setUp(); s.position.settleNow(); s.sent["地形 A"].done(LAND); await wait();
    const old = s.sent["境目 A"], retried = s.seen.at(-1).findBorder({ isRetry: true }), renewed = s.sent["境目 A"], told = s.seen.length;
    if (isOldFirst) { old.done(BORDER); await wait(); assert.equal(s.seen.length, told, "前の頼みの答えを知らせた"); }
    renewed.done(LATER_BORDER); await wait(); old.done(BORDER); await wait();
    assert.deepEqual([s.seen.length, s.seen.at(-1).border, await retried], [told + 1, LATER_BORDER, LATER_BORDER]);
  }
});

test("答えのあとに境目を頼み直しているあいだは、前の境目を残す。読めたら替わる", async () => {
  const s = setUp(), unread = { state: "unreachable", value: null }; s.position.settleNow(); s.sent["地形 A"].done(LAND); await wait(); s.sent["境目 A"].done(unread); await wait();
  s.seen.at(-1).findBorder({ isRetry: true }); s.sent["明治期 A"].done(COVER); await wait(); assert.equal(s.seen.at(-1).border, unread);
  s.sent["境目 A"].done(LATER_BORDER); await wait(); assert.deepEqual([s.seen.at(-1).border, borderCalls(s)], [LATER_BORDER, 2]);
});

test("画面が見つけた水面は、その場所の答えに入る。場所が替わっていたら入れない。次の場所へも残らない", async () => {
  const { map, seen, sent, position, notice } = setUp();
  notice.put(new AbortController().signal, { nearestWater: WATER }); assert.equal(seen.length, 0, "場所が決まる前に知らせた");
  position.settleNow(); sent["地形 A"].done(LAND); await wait(); const { signal } = seen.at(-1);
  notice.put(signal, { nearestWater: WATER, landform: null }); assert.deepEqual([seen.length, seen.at(-1).nearestWater, seen.at(-1).landform, seen[0].nearestWater], [2, WATER, LAND, null]);
  sent["境目 A"].done(BORDER); await wait(); assert.deepEqual([seen.at(-1).nearestWater, seen.at(-1).border], [WATER, BORDER]);
  map.center = "B"; position.settleLater(); map.pass(); notice.put(signal, { nearestWater: WATER }); assert.equal(seen.length, 3, "前の場所の水面を知らせた");
  sent["地形 B"].done(LAND); await wait(); assert.deepEqual([seen.length, seen.at(-1).point, seen.at(-1).nearestWater], [4, "B", null]);
  notice.put(signal, { nearestWater: WATER }); assert.equal(seen.length, 4, "前の場所の水面が、次の場所の答えに入った");
});

test("地形の知らせを受けた所で次の場所が決まったら、前の場所の境目は頼まない", async () => {
  const { map, calls, sent, position, notice } = setUp(); let isMoved = false;
  notice.onAnswer(() => { if (!isMoved) { isMoved = true; map.center = "B"; position.settleNow(); } });
  position.settleNow(); sent["地形 A"].done(LAND); await wait();
  assert.deepEqual(calls, ["地形 A", "明治期 A", "地形 B", "明治期 B"]);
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
  s.position.settleNow(); s.sent["地形 A"].done(LAND); await wait(); assert.equal(borderCalls(s), 1, "地形が届いたのに、頼んでいない");
  const first = s.seen.at(-1).findBorder(); s.sent["明治期 A"].done(COVER); await wait();
  assert.equal(s.seen.at(-1).findBorder(), first); assert.equal(borderCalls(s), 1);
  const second = s.seen.at(-1).findBorder({ isRetry: true }); assert.equal(borderCalls(s), 2); assert.equal(s.seen.at(-1).findBorder(), second);
});

test("足元の区分が無い・読めないときは、境目を頼まずに答える。読めないときに「もう一度」と言われたら頼む", async () => {
  for (const [state, border] of [["empty", ["empty", "noLandformHere", null]], ["absent", ["empty", "noLandformHere", null]], ["unreachable", ["unreachable", null, "refused"]]]) {
    const s = setUp(); s.position.settleNow(); s.sent["地形 A"].done({ state, value: null, reason: "noClass", errorCode: state === "unreachable" ? "refused" : null }); await wait();
    const { state: actual, reason, errorCode } = await s.seen.at(-1).findBorder(); assert.deepEqual([actual, reason, errorCode, borderCalls(s)], [...border, 0]);
    const told = s.seen.at(-1).border; assert.deepEqual([s.seen.length, told.state, told.reason, told.errorCode], [2, ...border]);
    s.seen.at(-1).findBorder({ isRetry: true }); assert.equal(borderCalls(s), 1);
  }
  // 控えが壊れていて、わけの名が無いときも、例外で止めない
  const s = setUp(); s.position.settleNow(); s.sent["地形 A"].done({ state: "unreachable", value: null }); await wait();
  assert.equal((await s.seen.at(-1).findBorder()).errorCode, "badResponse");
});

test("同じ場所を選び直すと、調べ直す。あとから聞き始めても、いまの答えがすぐ届く", async () => {
  const { map, calls, sent, position, notice } = setUp();
  position.settleNow(); sent["地形 A"].done(LAND); await wait();
  const late = []; notice.onAnswer((answer) => { late.push(brief(answer)); }); assert.deepEqual(late, ["A,ok,,false,true"]);
  position.settleLater(); map.pass(); assert.equal(calls.filter((call) => call === "地形 A").length, 2);
});
