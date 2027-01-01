// 1 点の答えを取る順。頼む順、届くたびに渡す物、止めたあと。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createLandAnswers } from "../../../public/application/land/answer-point.js";
import { LAND_COVER as REAL_LAND_COVER } from "../../../public/domain/land/land-cover.js";
import { createTabCache } from "../../../public/infra/tab-cache.js";
import { createAnswerIn, damage, loadScript } from "../lib.mjs";

const { KonjakuAnswerPoint, KonjakuAnswerType } = loadScript(["domain/answer.js", "domain/land/select-headline.js", "application/land/answer-point.js"]);
const { createAnswer } = KonjakuAnswerType, POINT = { lon: 139.8, lat: 35.6 };
const natural = { key: "lowland", displayKey: "lowland" }, paddy = { key: "paddy", displayKey: "paddy", isLine: false };
const LANDFORM = createAnswer({ value: { natural, artificial: createAnswer({ errorCode: "notFound" }), isCoarse: false, origins: { natural: { why: "", risk: "" }, artificial: null } } });
const LAND_COVER = createAnswer({ value: paddy });
const ERA_KEYS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"];
// 7 年代。足りない分は、最後の状態で埋める
const historyOf = (...states) => ({ eras: ERA_KEYS.map((key, i) => { const state = states[i] ?? states.at(-1); return { key, answer: createAnswerIn(createAnswer, state, { reason: "blank", value: { baseUrl: "b", ext: "png", zoom: 16 } }) }; }) });
const PHOTOS = historyOf("absent", "ok");

const setUp = (photosAfter = "landform") => {
  const asked = [], updates = [], replies = {}, stop = new AbortController();
  const port = (name) => (point) => { assert.equal(point, POINT); asked.push(name); return new Promise((resolve, reject) => { replies[name] = { resolve, reject }; }); };
  const answerPoint = KonjakuAnswerPoint.createAnswerPoint({ answerLandform: port("landform"), findLandCover: port("landCover"), answerPhotoHistory: port("photoHistory"), photosAfter });
  const asking = answerPoint(POINT, { onUpdate: (found) => updates.push(found), signal: stop.signal }), { done } = asking;
  const reply = async (name, answer) => { replies[name].resolve(answer); await new Promise(setImmediate); };
  return { asked, asking, updates, reply, replies, stop, done };
};
const answersOf = async ({ landform = LANDFORM, landCover = LAND_COVER, photoHistory = PHOTOS }) => {
  const { updates, reply, done } = setUp();
  await reply("landform", landform); await reply("landCover", landCover); await reply("photoHistory", photoHistory); await done;
  return updates.at(-1);
};

test("地形と明治期を同時に頼み、写真は地形が届いてから頼む。明治期は待たない", async () => {
  const { asked, reply, done } = setUp();
  assert.deepEqual(asked, ["landform", "landCover"]);
  await reply("landform", LANDFORM);
  assert.deepEqual(asked, ["landform", "landCover", "photoHistory"]);
  await reply("photoHistory", PHOTOS); await reply("landCover", LAND_COVER); await done;
  assert.equal(asked.length, 3, "どれも 1 回だけ");
});

test("明治期が先に届いても、写真は地形を待つ", async () => {
  const { asked, reply } = setUp();
  await reply("landCover", LAND_COVER);
  assert.deepEqual(asked, ["landform", "landCover"]);
});

test("見出しのあとに頼むと決めた画面では、地形と明治期の両方が届いてから、写真を頼む。届く順は問わない", async () => {
  for (const [first, second] of [["landform", "landCover"], ["landCover", "landform"]]) {
    const { asked, updates, reply, done } = setUp("headline"), answers = { landform: LANDFORM, landCover: LAND_COVER };
    await reply(first, answers[first]);
    assert.deepEqual(asked, ["landform", "landCover"], `${first} だけ届いたとき`);
    await reply(second, answers[second]);
    assert.deepEqual([asked.at(-1), updates.at(-1).headline.from], ["photoHistory", "landCover"], "見出しを渡してから");
    await reply("photoHistory", PHOTOS); await done;
    assert.deepEqual([asked.length, updates.length], [3, 3]);
  }
});

test("見出しのあとに頼む画面でも、止めたら写真を頼まない", async () => {
  const { asked, reply, stop, done } = setUp("headline");
  await reply("landform", LANDFORM);
  stop.abort();
  await reply("landCover", LAND_COVER); await done;
  assert.equal(asked.length, 2);
});

