// くわしく画面の、昔の節に並べる絵と、大きく出す 2 枚。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangePhotos } from "../../../public/application/land/arrange-photos.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";

const TILE = "https://example.test/swale/16/58217/25812.png", PIXEL = [58217, 25812, 53, 115];
const historyOf = (states) => ({ eras: ERA_KEYS.map((key, i) => ({ key, answer: states[i] === "ok" ? createAnswer({ value: true }) : createAnswer({ errorCode: states[i] === "unread" ? "serverError" : "notFound" }) })) });
const NONE = historyOf([]), ALL = historyOf(ERA_KEYS.map(() => "ok")), SOME = historyOf(["absent", "ok", "unread", "ok"]);
const covered = (more = {}) => ({ state: "ok", value: { key: "paddy", isLine: false }, evidence: { tile: TILE, pixel: PIXEL }, ...more });
const arrange = (given) => {
  const { past, latest, choices } = arrangePhotos({ landCover: covered(), photoHistory: SOME, ...given });
  assert.deepEqual(latest, { key: "latest" });
  return [past?.key ?? null, choices.map(({ key }) => key)];
};

test("昔の絵は、明治期 → 残っている年代を古い順。はじめに大きく出すのは、いちばん古い写真", () => {
  assert.deepEqual(arrange({}), ["1945", ["landCover", "1945", "1974"]]);
  assert.deepEqual(arrange({ photoHistory: ALL }), ["1936", ["landCover", ...ERA_KEYS]]);
});

test("押して選んだ絵を大きく出す。並びに無くなっていれば、選んでいないのと同じ", () => {
  for (const key of ["landCover", "1974"]) assert.equal(arrange({ selectedKey: key })[0], key);
  assert.equal(arrange({ selectedKey: "1961" })[0], "1945", "読めない年代");
  assert.equal(arrange({ landCover: { state: "unreachable" }, selectedKey: "landCover" })[0], "1945");
});

test("昔の絵が 1 枚なら、大きく出すだけで、選ばせない。1 枚も無ければ null", () => {
  const landCover = { state: "unreachable" };
  assert.deepEqual(arrange({ photoHistory: NONE }), ["landCover", []]);
  assert.deepEqual(arrange({ landCover, photoHistory: historyOf(["ok"]) }), ["1936", []]);
  assert.deepEqual(arrange({ landCover, photoHistory: NONE }), [null, []]);
  assert.deepEqual(arrange({ landCover, photoHistory: null }), [null, []], "届いていない");
});

test("明治期の絵は、画素の位置まで分かっていて、色が在るときだけ", () => {
  for (const [label, landCover, hasPicture] of [
    ["線だけ", covered({ value: { key: "levee", isLine: true } }), true], ["凡例に無い色", covered({ state: "empty", value: null, reason: "unknownColor" }), true],
    ["色が付いていない", covered({ state: "empty", value: null, reason: "noClass" }), false],
    ["地図が無い", { state: "absent", value: null, evidence: { tile: TILE } }, false], ["読めない", { state: "unreachable", value: null, evidence: null }, false],
    ["答えの形でない", { state: "unreachable" }, false], ["画素が欠けている", covered({ evidence: { tile: TILE, pixel: PIXEL.slice(0, 3) } }), false],
    ["画素が並びでない", covered({ evidence: { tile: TILE, pixel: "1234" } }), false], ["住所が無い", covered({ evidence: { tile: null, pixel: PIXEL } }), false],
  ]) assert.deepEqual(arrange({ landCover })[1], [...(hasPicture ? ["landCover"] : []), "1945", "1974"], label);
});

test("写真は、どの絵かだけを持つ。明治期の絵は、読んだ 1 枚の住所も持つ", () => {
  assert.deepEqual(arrangePhotos({ landCover: covered(), photoHistory: historyOf(["ok"]) }).choices, [{ key: "landCover", tile: TILE }, { key: "1936" }]);
});
