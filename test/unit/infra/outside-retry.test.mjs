// 外から読む口の、自動で頼む分。偽の返事と偽の時計を渡し、いつ、何回頼むかを見る。待たない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSavePlace } from "../../../public/application/saved/save-place.js";
import { createGround } from "../../../public/infra/land/ground.js";
import { createGsiElevation } from "../../../public/infra/land/gsi-elevation.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";
import { createGsiLandform } from "../../../public/infra/land/gsi-landform.js";
import { createMonuments } from "../../../public/infra/nearby/monuments.js";
import { createWalks } from "../../../public/infra/nearby/walks.js";
import { createOutsideReader } from "../../../public/infra/outside-reader.js";
import { createGsiPhotos } from "../../../public/infra/past/gsi-photos.js";
import { createGsiAddressSearch } from "../../../public/infra/place/gsi-address-search.js";
import { createGsiPlaceName } from "../../../public/infra/place/gsi-place-name.js";
import { loadScript } from "../lib.mjs";

const LANDFORM_TABLE = readFileSync(new URL("../../../public/data/landform.json", import.meta.url));
const LATE = Object.assign(new Error("late"), { name: "TimeoutError" });
const REPLIES = { ok: () => new Response("{}"), none: () => new Response("", { status: 404 }), cut: () => { throw new TypeError("cut"); }, late: () => { throw LATE; }, broken: () => new Response("<p>"), table: () => new Response(LANDFORM_TABLE) };
const replyWith = (kind) => (REPLIES[kind] ?? (() => new Response("", { status: kind })))();
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done)); };

// 時計は、進めたときだけ動く。待っている物は、早い順に起こす
const createClock = () => {
  let time = 0, timers = [];
  const wait = (ms) => new Promise((done) => { timers.push({ at: time + ms, done }); });
  const advance = async (ms) => {
    const end = time + ms;
    for (await settle(); ; await settle()) {
      const next = timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((timer) => timer !== next);
      time = Math.max(time, next.at); next.done();
    }
    time = end;
  };
  return { now: () => time, wait, timeoutSignal: (ms) => ({ limit: ms }), advance };
};

// replyOf(住所, その住所の何回目か) → 返事の名か番号。[名, 返るまでの長さ] でもよい。asked は「頼んだ時刻 住所」、limits は渡した上限
const open = (replyOf, retry = { count: 1, waitMs: 1000 }) => {
  const clock = createClock(), asked = [], limits = [], tries = new Map();
  const fetch = async (url, { signal }) => {
    tries.set(url, (tries.get(url) ?? 0) + 1); asked.push(`${clock.now()} ${url}`); limits.push(signal.limit);
    const [kind, ms = 0] = [replyOf(url, tries.get(url))].flat();
    if (ms) await clock.wait(ms);
    return replyWith(kind);
  };
  const reader = createOutsideReader({ fetch, timeoutMs: 8000, retry, clock });
  const read = (url, { source = "photos", ...options } = {}) => {
    const reading = { answer: null, at: null };
    reading.done = reader.read(url, { source, isNotFound: ({ status }) => status === 404, ...options }).then((answer) => Object.assign(reading, { answer: answer.errorCode ?? answer.state, at: clock.now() }));
    return reading;
  };
  return { clock, asked, limits, read, readOutside: reader.read, countOf: (url) => tries.get(url) ?? 0 };
};
const names = (count, head = "枚") => Array.from({ length: count }, (_, i) => `${head}${i + 1}`);

// わけごとの、頼む数と、はじめの返事で決まる答え
for (const [kind, count, answer] of [["cut", 2, "noConnection"], [500, 2, "serverError"], [503, 2, "serverError"], ["late", 1, "timeout"], [429, 1, "tooManyRequests"], [403, 1, "refused"], ["broken", 1, "badResponse"], ["none", 1, "notFound"], ["ok", 1, "ok"]])
  test(`自動の 1 回: ${kind} が続くと、頼むのは ${count} 回`, async () => {
    const { clock, asked, read } = open(() => kind), reading = read("枚");
    await clock.advance(999);
    assert.deepEqual([asked, reading.answer], [["0 枚"], count === 2 ? null : answer], "1 秒たつ前に頼んだか、頼まない物を待たせた");
    await clock.advance(9000);
    assert.deepEqual([asked.length, asked.at(-1), reading.answer], [count, count === 2 ? "1000 枚" : "0 枚", answer]);
  });