test("届くたびに、その時点の答えを渡す。見出しは、地形と明治期の両方がそろってから", async () => {
  const { updates, reply } = setUp();
  await reply("landform", LANDFORM); await reply("photoHistory", PHOTOS); await reply("landCover", LAND_COVER);
  const seen = updates.map(({ landform, landCover, photoHistory, availability, headline }) =>
    [landform, landCover, photoHistory, { ...availability }, headline?.from ?? null]);
  assert.deepEqual(seen, [
    [LANDFORM, null, null, { landform: "ok", landCover: null, photo: null }, null],
    [LANDFORM, null, PHOTOS, { landform: "ok", landCover: null, photo: "ok" }, null],
    [LANDFORM, LAND_COVER, PHOTOS, { landform: "ok", landCover: "ok", photo: "ok" }, "landCover"],
  ]);
});

test("その見かたを選べるか: 地図が在れば、この点に区分が無くても選べる。読めないと、無いを分ける", async () => {
  for (const [state, expected] of [["ok", "ok"], ["partial", "ok"], ["empty", "ok"], ["absent", "absent"], ["unreachable", "unreachable"]]) {
    assert.equal((await answersOf({ landform: createAnswerIn(createAnswer, state, { value: LANDFORM.value }) })).availability.landform, expected, state);
    if (state !== "partial") assert.equal((await answersOf({ landCover: createAnswerIn(createAnswer, state, { value: paddy }) })).availability.landCover, expected, state);
  }
  assert.equal((await answersOf({ landCover: createAnswer({ reason: "unknownColor" }) })).availability.landCover, "ok");
  assert.equal((await answersOf({ landform: createAnswer({ reason: "unknownCode" }) })).availability.landform, "ok");
});

test("写真を選べるか: 1 つでも残っていれば選べる。無ければ、読めない年代が在るうちは「無い」と言わない", async () => {
  for (const [states, expected] of [[["ok", "unreachable"], "ok"], [["absent", "unreachable"], "unreachable"], [["empty", "unreachable"], "unreachable"],
    [["absent", "empty"], "absent"], [["absent"], "absent"], [["unreachable"], "unreachable"]])
    assert.equal((await answersOf({ photoHistory: historyOf(...states) })).availability.photo, expected, states.join());
});

test("地形を読めなくても、写真を頼む。1 つの資料で、ほかを止めない", async () => {
  const { asked, reply } = setUp();
  await reply("landform", createAnswer({ errorCode: "serverError" }));
  assert.equal(asked.at(-1), "photoHistory");
});

test("写真の答えは、明治期を待たずに、返した約束に届く。頼まなかったときは null", async () => {
  const { asking, reply } = setUp();
  await reply("landform", LANDFORM); await reply("photoHistory", PHOTOS);
  assert.equal(await asking.photoHistory, PHOTOS);

  const stopped = setUp();
  stopped.stop.abort(); await stopped.reply("landform", LANDFORM);
  assert.equal(await stopped.asking.photoHistory, null);
});

test("写真を読む所が例外を投げたら、7 年代とも読めなかったことにする。「無い」とは言わない", async () => {
  const { asking, updates, reply, replies } = setUp();
  await reply("landform", LANDFORM); await reply("landCover", LAND_COVER);
  replies.photoHistory.reject(new Error("形が違う"));
  const { eras } = await asking.photoHistory; await asking.done;
  assert.equal([...eras].map(({ key }) => key).join(), "1936,1945,1961,1974,1979,1984,1987");
  assert.ok(eras.every(({ answer }) => answer.state === "unreachable"));
  assert.equal(updates.at(-1).availability.photo, "unreachable");
});

test("場所が替わって止めたら、まだの写真を頼まず、届いた物も渡さない", async () => {
  const { asked, updates, reply, stop, done } = setUp();
  await reply("landCover", LAND_COVER);
  stop.abort();
  await reply("landform", LANDFORM); await done;
  assert.deepEqual([asked, updates.length], [["landform", "landCover"], 1]);

  const later = setUp();
  await later.reply("landform", LANDFORM);
  later.stop.abort();
  await later.reply("photoHistory", PHOTOS); await later.reply("landCover", LAND_COVER); await later.done;
  assert.equal(later.updates.length, 1, "頼んだあとに止めたとき");
});

