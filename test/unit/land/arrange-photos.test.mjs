// くわしく画面の、同じ場所の絵を並べる順と、はじめに選ぶ 1 枚。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangePhotos } from "../../../public/application/land/arrange-photos.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";

const TILE = "https://example.test/swale/16/58217/25812.png", PIXEL = [58217, 25812, 53, 115], LATEST = { min: 2, max: 18 };
const photoOf = (key) => ({ baseUrl: `https://example.test/${key}`, ext: "png", zoom: 17 });
const historyOf = (states) => ({ eras: ERA_KEYS.map((key, i) => ({ key, answer: states[i] === "ok" ? createAnswer({ value: photoOf(key) }) : createAnswer({ errorCode: states[i] === "unread" ? "serverError" : "notFound" }) })) });
const NONE = historyOf([]), ALL = historyOf(ERA_KEYS.map(() => "ok")), SOME = historyOf(["absent", "ok", "unread", "ok"]);
const covered = (more = {}) => ({ state: "ok", value: { key: "paddy", isLine: false }, evidence: { tile: TILE, pixel: PIXEL }, ...more });
const keys = (given) => { const { pictures, first } = arrangePhotos({ landCover: covered(), photoHistory: SOME, latest: LATEST, ...given }); assert.equal(first, pictures[0] ?? null); return pictures.map(({ key }) => key); };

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
  assert.deepEqual(arrangePhotos({ ...nothing, latest: null }), { pictures: [], first: null });
  assert.deepEqual(keys({ ...nothing }), ["latest"]);
  assert.deepEqual(keys({ latest: null }), ["landCover", "1945", "1974"]);
});

test("絵を読むのに要る物を、そのまま持つ。いまの写真は 16 で、無い拡大率なら、在る端に寄せる", () => {
  const { pictures } = arrangePhotos({ landCover: covered(), photoHistory: historyOf(["ok"]), latest: LATEST });
  assert.deepEqual(pictures, [{ key: "landCover", tile: TILE, tilePixel: PIXEL }, { key: "1936", ...photoOf("1936") }, { key: "latest", zoom: 16 }]);
  const zoomOf = (min, max) => arrangePhotos({ landCover: {}, photoHistory: NONE, latest: { min, max } }).first.zoom;
  assert.deepEqual([zoomOf(2, 15), zoomOf(2, 16), zoomOf(16, 18), zoomOf(17, 18)], [15, 16, 16, 17]);
});
