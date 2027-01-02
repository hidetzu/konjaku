// 見かた（地図・成り立ち・明治期・写真）が在るかを、下の帯へ渡すまで。1 点の答えの見分けから、帯の状態の字までを通して見る。
//   守るのは 2 つ。読めなかった・まだ届いていない を「無い」と言わない。1 つの資料の結果で、ほかの見かたを決めない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createAnswerIn, loadScript } from "./lib.mjs";
import { createGsiPhotoImages } from "../../public/infra/past/gsi-photos.js";

const { KonjakuAnswerPoint, KonjakuAnswerType: { createAnswer }, KonjakuModes } = loadScript(["application/land/answer-point.js", "application/place/modes.js"]);
const POINT = { lon: 139.8, lat: 35.6 }, KEYS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"];
const answer = (state, value, reason) => createAnswerIn(createAnswer, state, { value, reason });
const LANDFORM = { natural: { key: "lowland", displayKey: "lowland" }, artificial: createAnswer({ errorCode: "notFound" }), isCoarse: false, origins: { natural: { why: "", risk: "" }, artificial: null } };
const photos = (...states) => ({ eras: KEYS.map((key, i) => ({ key, answer: answer(states[i] ?? states.at(-1), true, "blank") })) });
const PENDING = Symbol("届かない"), THROWS = Symbol("例外");

// 渡す答え → 帯の状態。途中は、いつまでも届かない物
const STATES = [["ok", "ok"], ["empty", "ok"], ["absent", "absent"], ["unreachable", "unreachable"], ["まだ無い種類", "unreachable"]];
const LANDFORMS = [["partial", "ok"], ...STATES].map(([given, state]) => [answer(given, LANDFORM), state]), LAND_COVERS = STATES.map(([given, state]) => [answer(given, { key: "paddy", displayKey: "paddy", isLine: false }), state]);
// 線で描かれた物（堤防）も、区分の名が分からない点も、地図は在る
LANDFORMS.push([answer("empty", null, "unknownCode"), "ok"]); LAND_COVERS.push([answer("ok", { key: "levee", displayKey: "levee", isLine: true }), "ok"], [answer("empty", null, "unknownColor"), "ok"]);
const LATE = [[PENDING, "pending"], [THROWS, "unreachable"]];
const PHOTOS = [[photos("ok"), "ok"], [photos("ok", "absent"), "ok"], [photos("ok", "unreachable"), "ok"], [photos("absent"), "absent"], [photos("empty"), "absent"],
  [photos("unreachable"), "unreachable"], [photos("unreachable", "absent"), "unreachable"], [photos("empty", "unreachable"), "unreachable"],
  [{ state: "ok" }, "unreachable"], [{ eras: [] }, "unreachable"], [null, "unreachable"]];   // 年代の結果が無い、0 件、null
const port = (given) => () => given === PENDING ? new Promise(() => {}) : given === THROWS ? Promise.reject(new Error("形が違う")) : Promise.resolve(given);

// 「昔」は、明治期か写真の、どちらかが在れば在る。「無い」は、どちらも無いときだけ
const pastOf = (...states) => ["ok", "pending", "unreachable"].find((state) => states.includes(state)) ?? "absent";

test("見かたの状態は、資料ごとに決まる。読めない・途中を「無い」と言わない", async () => {
  let count = 0;
  for (const [landform, land] of [...LANDFORMS, ...LATE]) for (const [landCover, meiji] of [...LAND_COVERS, ...LATE]) for (const [history, photo] of [...PHOTOS, ...LATE]) {
    let modes = KonjakuModes.toModeStates();
    KonjakuAnswerPoint.createAnswerPoint({ answerLandform: port(landform), findLandCover: port(landCover), answerPhotoHistory: port(history), photosAfter: "landform" })(POINT, {
      onUpdate: ({ availability }) => { modes = KonjakuModes.toModeStates(availability); } });
    await new Promise(setImmediate);
    const states = Object.fromEntries(Object.entries(modes).map(([mode, { state }]) => [mode, state]));
    // 写真は、地形が届いてから頼む
    const photoNow = land === "pending" ? "pending" : photo;
    assert.deepEqual(states, { map: "ok", past: pastOf(meiji, photoNow), land, meiji, photo: photoNow }, `${land} ${meiji} ${photo}`);
    count++;
  }
  assert.equal(count, 1053);
});

