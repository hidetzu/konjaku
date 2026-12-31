// タブの控え。控える物、控えない物、使えない端末、前の版の控え。同じ場所を続けて頼まれたとき。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerIn, loadScript } from "../lib.mjs";

const { KonjakuTabCache, KonjakuAnswerType } = loadScript(["domain/point/point.js", "domain/answer.js", "infra/tab-cache.js"]);
const { createAnswer } = KonjakuAnswerType, POINT = { lon: 139.7967, lat: 35.6553 }, KEY = "konjaku:land:v3:35.65530,139.79670";
const createStorage = (entries = {}) => {
  const kept = new Map(Object.entries(entries));
  return { kept, getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => { kept.set(key, text); } };
};
const plain = (value) => JSON.parse(JSON.stringify(value));
// 2 回頼み、読みに行った回数と、2 回目の答えを返す
const askTwice = async (getStorage, found) => {
  let count = 0;
  const read = KonjakuTabCache.createTabCache(getStorage)("landCover", async (point) => { assert.equal(point, POINT); count++; return found; });
  assert.deepEqual(plain(await read(POINT)), plain(found));
  return { second: plain(await read(POINT)), count };
};
const answer = (state, { value = {}, reason, ...fields } = {}) => ({ ...createAnswerIn(createAnswer, state, { value, reason }), ...fields });
const eras = (...states) => ({ eras: states.map((state) => ({ key: "1936", answer: answer(state) })) });

test("決まった答えは控え、次からは読みに行かない。「無い」も答えなので控える", async () => {
  for (const found of [answer("ok", { value: { key: "paddy" }, evidence: { tile: "t" } }), answer("empty", { reason: "unknownColor" }), answer("absent"), eras("ok", "empty", "absent")]) {
    const storage = createStorage(), { second, count } = await askTwice(() => storage, found);
    assert.deepEqual([second, count], [plain(found), 1]);
    assert.deepEqual([...storage.kept].map(([key, text]) => [key, JSON.parse(text)]), [[KEY, { landCover: plain(found) }]]);
  }
});

test("読めなかった答えと、一部だけの答えは控えない。年代は、1 つでも読めなければ控えない", async () => {
  for (const found of [answer("unreachable"), answer("partial", { value: {} }), eras("ok", "unreachable")]) {
    const storage = createStorage(), { count } = await askTwice(() => storage, found);
    assert.deepEqual([count, storage.kept.size], [2, 0]);
  }
});

test("同じ場所のほかの答えを消さない。待つあいだに控えられた物も残す", async () => {
  const storage = createStorage(), cache = KonjakuTabCache.createTabCache(() => storage);
  const [landform, landCover] = [answer("absent", { source: "landform" }), answer("absent", { source: "landCover" })];
  let finish;
  const slow = cache("landform", () => new Promise((resolve) => { finish = () => resolve(landform); }))(POINT);
  await cache("landCover", async () => landCover)(POINT);
  finish(); await slow;
  assert.deepEqual(JSON.parse(storage.kept.get(KEY)), { landform: plain(landform), landCover: plain(landCover) });
});

test("使えない・いっぱい・壊れた控えでも、答えは出る", async () => {
  const found = answer("absent"), full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceeded"); } };
  for (const getStorage of [() => { throw new Error("SecurityError"); }, () => null, () => full]) assert.deepEqual(await askTwice(getStorage, found), { second: plain(found), count: 2 });
  for (const broken of ["{", "null", "[]", "3", "\"字\""]) {
    const storage = createStorage({ [KEY]: broken });
    assert.equal((await askTwice(() => storage, found)).count, 1, broken);
    assert.deepEqual(JSON.parse(storage.kept.get(KEY)), { landCover: plain(found) }, broken);
  }
});

test("前の版の控えは、読まず、消さず、書き替えない。版を戻せば、そのまま読める", async () => {
  const oldKey = KEY.replace("v3", "v2"), oldText = JSON.stringify({ meijiPoint: { value: "田" }, landCover: { value: "田" } });
  const storage = createStorage({ [oldKey]: oldText }), { count } = await askTwice(() => storage, answer("absent"));
  assert.equal(count, 1);
  assert.equal(storage.kept.get(oldKey), oldText);
  assert.deepEqual([...storage.kept.keys()], [oldKey, KEY]);
});

