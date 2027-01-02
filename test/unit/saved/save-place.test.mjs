// 場所を残す、外す、元に戻す手順。控えは、本物の計算で変える。書く番と、区分と町名が届く時は、検査が決める。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createSavePlace } from "../../../public/application/saved/save-place.js";
import { loadScript } from "../lib.mjs";

const { KonjakuSaved: S } = loadScript("infra/saved/saved-places.js", { TextEncoder, TextDecoder, atob, btoa });
const HERE = { lon: 139.7967, lat: 35.6553 }, THERE = { lon: 139.9021, lat: 35.6536 };
const LAND = { landform: "埋立地", landCover: "海" };
const UNREAD = { state: "unreachable" };
const settle = () => new Promise((resolve) => setImmediate(resolve));
const defer = () => { let resolve, reject; const promise = new Promise((...ends) => { [resolve, reject] = ends; }); return { promise, resolve, reject }; };

const setUp = (rows = []) => {
  const store = { text: JSON.stringify(rows), isFull: false, getItem: () => store.text, setItem: (_, text) => { if (store.isFull) throw new Error("満杯"); store.text = text; } };
  const turns = [], names = [], lands = [], events = [];
  const change = (run) => { const turn = defer(); turns.push({ go: () => turn.resolve(S.update(store, run)), miss: () => turn.resolve({ ok: false, list: [] }), breakDown: () => turn.reject(new Error("壊れた")) }); return turn.promise; };
  const screen = { at: HERE, said: [] };
  const savePlace = createSavePlace({
    savedPlaces: { ...S, load: () => S.load(store), change }, now: () => 5,
    findPlaceName: (point) => { const name = defer(); names.push({ point, arrive: (value) => name.resolve({ state: value ? "ok" : "unreachable", value }) }); return name.promise; }, toSavedName: (placeName) => (placeName ? `${placeName.municipality} ${placeName.town}` : ""),
    readLand: (point) => { const landform = defer(), landCover = defer(); lands.push({ point, arrive: (a, b) => { landform.resolve(a); landCover.resolve(b); } }); return { landform: landform.promise, landCover: landCover.promise }; },
    toSavedLand: ({ landform, landCover }) => ({ ...(landform && landform !== UNREAD && { value: landform, gloss: `${landform}の説明` }), ...(landCover && landCover !== UNREAD && { meiji: landCover }) }),
    onChange: () => { events.push("描く"); screen.said.push(savePlace.update(screen.at)); }, onSaved: () => { events.push("数える"); },
  });
  /** 書く番を 1 つ進める。 */
  const pass = async (how = "go") => { turns.shift()[how](); await settle(); };
  const look = () => { const { isSaved, notice } = savePlace.update(screen.at); return [isSaved, notice.note ?? notice.reason ?? notice.kind]; };
  return { store, screen, savePlace, turns, names, lands, events, pass, look, rows: () => JSON.parse(store.text) };
};
const isDone = async (promise) => { let done = false; promise.then(() => { done = true; }); await settle(); return done; };
const NAMED = { municipality: "江東区", town: "豊洲三丁目" };
const REC = { ...HERE, name: "江東区 豊洲三丁目", value: "埋立地", meiji: "海", gloss: "埋立地の説明", at: 5 };

test("残す: 書き終えたら終わり、町名を待たない。町名は、あとから書き足す", async () => {
  const { savePlace, turns, names, lands, events, pass, look, rows } = setUp();
  const pressed = savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } });
  assert.deepEqual([look(), rows()], [[false, "quiet"], []], "書けたと分かるまで、残したと言わない");
  await pass();
  assert.equal(await isDone(pressed), true);
  assert.deepEqual([look(), rows(), events], [[true, "saved"], [{ ...REC, name: null }], ["描く", "数える"]]);
  assert.deepEqual([names.map(({ point }) => point), lands.length, turns.length], [[HERE], 0, 0], "区分は、出ている答えで足りる");
  names[0].arrive(NAMED); await settle(); await pass();
  assert.deepEqual([rows(), events.length], [[REC], 2]);
});

test("残す: 答えが別の場所の物か、まだ無いか、片方だけなら、押した場所で聞いて書き足す", async () => {
  for (const [land, first] of [[null, null], [{ point: THERE, ...LAND, landform: "谷底平野" }, null], [{ point: HERE, landform: "埋立地", landCover: null }, "埋立地"]]) {
    const { savePlace, lands, names, pass, rows } = setUp();
    savePlace.toggle({ point: HERE, land }); await pass();
    assert.equal(rows()[0].value, first);
    assert.deepEqual(lands.map(({ point }) => point), [HERE]);
    lands[0].arrive(LAND.landform, LAND.landCover); await settle(); await pass();
    names[0].arrive(null); await settle();
    assert.deepEqual(rows(), [{ ...REC, name: null }]);
  }
});