test("帯の状態は、1 つの見かたの見分けだけで決まる。ほかの見かたで替わらない", () => {
  const given = [[null, "pending"], [undefined, "pending"], ["ok", "ok"], ["absent", "absent"], ["unreachable", "unreachable"], ["まだ無い字", "unreachable"]];
  for (const [landform, wantedLand] of given) for (const [landCover, wantedMeiji] of given) for (const [photo, wantedPhoto] of given) {
    const { map, past, land, meiji, photo: photoMode } = KonjakuModes.toModeStates({ landform, landCover, photo });
    assert.deepEqual([map.state, past.state, land.state, meiji.state, photoMode.state], ["ok", pastOf(wantedMeiji, wantedPhoto), wantedLand, wantedMeiji, wantedPhoto]);
  }
});

test("ボタンの並びには、無いと分かった物だけを「無い」と渡す。読めない物と、知らない字は、出す", () => {
  const given = { map: "ok", past: "absent", land: "unreachable", near: "pending", photo: "まだ無い字" }, states = Object.fromEntries(Object.entries(given).map(([name, state]) => [name, { state }]));
  assert.deepEqual({ ...KonjakuModes.toSeatStates(states) }, { map: "shown", past: "gone", land: "shown", near: "waiting", photo: "shown" });
});

test("状態の字は、資料を読む所の字と同じ", () => {
  assert.ok(readFileSync(new URL("../../public/infra/verify.js", import.meta.url), "utf8").includes('const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable";'));
});

test("何も届いていなければ、地図のほかは、どれも途中", () => {
  const pending = { map: { state: "ok" }, past: { state: "pending" }, land: { state: "pending" }, meiji: { state: "pending" }, photo: { state: "pending" } };
  for (const given of [undefined, {}, { landform: null, landCover: null, photo: null }]) assert.deepEqual(JSON.parse(JSON.stringify(KonjakuModes.toModeStates(given))), pending);
});

// 出せない拡大率の年代が混じると、「在るのに出せない」が生まれる
test("写真を確かめる拡大率は、地図画面の縮尺と同じ", () => {
  const read = (file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8");
  assert.ok(read("pages/top.js").includes("const Z = KonjakuBasemap.ZOOM;"), "地図画面の縮尺を読めていない（この検査が何も見ていない）");
  const [, screen] = read("map/basemap.js").match(/\bconst ZOOM = (\d+);/), [, landform] = read("infra/land/gsi-landform.js").match(/\bDETAILED_ZOOM = (\d+)/);
  assert.equal(landform, screen, "詳しい地形の地図");
  for (const key of KEYS) assert.equal(createGsiPhotoImages().of(key).zoom, Number(screen), `${key} の写真`);
});

// 動きが止まるのを待ってから知らせる部品なので、時計を使ってよい。画面の幅は、ここも見る
const USES_TIMER = ["position.js"];
test("答えを取る順は、待つ時間を自分で決めず、画面の幅も見ない", () => {
  const folder = new URL("../../public/application/", import.meta.url), files = readdirSync(folder, { recursive: true }).filter((file) => file.endsWith(".js"));
  assert.ok(files.length > 0);
  for (const file of files) assert.doesNotMatch(readFileSync(new URL(file, folder), "utf8"), USES_TIMER.includes(file) ? /\binnerWidth\b/ : /\b(?:setTimeout|setInterval|innerWidth)\b/, file);
});
