// くわしく画面の、同じ場所の絵を並べる順と、はじめに選ぶ 1 枚。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangePhotos, selectPhotoPair } from "../../../public/application/land/arrange-photos.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";

const TILE = "https://example.test/swale/16/58217/25812.png", PIXEL = [58217, 25812, 53, 115];
const historyOf = (states) => ({ eras: ERA_KEYS.map((key, i) => ({ key, answer: states[i] === "ok" ? createAnswer({ value: true }) : createAnswer({ errorCode: states[i] === "unread" ? "serverError" : "notFound" }) })) });
const NONE = historyOf([]), ALL = historyOf(ERA_KEYS.map(() => "ok")), SOME = historyOf(["absent", "ok", "unread", "ok"]);
const covered = (more = {}) => ({ state: "ok", value: { key: "paddy", isLine: false }, evidence: { tile: TILE, pixel: PIXEL }, ...more });
const keys = (given) => { const { pictures, first } = arrangePhotos({ landCover: covered(), photoHistory: SOME, hasLatest: true, ...given }); assert.equal(first, pictures[0] ?? null); return pictures.map(({ key }) => key); };

test("明治期 → 残っている年代を古い順 → いま。はじめは、いちばん前", () => {
  assert.deepEqual(keys({}), ["landCover", "1945", "1974", "latest"]);
  assert.deepEqual(keys({ photoHistory: ALL }), ["landCover", ...ERA_KEYS, "latest"]);
  assert.deepEqual(keys({ photoHistory: NONE }), ["landCover", "latest"]);
});

test("明治期の絵は、画素の位置まで分かっているときだけ。言えない答え（区分が無い・線だけ）でも、絵は出す", () => {
  for (const [label, landCover, hasPicture] of [
    ["線だけ", covered({ value: { key: "levee", isLine: true } }), true], ["色が付いていない", covered({ state: "empty", value: null, reason: "noClass" }), true],
    ["地図が無い", { state: "absent", value: null, evidence: { tile: TILE } }, false], ["読めない", { state: "unreachable", value: null, evidence: null }, false],
    ["答えの形でない", { state: "unreachable" }, false], ["画素が欠けている", covered({ evidence: { tile: TILE, pixel: PIXEL.slice(0, 3) } }), false],
    ["画素が並びでない", covered({ evidence: { tile: TILE, pixel: "1234" } }), false], ["住所が無い", covered({ evidence: { tile: null, pixel: PIXEL } }), false],
  ]) assert.deepEqual(keys({ landCover }), [...(hasPicture ? ["landCover"] : []), "1945", "1974", "latest"], label);
});

test("1 枚も無ければ、はじめの 1 枚は null。いまの写真だけなら、それ", () => {
  const nothing = { landCover: { state: "unreachable" }, photoHistory: NONE };
  assert.deepEqual(arrangePhotos({ ...nothing, hasLatest: false }), { pictures: [], first: null });
  assert.deepEqual(keys({ ...nothing }), ["latest"]);
  assert.deepEqual(keys({ hasLatest: false }), ["landCover", "1945", "1974"]);
});

test("写真は、どの絵かだけを持つ。絵の住所も拡大率も持たない。明治期の絵は、読んだ 1 枚と画素を持つ", () => {
  const { pictures } = arrangePhotos({ landCover: covered(), photoHistory: historyOf(["ok"]), hasLatest: true });
  assert.deepEqual(pictures, [{ key: "landCover", tile: TILE }, { key: "1936" }, { key: "latest" }]);
});

test("2 枚: 昔は、選んだ年代か、いちばん古い年代。選べるのは、2 年代から", () => {
  const pair = (photoHistory, selectedKey) => { const { past, latest, choices, hasUnread } = selectPhotoPair({ photoHistory, selectedKey }); assert.deepEqual(latest, { key: "latest" }); return [past?.key ?? null, choices.map(({ key }) => key), hasUnread]; };
  assert.deepEqual(pair(ALL), ["1936", [...ERA_KEYS], false]);
  assert.deepEqual(pair(ALL, "1974"), ["1974", [...ERA_KEYS], false]);
  assert.deepEqual(pair(SOME, "1961"), ["1945", ["1945", "1974"], true], "選んでいた年代が読めない");
  assert.deepEqual(pair(historyOf(["absent", "ok"])), ["1945", [], false], "1 年代だけ");
});

test("2 枚: 昔が 1 枚も無いときは null。残っていないことと、読めなかったことを分ける", () => {
  const unread = historyOf(ERA_KEYS.map(() => "unread"));
  assert.deepEqual(selectPhotoPair({ photoHistory: NONE }), { past: null, latest: { key: "latest" }, choices: [], hasUnread: false });
  for (const [label, photoHistory] of [["全部", unread], ["一部", historyOf(["unread"])], ["届いていない", null]])
    assert.deepEqual(selectPhotoPair({ photoHistory }), { past: null, latest: { key: "latest" }, choices: [], hasUnread: true }, label);
});