test("頼んでいる最中の 2 回目は、1 回にまとめる。場所が違えば、まとめない", async () => {
  const asked = [], finish = [], other = { lon: 139.8, lat: 35.6 };
  const read = KonjakuTabCache.mergeRequests((point) => { asked.push(point); return new Promise((resolve) => finish.push(resolve)); });
  const [first, second, elsewhere] = [read(POINT), read({ ...POINT }), read(other)];
  assert.deepEqual(asked, [POINT, other]);
  finish[0](1); finish[1](2);
  assert.deepEqual(await Promise.all([first, second, elsewhere]), [1, 1, 2]);
});

test("終わったら忘れるので、読めなかったあとも、例外のあとも、もう一度頼むと頼み直す", async () => {
  const replies = [async () => eras("unreachable"), async () => { throw new Error("形が違う"); }, async () => eras("ok")];
  const storage = createStorage(); let count = 0;
  const read = KonjakuTabCache.mergeRequests(KonjakuTabCache.createTabCache(() => storage)("photoHistory", () => replies[count++]()));
  assert.equal((await read(POINT)).eras[0].answer.state, "unreachable");
  await assert.rejects(read(POINT));
  assert.equal((await read(POINT)).eras[0].answer.state, "ok");
  await read(POINT);
  assert.equal(count, 3, "読めた答えは控えに在るので、もう頼まない");
});

// 控えの版は上げない。わけの欄（errorCode）が足されただけで、前の控えも同じ字になるため
test("わけの欄が無い前の控えも、いまの答えと同じに読める。読みに行かない", async () => {
  const page = loadScript(["domain/answer.js", "infra/tab-cache.js", "text/land-names.js", "application/land/answer-point.js"]), { toLandformView, toLandCoverView } = page.KonjakuLandNames;
  const NATURAL = { key: "lowland", displayKey: "lowland" }, evidence = { tile: "t/16/1/1.geojson", zoom: 16, code: "5" };
  const landformOf = (create) => create({ value: { natural: NATURAL, artificial: create({ errorCode: "notFound" }, "absent"), isCoarse: false, origins: { natural: { why: "文", risk: "" }, artificial: null } }, evidence }, "ok");
  const createNow = (fields) => page.KonjakuAnswerType.createAnswer(fields), createOld = ({ value, reason, evidence }, state) => ({ state, value: value ?? null, reason: reason ?? (state === "unreachable" ? "tileUnread" : null), source: null, asOf: null, basis: "measured", evidence: evidence ?? null });
  const photosOf = (create) => ({ eras: [...page.KonjakuPhotoHistory.ERA_KEYS].map((key, i) => ({ key, answer: i ? create({ errorCode: "notFound" }, "absent") : create({ value: { baseUrl: "b", ext: "png", zoom: 16 } }, "ok") })) });
  const CASES = [["landform", landformOf, toLandformView], ["landform", (create) => create({ errorCode: "notFound" }, "absent"), toLandformView], ["landCover", (create) => create({ value: { key: "paddy", displayKey: "paddy" } }, "ok"), toLandCoverView],
    ["landCover", (create) => create({ reason: "noClass" }, "empty"), toLandCoverView], ["landCover", (create) => create({ errorCode: "notFound" }, "absent"), toLandCoverView], ["photos", photosOf, plain],
    ...[["landform", toLandformView], ["landCover", toLandCoverView]].map(([name, toView]) => [name, (create) => create({ errorCode: "serverError" }, "unreachable"), toView])];
  for (const [name, build, toView] of CASES) {
    const old = build(createOld), now = build(createNow), storage = createStorage({ [KEY]: JSON.stringify({ [name]: old }) });
    assert.ok(!JSON.stringify(old).includes("errorCode") && JSON.stringify(now).includes("errorCode"), "前と今の形が分かれていない（この検査が何も見ていない）");
    const kept = await page.KonjakuTabCache.createTabCache(() => storage)(name, async () => { throw new Error("読みに行った"); })(POINT), withoutCode = (value) => JSON.parse(JSON.stringify(value, (key, field) => (key === "errorCode" ? undefined : field)));
    assert.deepEqual(withoutCode(toView(kept)), withoutCode(toView(now)), name);
  }
});