test("止めても、もう頼んだ地形と明治期の答えは、返した約束に届く。先に保存した場所へ、あとから書き足せる", async () => {
  const { asking, updates, reply, stop } = setUp();
  stop.abort();
  await reply("landform", LANDFORM); await reply("landCover", LAND_COVER);
  assert.deepEqual([await asking.landform, await asking.landCover, updates.length], [LANDFORM, LAND_COVER, 0]);
});

test("読む所が例外を投げたら、読めなかったことにして、もう 1 つの答えは待たせない", async () => {
  for (const [name, other, answer] of [["landform", "landCover", LAND_COVER], ["landCover", "landform", LANDFORM]]) {
    const { asking, updates, reply, replies } = setUp();
    replies[name].reject(new Error("形が違う")); await reply(other, answer);
    assert.equal((await asking[name]).state, "unreachable", name);
    assert.deepEqual([updates.at(-1)[other], updates.at(-1).availability[name]], [answer, "unreachable"]);
  }
});

test("写真の口を渡さなければ、写真は頼まず、選べるかは決まらないまま。受け取る関数を渡さなくても動く", async () => {
  const read = (answer) => async () => answer, updates = [];
  const answerPoint = KonjakuAnswerPoint.createAnswerPoint({ answerLandform: read(LANDFORM), findLandCover: read(LAND_COVER) });
  await answerPoint(POINT, { onUpdate: (found) => updates.push(found) }).done;
  assert.deepEqual([updates.length, updates.at(-1).photoHistory, updates.at(-1).availability.photo, updates.at(-1).headline.from], [2, null, null, "landCover"]);
  assert.equal(await answerPoint(POINT).landform, LANDFORM);
});

// 前の版の控え、壊れた控え、まだ知らない形。どれも、読む部品は返さない
const STRANGE = { "読めたと言うのに値が無い": { state: "ok", value: null }, "一部だけ読めたと言うのに値が無い": { state: "partial", value: null }, "値の中身が別の形": createAnswer({ value: { value: "田" } }),
  "知らない訳": createAnswer({ reason: "まだ無い訳" }), "訳が無い": { state: "empty", value: null, reason: null }, "知らない種類": { state: "まだ無い種類", value: paddy },
  "印の無い、前の形": { ok: false, value: null }, "答えでない物": 3 };

test("知らない形の答えは、どれも「読めない」。「無い」とも、選べるとも言わない", async () => {
  for (const [name, answer] of Object.entries({ ...STRANGE, "何も返らない": null })) {
    const both = await answersOf({ landform: answer, landCover: answer });
    assert.deepEqual([both.availability.landform, both.availability.landCover, both.landform.state, both.landCover.state], Array(4).fill("unreachable"), name);
    assert.deepEqual([...both.headline.gaps], ["bothUnread"], name);
  }
});

test("壊れた控えがタブに在っても、「無い」と言わず「読めない」と言う。見かたの状態も、画面へ渡す字も", async () => {
  const loaded = loadScript(["domain/point/point.js", "domain/answer.js", "domain/land/select-headline.js", "application/land/answer-point.js", "infra/tab-cache.js", "infra/land.js", "map/mode-bar.js", "text/land-names.js"]);
  const refuse = async () => { throw new Error("控えが在るのに読みに行った"); };
  for (const [name, answer] of Object.entries(STRANGE)) {
    const kept = JSON.stringify({ landform: answer, landCover: answer }), keep = loaded.KonjakuTabCache.createTabCache(() => ({ getItem: () => kept, setItem: refuse }));
    let found;
    await loaded.KonjakuAnswerPoint.createAnswerPoint({ answerLandform: keep("landform", refuse), findLandCover: keep("landCover", refuse) })(POINT, { onUpdate: (update) => { found = update; } }).done;
    const { land, meiji } = loaded.KonjakuModeBar.toModeStates(found.availability), { toLandformView, toLandCoverView } = loaded.KonjakuLandNames;
    assert.deepEqual([land.state, meiji.state, toLandformView(found.landform).state, toLandCoverView(found.landCover).reason], Array(4).fill("unreachable"), name);
    assert.deepEqual({ ...toLandCoverView(await keep("landCover", refuse)(POINT)) }, { kind: "none", reason: "unreachable" }, `${name}。くわしく画面が、もう一度聞いたとき`);
  }
});

