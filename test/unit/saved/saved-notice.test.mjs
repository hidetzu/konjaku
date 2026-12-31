// 保存した・外したあとの 1 行と、「元に戻す」。控えは、本物の計算（外す・戻す・書く）で変える。

import { test } from "node:test";
import assert from "node:assert/strict";
import { QUIET, toOutcome, afterSave, afterRemove, undoToRestore, afterRestore, dropIfStale, fillRecord, fillUndo } from "../../../public/application/saved/saved-notice.js";
import { loadScript } from "../lib.mjs";

const { KonjakuSaved: S } = loadScript("source/saved/saved-places.js", { TextEncoder, TextDecoder, atob, btoa });
const HERE = { lon: 139.7967, lat: 35.6553 }, REC = { ...HERE, name: null, value: "埋立地", at: 2 };
const NEWER = { lon: 139.9021, lat: 35.6536, name: "浦安", at: 3 }, OLDER = { lon: 139.752, lat: 35.975, name: "春日部", at: 1 };
const UNDO = { rec: REC, next: OLDER }, REMOVED = afterRemove({ outcome: "written", point: HERE, undo: UNDO });
const plain = (value) => JSON.parse(JSON.stringify(value));

// 端末の控え。isFull は書けない。text を壊すと、読めない
const createStore = (list) => {
  const store = { text: JSON.stringify(list), isFull: false, getItem: () => store.text, setItem: (_, text) => { if (store.isFull) throw new Error("満杯"); store.text = text; } };
  return store;
};
const listOf = (store) => JSON.parse(store.text);

test("書いた結果: 書けた、書けない、控えが壊れている、の 3 つに分ける", () => {
  const store = createStore([REC]), write = () => toOutcome(S.update(store, (list) => S.add(list, NEWER)));
  store.isFull = true;
  assert.equal(write(), "unwritable");
  store.isFull = false;
  assert.equal(write(), "written");
  store.text = "{";
  assert.equal(write(), "unreadable");
  assert.equal(toOutcome({ ok: false, list: [] }), "unwritable", "順番が来なかった");
});

test("保存したあとと、外したあと: 結果ごとの 1 行", () => {
  assert.deepEqual(["written", "unwritable", "unreadable"].map((outcome) => afterSave({ outcome, point: HERE })),
    [{ kind: "saved", point: HERE }, { kind: "refused", point: HERE, reason: "cannotSave" }, { kind: "refused", point: HERE, reason: "failed" }]);
  assert.deepEqual(["written", "unwritable", "unreadable"].map((outcome) => afterRemove({ outcome, point: HERE, undo: UNDO })),
    [{ kind: "removed", point: HERE, undo: UNDO, note: "removed" }, { kind: "refused", point: HERE, reason: "cannotRemove" }, { kind: "refused", point: HERE, reason: "failed" }]);
  assert.deepEqual(afterRemove({ outcome: "written", point: HERE, undo: null }), QUIET, "ほかのタブで先に外されていた");
});

test("戻したあと: 書けたら黙る。戻せなければ、戻す物は持ったままで、わけだけ替わる。もう一度押せば戻る", () => {
  const after = (outcome, current = REMOVED) => afterRestore({ outcome, started: REMOVED, current });
  assert.deepEqual(after("written"), QUIET);
  assert.deepEqual(after("unwritable"), { ...REMOVED, note: "cannotSave" });
  assert.deepEqual(after("unreadable", after("unwritable")), { ...REMOVED, note: "failed" });
  assert.deepEqual(after("written", after("unwritable")), QUIET);
});

test("戻しているあいだに 1 行が消えていたら、戻せなくても出し直さない。別の物を外していたら、そちらを替えない", () => {
  const other = afterRemove({ outcome: "written", point: NEWER, undo: { rec: NEWER, next: null } });
  for (const current of [QUIET, null, other]) for (const outcome of ["unwritable", "unreadable"]) assert.equal(afterRestore({ outcome, started: REMOVED, current }), current);
  for (const current of [QUIET, null, other]) assert.equal(undoToRestore(REMOVED, current), UNDO, "押した物を戻す");
});

