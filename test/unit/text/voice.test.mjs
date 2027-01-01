// 読み上げる字。見出しと断りが、返事の順によらず、最後に 1 回で読まれること。
//   知らせ・見出し・断りは本物。返事の届く順だけを決める。

import { test } from "node:test";
import assert from "node:assert/strict";
import * as KonjakuAnswerPoint from "../../../public/application/land/answer-point.js";
import { viewPlace } from "../../../public/application/land/view-place.js";
import { askAddress, askHere, choosePlace, createFinding, failLand, receiveAddress, receiveHere, selectNote, startPlaceAnswer } from "../../../public/application/place/find-place.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { LAND_COVERS } from "../../../public/domain/land/land-cover.js";
import { findLandform } from "../../../public/domain/land/landform.js";
import { selectVoice, toPlaceText } from "../../../public/text/headline.js";

const RETRY = "少し待って、もう一度お試しください", NEARBY = "東へ 60m 先に、土地の境目";
const COVER = createAnswer({ value: LAND_COVERS.find(({ landCover }) => landCover.key === "openWater").landCover }), LAND = createAnswer({ value: { natural: findLandform("湖"), artificial: null, isCoarse: false } });
const UNREAD = createAnswer({ errorCode: "serverError" }), NO_CLASS = createAnswer({ reason: "noClass" });
const wait = () => new Promise((done) => setTimeout(done, 1));

// 返事を順に届けて、読み上げた字を並べる。steps の 1 つの中は、同時に届く
const listen = async ({ landform, landCover }, mode, steps) => {
  const answers = { landform, landCover }, sent = {}, read = (name) => () => new Promise((done) => { sent[name] = done; }), spoken = [];
  let place, shown = null, told = {}, hasNearby = false;
  const draw = () => {
    if (!shown?.landform) return;
    const view = viewPlace({ answer: shown, origin: "map", mode, eraKey: null, availability: { photo: null }, nearbyLead: mode === "near" ? { text: NEARBY, isLoading: !hasNearby } : null });
    const { voice, retry } = toPlaceText(view), said = selectVoice(told, { voiceKey: view.voiceKey, voice, retry, isHeadless: mode === "photo" });
    ({ told } = said); if (said.text) spoken.push(said.text);
  };
  KonjakuAnswerPoint.createAnswerNotice({ onPlace: (listener) => { place = listener; }, answerPoint: KonjakuAnswerPoint.createAnswerPoint({ answerLandform: read("landform"), findLandCover: read("landCover") }), answerBorder: async () => NO_CLASS })
    .onAnswer((found) => { shown = found; draw(); });
  place({ state: "selected", point: { lon: 139.79, lat: 35.65 }, signal: new AbortController().signal });
  for (const step of steps) {
    for (const name of step) if (name === "nearby") { hasNearby = true; draw(); } else sent[name](answers[name]);
    await wait();
  }
  return spoken;
};
// 3 つの返事の、届く順の全部。同時も入れて 13 通り
const ordersOf = (names) => !names.length ? [[]] : Array.from({ length: 2 ** names.length - 1 }, (_, i) => names.filter((_, k) => (i + 1) >> k & 1))
  .flatMap((first) => ordersOf(names.filter((name) => !first.includes(name))).map((rest) => [first, ...rest]));
const ORDERS = ordersOf(["landform", "landCover", "nearby"]);

const GAP = "この場所の地形は、まだ分類できていません", LAND_UNREAD = "地形分類を、うまく読み込めませんでした", COVER_UNREAD = "明治期の地図を、うまく読み込めませんでした", ALL_UNREAD = "昔の土地のデータを、うまく読み込めませんでした", WATER = "ここは 河川・湖沼・海面 でした";
const UNREAD_CASES = [
  ["地形だけ読めない", { landform: UNREAD, landCover: COVER }, { map: WATER, land: LAND_UNREAD, meiji: WATER, near: NEARBY }],
  ["地形も明治期も読めない", { landform: UNREAD, landCover: UNREAD }, { map: ALL_UNREAD, land: LAND_UNREAD, meiji: COVER_UNREAD, near: NEARBY }],
  ["地形の区分が無く、明治期を読めない", { landform: NO_CLASS, landCover: UNREAD }, { map: GAP, land: GAP, meiji: COVER_UNREAD, near: NEARBY }],
];

test("届く順は、3 つの返事で 13 通り", () => { assert.deepEqual([ORDERS.length, new Set(ORDERS.map((order) => JSON.stringify(order))).size], [13, 13]); });

for (const [name, answers, heads] of UNREAD_CASES) test(`${name}: どの順で届いても、最後は見出しと断りを 1 回で読む`, async () => {
  for (const [mode, head] of Object.entries(heads)) for (const order of ORDERS) {
    const spoken = await listen(answers, mode, order), label = `${mode} ${JSON.stringify(order)}: ${spoken.join(" → ")}`;
    assert.equal(spoken.at(-1), `${head}。${RETRY}`, label);
    assert.equal(spoken.filter((text) => text.includes(RETRY)).length, 1, `断りを 2 度読んだ: ${label}`);
    assert.ok(spoken.slice(0, -1).every((text) => text === head), `断りの前に、見出しでない物を読んだ: ${label}`);
  }
});