test("自動の 1 回: 2 回目で読めたら、その答えだけが届き、覚える。だめなら、わけは 2 回目の物", async () => {
  for (const [second, answer, total] of [["ok", "ok", 2], ["none", "notFound", 2], [429, "tooManyRequests", 3], ["late", "timeout", 3]]) {
    const { clock, asked, read } = open((url, n) => (n === 1 ? "cut" : second)), readings = [read("枚"), read("枚")];
    await clock.advance(1000);
    assert.deepEqual(readings.map((reading) => [reading.answer, reading.at]), [[answer, 1000], [answer, 1000]]);
    read("枚"); await clock.advance(0);
    assert.equal(asked.length, total, second);
  }
});

test("自動の 1 回: 渡さなければ、自動では頼まない。2 回と決めれば、だめな間だけ、1 秒おきに 2 回まで", async () => {
  for (const [retry, replies, expected] of [[null, ["cut"], ["0 枚"]], [{ count: 2, waitMs: 1000 }, ["cut", 500, "cut", "ok"], ["0 枚", "1000 枚", "2000 枚"]], [{ count: 2, waitMs: 1000 }, ["cut", 429, "ok"], ["0 枚", "1000 枚"]], [{ count: 2, waitMs: 1000 }, ["cut", "ok", "ok"], ["0 枚", "1000 枚"]]]) {
    const { clock, asked, read } = open((url, n) => replies[n - 1], retry);
    read("枚"); await clock.advance(20_000);
    assert.deepEqual(asked, expected);
  }
});

test("合わせて 8 秒: 2 回目に渡す上限は、1 回目と待った分を引いた残り。残りが 2 秒に足りなければ、待たずに 1 回目のわけを返す", async () => {
  for (const [ms, limits, at] of [[0, [8000, 7000], 1000], [3000, [8000, 4000], 4000], [5000, [8000, 2000], 6000], [5001, [8000], 5001], [7999, [8000], 7999]]) {
    const { clock, limits: given, read } = open((url, n) => (n === 1 ? ["cut", ms] : 500)), reading = read("枚");
    await clock.advance(20_000);
    assert.deepEqual([given, reading.at, reading.answer], [limits, at, limits.length === 2 ? "serverError" : "noConnection"], `1 回目が ${ms} ミリ秒`);
  }
});

test("同時の 9 枚: 1 枚だけが先に試す。だめなら残りは頼まず、読めたら残りも 1 回ずつ", async () => {
  for (const [second, count] of [["cut", 10], ["ok", 18]]) {
    const { clock, asked, read } = open((url, n) => (n === 1 ? "cut" : [second, 500])), readings = names(9).map((name) => read(name));
    await clock.advance(1499);
    assert.deepEqual(asked.slice(9), ["1000 枚1"]);
    await clock.advance(20_000);
    assert.equal(asked.length, count);
    assert.deepEqual(readings.map(({ answer }) => answer), Array(9).fill(second === "ok" ? "ok" : "noConnection"));
    assert.ok(readings.every(({ at }) => at <= 2000), "先の 1 枚が終わっても、残りが待っている");
  }
});

test("同時の 9 枚: 先の 1 枚は読めても、残りのどれかがだめなら、そこで止まる", async () => {
  const { clock, countOf, read } = open((url, n) => (n === 1 || url !== "枚1" ? "cut" : "ok"));
  names(9).forEach((name) => read(name)); await clock.advance(20_000);
  read("次"); await clock.advance(20_000);
  assert.equal(countOf("次"), 1);
});

test("同時の枚: あとからだめになった物も、自分の 1 秒を待つ。待つうちに止まったら、頼まない", async () => {
  // 枚2 がだめと分かるのは 900。枚1 は 1000 に読め、枚2 は 1900 まで待つ
  const waits = open((url, n) => (n === 1 ? ["cut", url === "枚2" ? 900 : 0] : "ok"));
  ["枚1", "枚2"].forEach((name) => waits.read(name)); await waits.clock.advance(5000);
  assert.deepEqual(waits.asked.slice(2), ["1000 枚1", "1900 枚2"]);
  // 枚3 は 500 にだめと分かり、1500 に試して、またつながらない
  const stops = open((url, n) => (n === 1 ? ["cut", { "枚2": 900, "枚3": 500 }[url] ?? 0] : url === "枚1" ? "ok" : "cut"));
  const readings = ["枚1", "枚2", "枚3"].map((name) => stops.read(name)); await stops.clock.advance(5000);
  assert.deepEqual([stops.asked.slice(3), readings[1].answer], [["1000 枚1", "1500 枚3"], "noConnection"]);
});

test("同時の枚: 先の 1 枚を待つうちに残りが 2 秒を切ったら、8 秒を超えて待たず、1 回目のわけを返す", async () => {
  // 枚1 は 5 秒かかってだめ。枚2 は 4 秒に頼んですぐだめになり、先に試す。その返事は 11 秒まで来ない
  const { clock, countOf, read } = open((url, n) => (url === "枚1" ? ["cut", 4500] : n === 1 ? "cut" : ["ok", 6000])), first = read("枚1");
  await clock.advance(3000); const probe = read("枚2");
  await clock.advance(20_000);
  assert.deepEqual([first.answer, first.at, countOf("枚1"), probe.answer, probe.at], ["noConnection", 6000, 1, "ok", 10_000]);
});