test("控えのどの 1 か所が欠けても、例外で止まらず、在った区分を「無い」と言わない。添え物だけが欠けたときは、区分を答える", () => {
  const loaded = loadScript(["domain/point/point.js", "domain/answer.js", "domain/land/landform.js", "domain/land/land-cover.js", "domain/land/select-headline.js", "application/land/answer-point.js", "infra/tab-cache.js", "infra/land.js", "map/mode-bar.js", "text/words.js", "text/answer.js", "text/headline.js"]);
  const { toLandformView, toLandCoverView } = loaded.KonjakuLandNames, tile = "https://tiles.example/1.geojson", why = { why: "成り立ち", risk: "起こりうること" };
  const made = createAnswer({ value: { key: "filledLand", displayKey: "filledLand" }, evidence: { tile, code: "11004" } });
  const landform = createAnswer({ value: { natural, artificial: made, isCoarse: false, origins: { natural: why, artificial: why } }, evidence: { tile, zoom: 16, code: "10904" } });
  const evidence = { tile, pixel: [1, 2, 3, 4] }, levee = { key: "levee", displayKey: "levee", isLine: true };
  const wholes = { landform: [landform], landCover: [createAnswer({ value: paddy, evidence }), createAnswer({ value: levee, evidence })] };
  const NEEDED = { landform: /^(state|value|value\.(natural(\.(key|displayKey))?|isCoarse))$/, landCover: /^(state|value|value\.key)$/ };
  let count = 0;
  return Promise.all(Object.entries(wholes).flatMap(([field, answers]) => answers.flatMap(damage).map(async ({ path, copy }) => {
    const kept = JSON.stringify({ landform, landCover: LAND_COVER, [field]: copy }), keep = loaded.KonjakuTabCache.createTabCache(() => ({ getItem: () => kept }));
    let found;
    await loaded.KonjakuAnswerPoint.createLandAnswers({ landforms: {}, landCovers: {}, photos: {}, keep, mergeRequests: (read) => read }).answerLand(POINT, { onUpdate: (update) => { found = update; } }).done;
    const view = toLandformView(found.landform), lines = view.value ? loaded.KonjakuAnswer.landStory(view) : [], head = loaded.KonjakuHeadline.composeHeadline(found, { shouldIncludeClassName: true });
    assert.ok(head.head && lines.every(({ sentence }) => typeof sentence === "string"), `${field}.${path}`);
    assert.equal(loaded.KonjakuModeBar.toModeStates(found.availability)[field === "landform" ? "land" : "meiji"].state, NEEDED[field].test(path) ? "unreachable" : "ok", `${field}.${path}`);
    assert.notEqual(toLandCoverView(copy).reason, "absent", `${field}.${path}`);
    count++;
  }))).then(() => assert.ok(count > 90, `${count} 通りしか見ていない`));
});

test("明治期の控え: 書く字は前と同じ。前から残っている控えも読め、表の区分そのものに戻る。知らない字の控えは「読めない」", async () => {
  const kept = {}, storage = { getItem: (key) => kept[key] ?? null, setItem: (key, text) => { kept[key] = text; } };
  const answerWith = async (findAt) => {
    let found;
    const keep = createTabCache(() => storage), landforms = { findAt: async () => createAnswer({ errorCode: "notFound" }) };
    await createLandAnswers({ landforms, landCovers: { findAt }, photos: {}, keep, mergeRequests: (read) => read }).answerLand(POINT, { onUpdate: (update) => { found = update; } }).done;
    return found.landCover;
  };
  const evidence = { tile: "https://tiles.example/1.png", pixel: [1, 2, 3, 4] }, refuse = async () => { throw new Error("控えが在るのに、頼んだ"); };
  const first = await answerWith(async () => createAnswer({ value: REAL_LAND_COVER.levee, evidence })), [key] = Object.keys(kept);
  const KEPT = { key: "levee", displayKey: "levee", isLine: true };   // 手で書く。前の版が書いた字
  assert.deepEqual([key.startsWith("konjaku:land:v3:"), JSON.parse(kept[key]).landCover.value], [true, KEPT]);
  const again = await answerWith(refuse);
  assert.ok(first.value === REAL_LAND_COVER.levee && again.value === REAL_LAND_COVER.levee);
  assert.deepEqual(again, first);
  kept[key] = kept[key].replaceAll("levee", "embankment");
  const unknown = await answerWith(refuse);
  assert.deepEqual([unknown.state, unknown.value], ["unreachable", null]);
});
