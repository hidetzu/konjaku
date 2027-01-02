// 残す・外すを押した直後の 1 行。字は手で書いて持つ。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeSavedLine } from "../../../public/text/saved-line.js";

const point = { lat: 35.6553, lon: 139.7967 }, undo = { rec: point, next: null };
const list = { label: "保存した場所を見る →", href: "./saved" }, restore = { label: "元に戻す" };
const CANNOT_SAVE = "この端末に保存できませんでした", CANNOT_READ = "この端末に保存した場所を、読めませんでした";

test("押した直後の 1 行: 何が起きたかと、次にできること 1 つ。できなかったときは、戻す物が在るときだけ押せる", () => {
  for (const [notice, text, action] of [
    [{ kind: "saved", point }, "この端末に保存しました", list],
    [{ kind: "removed", point, undo, note: "removed" }, "保存した場所から外しました", restore],
    [{ kind: "removed", point, undo, note: "cannotSave" }, CANNOT_SAVE, restore],
    [{ kind: "removed", point, undo, note: "failed" }, CANNOT_READ, restore],
    [{ kind: "refused", point, reason: "cannotSave" }, CANNOT_SAVE],
    [{ kind: "refused", point, reason: "cannotRemove" }, "この端末から外せませんでした"],
    [{ kind: "refused", point, reason: "failed" }, CANNOT_READ],
  ]) assert.deepEqual(describeSavedLine(notice), { key: "save", text, ...(action && { action }) }, JSON.stringify(notice));
  assert.equal(describeSavedLine({ kind: "quiet" }), null);
});