test("残す: 押したときに読めなかった区分は、書き終える前に動いていれば聞き直す。動いていなければ聞かない", async () => {
  const moves = { "動かない": [[], 0], "動いた": [[THERE], 1], "動いて戻った": [[THERE, HERE], 1] };
  for (const land of [{ ...LAND, landCover: UNREAD }, { ...LAND, landform: UNREAD }, LAND]) for (const [name, [places, asked]] of Object.entries(moves)) {
    const { savePlace, screen, lands, pass, look, rows } = setUp();
    savePlace.toggle({ point: HERE, land: { point: HERE, ...land } });
    for (const place of places) { screen.at = place; look(); }
    await pass();
    const expected = land === LAND ? 0 : asked;   // 読めていた物は、押したときの答えで足りる
    assert.deepEqual(lands.map(({ point }) => point), Array(expected).fill(HERE), name);
    if (!expected) continue;
    lands[0].arrive(LAND.landform, LAND.landCover); await settle(); await pass();
    assert.deepEqual(rows(), [{ ...REC, name: null }], name);
  }
});

test("残す: 区分も町名も言えなければ、場所だけが残り、もう書かない", async () => {
  const { savePlace, lands, names, turns, pass, rows } = setUp();
  savePlace.toggle({ point: HERE, land: null }); await pass();
  lands[0].arrive(null, null); names[0].arrive(null); await settle();
  assert.deepEqual([turns.length, rows()], [0, [{ ...HERE, name: null, value: null, meiji: null, gloss: "", at: 5 }]]);
});

test("あとから届いた物は、押した場所の 1 件にだけ足す。動いた先にも、もう在る物にも書かない", async () => {
  const { store, screen, savePlace, names, pass, look, rows } = setUp([{ ...THERE, name: null, at: 1 }]);
  savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } }); await pass();
  screen.at = THERE;
  assert.deepEqual(look(), [true, "quiet"], "前の場所の 1 行は残さない");
  store.text = JSON.stringify(rows().map((rec) => (rec.lat === HERE.lat ? { ...rec, name: "ほかのタブの名" } : rec)));
  names[0].arrive(NAMED); await settle(); await pass();
  assert.deepEqual(rows().map(({ name }) => name), ["ほかのタブの名", null]);
});

test("書く番を待つあいだに場所が替わったら、別の場所で「保存しました」と言わない。控えには残る", async () => {
  const { screen, savePlace, pass, rows } = setUp();
  savePlace.toggle({ point: HERE, land: null }); screen.at = THERE; await pass();
  assert.deepEqual([screen.said.map(({ notice }) => notice.kind), rows().length], [["quiet"], 1]);
});

test("外したあと、ほかのタブで足してから元に戻すと、足した分も、戻した分も残る", async () => {
  const other = { ...THERE, name: "浦安", at: 3 }, { store, savePlace, pass, look, rows } = setUp([REC]);
  savePlace.toggle({ point: HERE, land: null }); await pass();
  assert.deepEqual([look(), rows()], [[false, "removed"], []]);
  S.update(store, (list) => S.add(list, other));   // 知らせは、まだ届いていない
  savePlace.restore(); await pass();
  assert.deepEqual([look(), rows()], [[true, "quiet"], [other, REC]]);
});

test("外して、元に戻す: 時刻も名前もそのまま。外しているあいだに届いた町名も戻る", async () => {
  const { savePlace, names, events, pass, look, rows } = setUp();
  savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } }); await pass();
  savePlace.toggle({ point: HERE, land: null }); await pass();
  assert.deepEqual([look(), rows()], [[false, "removed"], []]);
  names[0].arrive(NAMED); await settle(); await pass();
  savePlace.restore(); await pass();
  assert.deepEqual([look(), rows()], [[true, "quiet"], [REC]]);
  assert.equal(events.filter((x) => x === "数える").length, 1, "戻すのは、新しい保存ではない");
  assert.equal(names.length, 1, "外すときと戻すときは、町名を聞かない");
});