test("地形を読めないとき、読むのは 1 回だけ", async () => {
  for (const [, answers, heads] of UNREAD_CASES.slice(0, 2)) for (const mode of Object.keys(heads)) for (const order of ORDERS) assert.equal((await listen(answers, mode, order)).length, 1, `${mode} ${JSON.stringify(order)}`);
});

test("地形が在れば、明治期を読めなくても断りは読まない", async () => {
  for (const mode of ["map", "land", "meiji", "near"]) for (const order of ORDERS) {
    const spoken = await listen({ landform: LAND, landCover: UNREAD }, mode, order);
    assert.ok(spoken.length === 1 && !spoken[0].includes(RETRY), `${mode} ${JSON.stringify(order)}: ${spoken}`);
  }
});

test("「写真」では、見出しを待たずに、断りだけを 1 度読む", async () => {
  for (const order of ORDERS) assert.deepEqual(await listen({ landform: UNREAD, landCover: COVER }, "photo", order), [RETRY], JSON.stringify(order));
});

const HEAD = { voiceKey: "place", voice: "見出し", retry: RETRY, isHeadless: false };
test("見出しを待つあいだは、断りも読まない。まだ読んでいないので、見出しと一緒に読む", () => {
  const waiting = selectVoice({}, { ...HEAD, voiceKey: null, voice: "" });
  assert.deepEqual([waiting.text, selectVoice(waiting.told, HEAD).text], ["", `見出し。${RETRY}`]);
});

test("ほかの見かたの見出しを初めて読むときと、見出しが替わったときは、断りも添える", () => {
  const { told } = selectVoice({}, HEAD);
  const nearby = selectVoice(told, { ...HEAD, voiceKey: "nearby", voice: "近く" });
  assert.equal(nearby.text, `近く。${RETRY}`);
  assert.equal(selectVoice(nearby.told, HEAD).text, "", "前に読んだ見出しへ戻ったら、また読んだ");
  assert.equal(selectVoice({ ...told, place: false }, { ...HEAD, voice: "次の見出し" }).text, `次の見出し。${RETRY}`);
});

const ERA = { voiceKey: "era", voice: "空中写真 1936–42", retry: RETRY }, readAll = (steps, told = {}) => steps.map((now) => { const said = selectVoice(told, now); ({ told } = said); return said.text; });
test("まだ一度も聞こえていない断りは、写真の年代に続けて 1 度読む。年代を替えたら、年代だけ", () => {
  const waiting = { ...HEAD, voiceKey: null, voice: "" };
  assert.deepEqual(readAll([waiting, ERA, { ...ERA, voice: "空中写真 1961–69" }, ERA]), ["", `空中写真 1936–42。${RETRY}`, "空中写真 1961–69", "空中写真 1936–42"]);
});

test("断りが一度聞こえたあとは、写真では年代だけ。見出しへ戻って初めて読むときは、断りも添える", () => {
  assert.deepEqual(readAll([HEAD, ERA]), [`見出し。${RETRY}`, "空中写真 1936–42"]);
  assert.deepEqual(readAll([{ ...HEAD, voiceKey: null, voice: "", isHeadless: true }, ERA, HEAD]), [RETRY, "空中写真 1936–42", `見出し。${RETRY}`]);
});

test("断りが見えていなければ、写真では年代だけ。あとから見えたら、断りだけを読む", () => {
  assert.deepEqual(readAll([{ ...ERA, retry: "" }, { ...HEAD, voiceKey: null, voice: "", isHeadless: true }, ERA]), ["空中写真 1936–42", RETRY, "空中写真 1936–42"]);
});

test("場所を移ったら、聞こえていなかった断りも読まない", () => {
  const finding = startPlaceAnswer(failLand(createFinding()));
  const retry = selectNote(finding)?.kind === "landUnread" ? RETRY : "";
  assert.deepEqual([readAll([{ ...ERA, retry }]), readAll([{ ...HEAD, retry }])], [["空中写真 1936–42"], ["見出し"]]);
});

// 画面と同じく、いま見えている 1 行が地形の断りのときだけ、断りを渡す
const follow = (finding) => {
  let told = {};
  const say = () => { const said = selectVoice(told, { ...HEAD, retry: selectNote(finding)?.kind === "landUnread" ? RETRY : "" }); ({ told } = said); return [selectNote(finding)?.kind ?? null, said.text]; };
  return { say, move: (step) => { finding = step(finding); return say(); } };
};
test("一度読んだ断りは、検索しても、もう一度検索しても、現在地を押しても、読み直さない", () => {
  const { say, move } = follow(failLand(createFinding())), search = (finding) => askAddress(finding, "無い町"), refuse = (finding) => receiveAddress(finding, finding.state, UNREAD, "無い町");
  assert.deepEqual(say(), ["landUnread", `見出し。${RETRY}`]);
  assert.deepEqual([search, refuse, search, refuse, askHere].map(move), [["landUnread", ""], ["refused", ""], [null, ""], ["refused", ""], ["asking", ""]]);
});

test("現在地を待つあいだと、待ち終えて次の場所を調べ始めるまでは、断りを読まない", () => {
  for (const finish of [(finding) => receiveHere(finding, finding.state), choosePlace]) {
    const { say, move } = follow(failLand(askHere()));
    assert.deepEqual([say(), move(finish), move(startPlaceAnswer)], [["asking", "見出し"], ["asking", ""], [null, ""]]);
  }
});
