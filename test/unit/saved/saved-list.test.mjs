// 保存した場所の一覧に出す物。消した・戻したあとの断りと、控えから並べる物。
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeList, finishRemoving, finishRestoring, NO_NOTICE } from "../../../public/application/saved/saved-list.js";

const [A, B, C] = [3, 2, 1].map((at) => ({ lon: 139 + at / 10, lat: 35, at }));
const removedOf = (rec, next = null, note = "removed") => ({ kind: "removed", point: rec, undo: { rec, next }, note });
const WRITTEN = { ok: true, list: [A] }, UNWRITABLE = { ok: false, list: [A] }, UNREADABLE = { ok: false, list: null };
const loaded = (list, more = {}) => ({ ok: true, canWrite: true, list, ...more });
const BROKEN = { ok: false, canWrite: false, list: [] };

test("消し終えた: 消せたら戻せる 1 件が替わり、消せなければ、その行の名を覚えて、前の 1 件は戻せるまま", () => {
  const undo = { rec: B, next: C }, before = { removed: removedOf(A), failedAt: "前の行" };
  const finish = (result, more = {}) => finishRemoving(before, { result, place: B, undo, rowName: "B の行", ...more });
  assert.deepEqual(finish(WRITTEN), { notice: { removed: removedOf(B, C), failedAt: null }, isRemoved: true });
  assert.deepEqual(finish(UNWRITABLE), { notice: { removed: before.removed, failedAt: "B の行" }, isRemoved: false });
  // 控えが壊れているのは、行ではなく、ページ全体で言う
  assert.deepEqual(finish(UNREADABLE), { notice: { removed: before.removed, failedAt: null }, isRemoved: false });
  // ほかのタブで先に外されていた
  assert.deepEqual(finish(WRITTEN, { undo: null }), { notice: { removed: before.removed, failedAt: null }, isRemoved: false });
});

test("戻し終えた: 戻せたら断りは無く、書けなければ「保存できない」に替わり、控えが壊れていれば替わらない", () => {
  const started = removedOf(B, C), before = { removed: started, failedAt: "前の行" };
  assert.deepEqual(finishRestoring(before, { result: WRITTEN, started }), NO_NOTICE);
  assert.deepEqual(finishRestoring(before, { result: UNWRITABLE, started }), { removed: removedOf(B, C, "cannotSave"), failedAt: null });
  assert.deepEqual(finishRestoring(before, { result: UNREADABLE, started }), { removed: started, failedAt: null });
  // 待つあいだに 1 行が消えていたら、断りを作り直さない
  assert.deepEqual(finishRestoring(NO_NOTICE, { result: UNWRITABLE, started }), NO_NOTICE);
});

test("並べる物: 消した 1 件は元の所に入れて並べ、数には入れない", () => {
  const notice = { removed: removedOf(B, C), failedAt: "A の行" }, arranged = arrangeList(loaded([A, C]), notice, true);
  assert.deepEqual(arranged, { notice, shown: [A, B, C], count: 2, isEmpty: false, emptyReason: "absent", canTake: true });
  assert.equal(arranged.shown[1], B, "消した 1 件は、同じ物のまま（画面が見分ける）");
});

test("並べる物: 最後の 1 件を消した直後は、0 件でも、まだ空とは言わない", () => {
  const { shown, count, isEmpty } = arrangeList(loaded([]), { removed: removedOf(A), failedAt: null }, true);
  assert.deepEqual([shown, count, isEmpty], [[A], 0, false]);
});

test("並べる物: ほかのタブで保存し直されていたら、戻す物は無いので断りをやめる。消せなかった行の断りは残す", () => {
  const { notice, shown } = arrangeList(loaded([A, B]), { removed: removedOf(B), failedAt: "A の行" }, true);
  assert.deepEqual([notice, shown], [{ removed: null, failedAt: "A の行" }, [A, B]]);
});

test("並べる物: 控えが壊れているときは、消した 1 件を並べないが、忘れない。直れば、また戻せる", () => {
  const before = { removed: removedOf(A), failedAt: null }, { notice, shown, isEmpty, canTake } = arrangeList(BROKEN, before, true);
  assert.deepEqual([notice, shown, isEmpty, canTake], [before, [], true, false]);
});

test("空のときに言うこと: 無い、読めない、端末の置き場を使えないを分ける", () => {
  assert.equal(arrangeList(loaded([]), NO_NOTICE, true).emptyReason, "absent");
  assert.equal(arrangeList(BROKEN, NO_NOTICE, true).emptyReason, "unreadable");
  assert.equal(arrangeList(BROKEN, NO_NOTICE, false).emptyReason, "unusable");
  // 1 行も読めないが、書ける控え。受け取り口へは誘ってよい
  const { emptyReason, canTake } = arrangeList(loaded([], { ok: false }), NO_NOTICE, true);
  assert.deepEqual([emptyReason, canTake], ["unreadable", true]);
});