test("取得先ごと: 片方がだめで止まっても、もう片方は自動で頼む。同時でも、互いを待たない", async () => {
  const { clock, asked, read } = open(() => "cut");
  read("地盤", { source: "soil" }); read("揺れ", { source: "forecast" }); await clock.advance(1000);
  assert.deepEqual(asked.slice(2), ["1000 地盤", "1000 揺れ"]);
  read("次の地盤", { source: "soil" }); read("写真"); await clock.advance(1000);
  assert.deepEqual(asked.slice(4), ["1000 次の地盤", "1000 写真", "2000 写真"]);
});

test("30 枚の続き: 1 度だめなら、読めるまで自動をしない。読めるか「無い」と分かれば、また 1 回する", async () => {
  for (const [answered, isBack] of [["ok", true], ["none", true], [429, false], ["late", false], ["broken", false]]) {
    const { clock, asked, read } = open((url) => (url === "途中" ? answered : "cut"));
    for (const name of names(30)) { read(name); await clock.advance(1000); }
    assert.deepEqual([asked.length, asked.slice(0, 3)], [31, ["0 枚1", "1000 枚1", "1000 枚2"]]);
    read("途中"); await clock.advance(0);
    read("あと"); await clock.advance(1000);
    assert.equal(asked.filter((line) => line.endsWith("あと")).length, isBack ? 2 : 1, String(answered));
  }
});

test("取りやめ: 待つ全員が要らなくなれば、2 回目は頼まない。1 人でも要るか、あとから要る人が来れば頼む", async () => {
  const cases = { "1 人だけで、やめた": [[true], false, 1], "2 人とも、やめた": [[true, true], false, 1], "片方だけ、やめた": [[true, false], false, 2], "合図を渡さない人が居る": [[true, null], false, 2], "やめたあとに、また頼まれた": [[true], true, 2] };
  for (const [name, [people, comesLater, count]] of Object.entries(cases)) {
    const { clock, asked, read } = open(() => "cut"), stops = people.map((stopsLater) => (stopsLater === null ? null : new AbortController()));
    const readings = stops.map((stop) => read("枚", stop ? { signal: stop.signal } : {}));
    await clock.advance(500);
    people.forEach((stopsLater, i) => { if (stopsLater) stops[i].abort(); });
    if (comesLater) read("枚");
    await clock.advance(5000);
    assert.deepEqual([asked.length, readings[0].answer], [count, "noConnection"], name);
  }
});

test("取りやめ: 先の 1 枚が試さずに終わったら、次の 1 枚だけが試す。だめだったことにはしない", async () => {
  const stop = new AbortController(), { clock, asked, read } = open(() => "cut");
  read("枚1", { signal: stop.signal }); ["枚2", "枚3"].forEach((name) => read(name));
  await clock.advance(500); stop.abort(); await clock.advance(5000);
  assert.deepEqual(asked.slice(3), ["1000 枚2"]);
});

test("場所を移ったあと: 前の場所の分で増えるのは、取得先ごとに多くて 1 回。いまの場所の分も、合わせて数える", async () => {
  const { clock, asked, read } = open(() => "cut");
  names(7, "前の場所の写真").forEach((name) => read(name)); read("前の場所の明治期", { source: "landCover" });
  await clock.advance(500);
  names(7, "いまの場所の写真").forEach((name) => read(name)); read("いまの場所の明治期", { source: "landCover" });
  await clock.advance(20_000);
  assert.deepEqual(asked.slice(16), ["1000 前の場所の写真1", "1000 前の場所の明治期"]);
});

test("保存: 町名を自動で頼むあいだも待たない。場所は先に残り、2 回目で読めた町名は、あとから足す", async () => {
  const point = { lon: 139.8, lat: 35.67 }, { clock, asked, readOutside } = open((url, n) => (n === 1 ? "cut" : "ok"));
  let list = [];
  const savedPlaces = { load: () => ({ list, canWrite: true }), change: async (change) => { list = change(list); return { ok: true, list }; }, findAt: (all) => all[0], add: (all, rec) => [...all, rec] };
  const saving = createSavePlace({ savedPlaces, findPlaceName: createGsiPlaceName({ readOutside }).findAt, toSavedName: (name) => (name ? "町名" : ""), readLand: () => ({ landform: null, landCover: null }), toSavedLand: () => ({}), now: () => 1, onChange() {}, onSaved() {} });
  let isDone = false;
  saving.toggle({ point, land: null }).then(() => { isDone = true; });
  await clock.advance(0);
  assert.deepEqual([isDone, list.length, list[0]?.name, asked.length], [true, 1, null, 1], "町名を待っている");
  await clock.advance(1000);
  assert.equal(asked.length, 2);
});