test("戻す番を待つあいだに町名が届き、場所も替わったとき、町名ごと戻す", async () => {
  const { screen, savePlace, turns, names, pass, look, rows } = setUp();
  savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } }); await pass();
  savePlace.toggle({ point: HERE, land: null }); await pass();
  savePlace.restore(); screen.at = THERE; look();
  names[0].arrive(NAMED); await settle();
  turns.reverse(); await pass(); await pass();
  assert.deepEqual([look(), rows()], [[false, "quiet"], [REC]]);
});

test("書いているあいだは、足す・外す・戻すの、どの押しも受けない", async () => {
  const { savePlace, turns, pass, look } = setUp([REC]);
  savePlace.toggle({ point: HERE, land: null });
  savePlace.toggle({ point: HERE, land: null }); savePlace.restore();
  assert.equal(turns.length, 1);
  await pass();
  savePlace.restore();
  savePlace.toggle({ point: HERE, land: null }); savePlace.restore();
  assert.equal(turns.length, 1, "戻しているあいだも同じ");
  await pass();
  assert.deepEqual(look(), [true, "quiet"]);
});

test("書く所で例外が出たら外へ出し、次の押しは受ける", async () => {
  const { savePlace, turns, pass, look } = setUp([REC]);
  const removal = assert.rejects(savePlace.toggle({ point: HERE, land: null }), /壊れた/); await pass("breakDown"); await removal;
  assert.deepEqual(look(), [true, "quiet"]);
  savePlace.toggle({ point: HERE, land: null }); await pass();
  const restoring = assert.rejects(savePlace.restore(), /壊れた/); await pass("breakDown"); await restoring;
  savePlace.restore(); assert.equal(turns.length, 1); await pass();
  assert.deepEqual(look(), [true, "quiet"]);
});

test("書けない、番が来ない、控えが壊れている: 印を替えず、わけを言い分ける。数えず、町名も聞かない", async () => {
  for (const [rows, before, note] of [[[], [false, "quiet"], "cannotSave"], [[REC], [true, "quiet"], "cannotRemove"]]) for (const how of ["full", "miss", "broken"]) {
    const { store, savePlace, names, events, pass, look } = setUp(rows);
    if (how === "full") store.isFull = true;
    if (how === "broken") store.text = "{";
    assert.deepEqual(look(), before);
    savePlace.toggle({ point: HERE, land: null }); await pass(how === "miss" ? "miss" : "go");
    assert.deepEqual([look(), names.length, events], [[before[0], how === "broken" ? "failed" : note], 0, ["描く"]], `${note} ${how}`);
  }
});

test("戻せなければ、戻す物を持ったまま、もう一度押せる", async () => {
  const { store, savePlace, pass, look, rows } = setUp([REC]);
  savePlace.toggle({ point: HERE, land: null }); await pass();
  store.isFull = true; savePlace.restore(); await pass();
  assert.deepEqual(look(), [false, "cannotSave"]);
  store.isFull = false; savePlace.restore(); await pass();
  assert.deepEqual([look(), rows()], [[true, "quiet"], [REC]]);
});

test("ほかのタブで先に残されていたら、増やさず、数えず、町名も聞かない。先に外されていたら、何も言わない", async () => {
  const added = setUp();
  added.store.text = JSON.stringify([REC]);
  added.savePlace.toggle({ point: HERE, land: null }); await added.pass();
  assert.deepEqual([added.look(), added.rows(), added.names.length, added.events], [[true, "saved"], [REC], 0, ["描く"]]);
  const removed = setUp([REC]);
  removed.store.text = "[]";
  removed.savePlace.toggle({ point: HERE, land: null }); await removed.pass();
  assert.deepEqual([removed.look(), removed.rows()], [[false, "quiet"], []]);
});

test("控えを読み直すと、ほかのタブの変えた分に合う。読めなければ、手持ちの印のまま", async () => {
  const { store, savePlace, pass, look } = setUp();
  savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } }); await pass();
  store.text = "{"; savePlace.reload();
  assert.deepEqual(look(), [true, "saved"]);
  store.text = "[]"; savePlace.reload();
  assert.deepEqual(look(), [false, "quiet"], "もう残っていないのに、保存しましたと言わない");
});

test("見かたを替えたら「保存しました」だけを消す。元に戻す口は残す", async () => {
  const { savePlace, pass, look } = setUp();
  savePlace.toggle({ point: HERE, land: { point: HERE, ...LAND } }); await pass();
  savePlace.dropSaved(); assert.deepEqual(look(), [true, "quiet"]);
  savePlace.toggle({ point: HERE, land: null }); await pass();
  savePlace.dropSaved(); assert.deepEqual(look(), [false, "removed"]);
});