// 画面と同じ順で戻す。書く番が来るまでと、書き終えたあとに、割り込む
const restore = async ({ store, screen, beforeTurn = () => {}, afterWrite = () => {} }) => {
  const started = screen.notice;
  await beforeTurn();
  const result = S.update(store, (list) => { const { rec, next } = undoToRestore(started, screen.notice); return S.putBack(list, rec, next); });
  await afterWrite();
  screen.notice = afterRestore({ outcome: toOutcome(result), started, current: screen.notice });
};
// 名前が届いた。控えに在ればそこへ、外してあれば、戻すほうへ足す
const arrive = (store, screen, more) => {
  S.update(store, (list) => { const filled = list.map((rec) => fillRecord(rec, HERE, more)); return filled.some((rec, i) => rec !== list[i]) ? filled : list; });
  screen.notice = fillUndo(screen.notice, HERE, more);
};
const removeHere = () => {
  const store = createStore([NEWER, REC, OLDER]), screen = { notice: QUIET };
  let undo = null;
  const result = S.update(store, (list) => { const taken = S.takeOut(list, HERE); undo = taken.undo; return taken.list; });
  screen.notice = afterRemove({ outcome: toOutcome(result), point: HERE, undo });
  assert.deepEqual(listOf(store), [NEWER, OLDER]);
  return { store, screen };
};
const NAMED = { ...REC, name: "江東区豊洲" };

for (const when of ["beforePress", "beforeTurn", "afterWrite"]) test(`外したあとに届いた名前が、戻した物に在る: ${when}`, async () => {
  const { store, screen } = removeHere(), deliver = () => arrive(store, screen, { name: NAMED.name });
  if (when === "beforePress") deliver();
  await restore({ store, screen, [when]: deliver });
  assert.deepEqual([listOf(store), screen.notice], [[NEWER, NAMED, OLDER], QUIET]);
});

for (const when of ["beforeTurn", "afterWrite"]) test(`戻せなかったあいだに届いた名前も失わない。もう一度押すと、名前ごと戻る: ${when}`, async () => {
  const { store, screen } = removeHere();
  store.isFull = true;
  await restore({ store, screen, [when]: () => arrive(store, screen, { name: NAMED.name }) });
  assert.equal(screen.notice.note, "cannotSave");
  store.isFull = false;
  await restore({ store, screen });
  assert.deepEqual([listOf(store), screen.notice], [[NEWER, NAMED, OLDER], QUIET]);
});

test("書き足し: 足りない所だけ。もう在る物、別の場所、外していないときは替えず、渡した値も変えない", () => {
  const more = { name: "江東区豊洲", value: "別の区分", meiji: "水面" }, before = plain(REMOVED);
  assert.deepEqual(fillUndo(REMOVED, HERE, more), { ...REMOVED, undo: { rec: { ...REC, name: "江東区豊洲", meiji: "水面" }, next: OLDER } });
  assert.deepEqual(plain(REMOVED), before);
  assert.equal(fillUndo(REMOVED, NEWER, more), REMOVED);
  assert.equal(fillUndo(REMOVED, HERE, { value: "別の区分" }), REMOVED);
  assert.equal(fillRecord(REC, NEWER, more), REC);
  for (const notice of [QUIET, null, afterSave({ outcome: "written", point: HERE })]) assert.equal(fillUndo(notice, HERE, more), notice);
});

test("いまの控えと食い違ったら消す: 1 行ごとに、残る条件は 1 つだけ", () => {
  const refused = (reason) => ({ kind: "refused", point: HERE, reason }), all = [true, false];
  const table = [
    [QUIET, () => true],
    [{ kind: "saved", point: HERE }, (now) => now.isSaved],
    [refused("cannotSave"), (now) => !now.isSaved],
    [refused("cannotRemove"), (now) => now.isSaved],
    [refused("failed"), (now) => !now.canRead],
    // 外したあとは、外した場所で見る。近くにもう 1 件在ると、いまの場所は保存ずみのまま
    [REMOVED, (now) => !now.isUndoSaved],
    [{ ...REMOVED, note: "cannotSave" }, (now) => !now.isUndoSaved],
    [{ ...REMOVED, note: "failed" }, (now) => !now.canRead],
  ];
  for (const [notice, stays] of table) for (const isSaved of all) for (const isUndoSaved of all) for (const canRead of all) {
    const now = { isSaved, isUndoSaved, canRead };
    assert.equal(dropIfStale(notice, now), stays(now) ? notice : QUIET, JSON.stringify([notice, now]));
  }
});