test("画面の読む口: 本物の時計で、1 秒おいて 1 回だけ頼む。2 回目に渡す上限は、残りの時間", async () => {
  let time = 0.25, asked = 0; const waits = [], limits = [];
  const page = loadScript("infra/verify.js", { performance: { now: () => time }, setTimeout: (run, ms) => { waits.push(ms); time += ms; setImmediate(run); }, AbortSignal: { timeout: (ms) => { limits.push(ms); return AbortSignal.timeout(ms); } }, fetch: async () => { asked++; time += 500.5; throw new TypeError("cut"); } });
  const { errorCode } = await page.Konjaku.readOutside("./tile", { source: "landform" });
  assert.deepEqual([errorCode, asked, waits, limits], ["noConnection", 2, [1000], [8000, 6499]]);
});

// 取得先ごとの、1 つの場所を調べるときに頼む数。読む部品は本物で、返事だけが偽物。表は、自動が止まっていないとき
//   [つながらない, 500, 時間切れ, 429, 403, 崩れた返事, 無い]
const POINT = { lon: 139.7967, lat: 35.6553 }, NEAR = { northWest: { lon: 139.79, lat: 35.66 }, southEast: { lon: 139.803, lat: 35.65 } };
const WHYS = ["cut", 500, "late", 429, 403, "broken", "none"], ERAS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"];
const openAll = (reader) => {
  const readOutside = reader.readOutside, readImage = (url, source) => readOutside(url, { source, as: "json", isNotFound: ({ status }) => status === 404 });
  const images = { tilesUrl: "https://tiles.test", readImage, readPixels: () => [0, 0, 0, 0] }, landforms = createGsiLandform({ readOutside }), landCovers = createGsiLandCover(images), photos = createGsiPhotos(images), ground = createGround({ readOutside });
  return {
    "地形の 1 点": () => landforms.findAt(POINT, "detailed"), "地形のまわり 9 枚": () => landforms.readAround(POINT), "明治期の 1 点": () => landCovers.findAt(POINT), "明治期の塗り": () => landCovers.readWithin(NEAR, { onMap() {} }),
    "写真 7 年代": () => Promise.all(ERAS.map((era) => photos.findAt(POINT, era))), "標高": () => createGsiElevation({ tilesUrl: images.tilesUrl, readOutside }).findAt(POINT),
    "地盤と揺れ": () => Promise.all([ground.findSoilAt(POINT), ground.findForecastAt(POINT)]), "住所": () => createGsiAddressSearch({ readOutside }).searchAddress("深川"), "町名": () => createGsiPlaceName({ readOutside }).findAt(POINT),
    "碑": () => createMonuments({ readOutside }).readAll(), "散歩道": () => createWalks({ readOutside }).readAll(),
  };
};
const TABLE = {
  "地形の 1 点": [2, 2, 1, 1, 1, 1, 1], "地形のまわり 9 枚": [10, 10, 9, 9, 9, 9, 9], "明治期の 1 点": [2, 2, 1, 1, 1, 1, 1], "明治期の塗り": [13, 13, 12, 12, 12, 12, 12], "写真 7 年代": [8, 8, 7, 7, 7, 7, 7],
  // 標高は、1 枚目が届かなければ、2 枚目を頼まない。地盤と揺れは、別の取得先なので 1 回ずつ増える
  "標高": [2, 2, 1, 1, 1, 2, 2], "地盤と揺れ": [4, 4, 2, 2, 2, 2, 2], "住所": [2, 2, 1, 1, 1, 1, 1], "町名": [2, 2, 1, 1, 1, 1, 1], "碑": [2, 2, 1, 1, 1, 1, 1], "散歩道": [2, 2, 1, 1, 1, 1, 1],
};
for (const [name, expected] of Object.entries(TABLE)) test(`頼む数: ${name}。自動で増えるのは、つながらないときと 500 番台だけ`, async () => {
  const counted = [];
  for (const kind of WHYS) {
    const world = open((url) => (url === "./data/landform.json" ? "table" : kind));
    let isDone = false;
    openAll(world)[name]().then(() => { isDone = true; });
    await world.clock.advance(60_000);
    assert.ok(isDone, "答えが届かない");
    counted.push(world.asked.filter((line) => !line.endsWith("./data/landform.json")).length);
  }
  assert.deepEqual(counted, expected);
});
