// 建物の資料を読む口と、読んだ枚を 1 つの街にまとめる計算。目録もファイルも作り物で、外へは出ない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { collectTown, findTownBounds, toMeters } from "../../../public/domain/town/town.js";
import { createTownFiles } from "../../../public/infra/town/town-files.js";
import { readOutsideWith } from "../lib.mjs";

// 縮尺 16 の (58217, 25808) の左上の角と、その中の 1 点。数は、地図の図法の式から別に出した
const CORNER = { lon: 139.79553222656, lat: 35.67514743609 }, INSIDE = { lon: 139.798, lat: 35.673 };
const TILE = "58217-25808", EAST = "58218-25808";
const SOURCES = [{ name: "資料 A", provider: "役所", year: 2025, pageUrl: "https://a.example/" }, { name: "資料 B", provider: "役所", year: 2024, pageUrl: "https://b.example/" }];
const INDEX = { version: 1, zoom: 16, sources: SOURCES, tiles: { [TILE]: [0], [EAST]: [0, 1] } };
// 版 1、建物 1 つ、高さ 30.0m（300 = 44 + 2 × 128）、輪 1 つ、点 4 つ。左上の角から (4096, 2048) に始まり、東へ 128、南へ 128 の四角
//   正の差 n は 2n、負の差 -n は 2n - 1。8192 = 64 × 128、4096 = 32 × 128、256 = 2 × 128、-128 → 255 = 127 + 1 × 128
const BOX = [1, 1, 0b10101100, 2, 1, 4, 128, 64, 128, 32, 128, 2, 0, 0, 128, 2, 255, 1, 0];

// files は 住所の終わり → 中身。数なら、その番号の返事。無い物は 404
const open = (files) => {
  const asked = [];
  const readOutside = readOutsideWith(async (url) => {
    const name = url.replace("./data/town/", ""), body = files[name];
    asked.push(name);
    if (body === "切れる") throw new TypeError("failed to fetch");
    if (body === undefined || typeof body === "number") return new Response("", { status: body ?? 404 });
    return new Response(Array.isArray(body) ? new Uint8Array(body) : typeof body === "string" ? body : JSON.stringify(body));
  });
  return { ...createTownFiles({ readOutside }), asked };
};
const AROUND = { northWest: { lon: 139.797, lat: 35.674 }, southEast: { lon: 139.803, lat: 35.672 } };   // 東西 2 枚に掛かる
const readAll = async (town, bounds = AROUND, signal = undefined) => {
  const maps = [];
  return { result: await town.readWithin(bounds, { signal, onMap: (map) => maps.push(map) }), maps };
};
const assertNear = (actual, expected, margin) => assert.ok(Math.abs(actual - expected) < margin, `${actual} ≠ ${expected}`);

test("在るかは、目録だけで答える。建物は読まない", async () => {
  const town = open({ "index.json": INDEX });
  const here = await town.findAt(INSIDE), far = await town.findAt({ lon: 135, lat: 35 });
  assert.deepEqual([here.state, here.value, far.state], ["ok", [SOURCES[0]], "absent"]);
  assert.deepEqual(town.asked, ["index.json"]);
});

test("目録が空なら「無い」、読めなければ「分からない」", async () => {
  const empty = open({ "index.json": { ...INDEX, sources: [], tiles: {} } });
  assert.equal((await empty.findAt(INSIDE)).state, "absent");
  assert.deepEqual((await readAll(empty)).maps.map(({ state }) => state), ["absent", "absent"]);
  const broken = [
    ["届かない", "切れる", "noConnection"], ["404", 404, "badResponse"], ["503", 503, "serverError"], ["途中で切れた", '{"version":1,"zo', "badResponse"],
    ["知らない版", { ...INDEX, version: 2 }, "badResponse"], ["知らない縮尺", { ...INDEX, zoom: 15 }, "badResponse"],
    ["枚の並びが無い", { ...INDEX, tiles: undefined }, "badResponse"], ["枚の名が違う", { ...INDEX, tiles: { "16/1/2": [0] } }, "badResponse"],
    ["出典の無い枚", { ...INDEX, tiles: { [TILE]: [] } }, "badResponse"], ["知らない出典", { ...INDEX, tiles: { [TILE]: [2] } }, "badResponse"],
    ["名の無い出典", { ...INDEX, sources: [{ ...SOURCES[0], name: " " }, SOURCES[1]] }, "badResponse"],
    ["頁の無い出典", { ...INDEX, sources: [{ ...SOURCES[0], pageUrl: undefined }, SOURCES[1]] }, "badResponse"],
    ["頁が https でない出典", { ...INDEX, sources: [{ ...SOURCES[0], pageUrl: "javascript:alert(1)" }, SOURCES[1]] }, "badResponse"],
    ["年度が字の出典", { ...INDEX, sources: [{ ...SOURCES[0], year: "2025" }, SOURCES[1]] }, "badResponse"],
  ];
  for (const [what, index, errorCode] of broken) {
    const town = open({ "index.json": index }), answer = await town.findAt(INSIDE), { result, maps } = await readAll(town);
    assert.deepEqual([answer.state, answer.errorCode, result, maps.length], ["unreachable", errorCode, { state: "unreachable", errorCode }, 0], what);
  }
});

test("1 枚をほどくと、高さと底の形になる", async () => {
  const { result, maps } = await readAll(open({ "index.json": { ...INDEX, tiles: { [TILE]: [0] } }, [`${TILE}.bin`]: BOX }));
  const { buildings: [building, ...others], bounds, sources } = maps.find(({ state }) => state === "ok").value;
  assert.deepEqual([result.state, others.length, building.height, building.rings.length, building.rings[0].length, sources], ["ok", 0, 30, 1, 4, [SOURCES[0]]]);
  assertNear(bounds.northWest.lon, CORNER.lon, 1e-9); assertNear(bounds.northWest.lat, CORNER.lat, 1e-9);
  // 枚の幅は 360 / 65536 度。始めの点は、その半分だけ東
  const [first, second, third, fourth] = building.rings[0], step = 360 / 65536 / 64;
  assertNear(first.lon, CORNER.lon + step * 32, 1e-9);
  assertNear(second.lon - first.lon, step, 1e-9); assertNear(second.lat, first.lat, 1e-12);
  assertNear(third.lat, second.lat - step * Math.cos(35.674 * Math.PI / 180), 1e-7); assertNear(third.lon, second.lon, 1e-12);
  assertNear(fourth.lon, first.lon, 1e-9); assertNear(fourth.lat, third.lat, 1e-12);
});

test("差は、輪も建物もまたいで続く。穴も読む", async () => {
  const triangle = [3, 20, 0, 20, 0, 0, 20];   // 3 点。それぞれ東へ 10、東へ 10、南へ 10
  const { maps } = await readAll(open({ "index.json": { ...INDEX, tiles: { [TILE]: [0] } }, [`${TILE}.bin`]: [1, 2, 50, 2, ...triangle, ...triangle, 60, 1, ...triangle] }));
  const { buildings } = maps.find(({ state }) => state === "ok").value;
  const eastOf = ({ lon }) => Math.round((lon - CORNER.lon) / 360 * 65536 * 8192);
  assert.deepEqual(buildings.map(({ height, rings }) => [height, rings.map((ring) => ring.map(eastOf))]), [[5, [[10, 20, 20], [30, 40, 40]]], [6, [[50, 60, 60]]]]);
});

test("壊れた 1 枚は「読めない」。空の街にも、建物の足りない街にもしない", async () => {
  const cases = [["中身が無い", []], ["知らない版", [2, ...BOX.slice(1)]], ["余りが在る", [...BOX, 0]], ["建物が数より少ない", [1, 2, ...BOX.slice(2)]], ["高さ 0", [1, 1, 0, ...BOX.slice(4)]],
    ["高すぎる", [1, 1, 255, 127, ...BOX.slice(4)]], ["輪が無い", [1, 1, 50, 0]], ["点が 2 つ", [1, 1, 50, 1, 2, 2, 2, 2, 2]], ["数が長すぎる", [1, 128, 128, 128, 128, 0]], ["枚から遠い点", [1, 1, 50, 1, 3, 255, 255, 127, 0, 0, 0, 0, 0]],
    ...BOX.slice(1).map((_, i) => [`${i + 1} バイトで切れた`, BOX.slice(0, i + 1)])];
  for (const [what, body] of cases) {
    const { maps } = await readAll(open({ "index.json": INDEX, [`${TILE}.bin`]: body, [`${EAST}.bin`]: [1, 0] }));
    assert.deepEqual(maps.map(({ state, errorCode }) => `${state} ${errorCode}`).sort(), ["ok null", "unreachable badResponse"], what);
    const { state, buildings, areas } = collectTown(maps, AROUND);
    assert.deepEqual([state, buildings.length, areas.length], ["partial", 0, 1], what);
  }
});

test("資料の無い枚は頼まない。止めたら、そのあとは渡さない", async () => {
  const town = open({ "index.json": { ...INDEX, tiles: { [TILE]: [0] } }, [`${TILE}.bin`]: BOX });
  assert.deepEqual((await readAll(town)).maps.map(({ state }) => state).sort(), ["absent", "ok"]);
  assert.deepEqual(town.asked, ["index.json", `${TILE}.bin`]);
  const stop = new AbortController(), stopped = open({ "index.json": INDEX, [`${TILE}.bin`]: BOX, [`${EAST}.bin`]: BOX });
  const reading = readAll(stopped, AROUND, stop.signal);
  stop.abort();
  assert.deepEqual([(await reading).maps, stopped.asked], [[], ["index.json"]]);
  const late = new AbortController(), arriving = [];
  const slow = createTownFiles({ readOutside: async (url) => { if (url.endsWith(".bin")) late.abort(); return createAnswer({ source: "town", value: url.endsWith(".bin") ? [] : new Map([[TILE, SOURCES]]) }); } });
  await slow.readWithin(AROUND, { signal: late.signal, onMap: ({ state }) => arriving.push(state) });
  assert.deepEqual(arriving.filter((state) => state === "ok"), []);
});

test("見せる範囲は、選んだ場所から四方へ 450m", () => {
  const { northWest, southEast } = findTownBounds(INSIDE), corner = toMeters(southEast, INSIDE), other = toMeters(northWest, INSIDE);
  for (const [actual, expected] of [[corner.x, 450], [corner.z, 450], [other.x, -450], [other.z, -450]]) assertNear(actual, expected, 0.1);
  assert.deepEqual(toMeters(INSIDE, INSIDE), { x: 0, z: 0 });
});

const BOUNDS = { northWest: { lon: 0, lat: 10 }, southEast: { lon: 10, lat: 0 } };
const boxAt = (lon, lat, size = 1) => ({ height: 10, rings: [[[0, 0], [size, 0], [size, size]].map(([x, y]) => ({ lon: lon + x, lat: lat + y }))] });
const mapOf = (west, east, buildings, sources = [SOURCES[0]]) => createAnswer({ value: { bounds: { northWest: { lon: west, lat: 20 }, southEast: { lon: east, lat: -5 } }, buildings, sources } });
const ABSENT = createAnswer({ errorCode: "notFound" }), FAILED = createAnswer({ errorCode: "timeout" });
const seen = (maps) => { const town = collectTown(maps, BOUNDS); return town && [town.state, town.errorCode, town.hasGap, town.buildings.length, town.areas.length]; };

test("無い・読めない・一部だけを、まとめたあとも分ける", () => {
  const some = mapOf(-5, 5, [boxAt(2, 2)]), none = mapOf(5, 15, []);
  assert.deepEqual([[some, none], [none], [some, ABSENT], [some, FAILED], [some, ABSENT, FAILED], [none, ABSENT], [none, FAILED], [ABSENT, ABSENT], [FAILED, FAILED], [ABSENT, FAILED], []].map(seen), [
    ["ok", null, false, 1, 2], ["empty", null, false, 0, 1], ["ok", null, true, 1, 1], ["partial", "timeout", false, 1, 1], ["partial", "timeout", true, 1, 1],
    ["empty", null, true, 0, 1], ["partial", "timeout", false, 0, 1], ["absent", "notFound", true, 0, 0], ["unreachable", "timeout", false, 0, 0], ["unreachable", "timeout", true, 0, 0], null]);
});

test("建物は、底の真ん中が範囲に在る物だけ。地面は、読めた枚と範囲の重なる所だけ", () => {
  const { buildings, areas } = collectTown([mapOf(-5, 5, [boxAt(-0.4, 2), boxAt(-0.6, 2), boxAt(2, 9.6), boxAt(3, 3, 2)]), mapOf(20, 30, [boxAt(25, 2)])], BOUNDS);
  assert.deepEqual(buildings.map(({ rings: [[{ lon, lat }]] }) => [lon, lat]), [[-0.4, 2], [3, 3]]);
  assert.deepEqual(areas.map(({ northWest, southEast }) => [northWest.lon, northWest.lat, southEast.lon, southEast.lat]), [[0, 10, 5, 0]]);
});

test("出典は、読めた枚の分だけを、重ねずに出す", () => {
  const { sources } = collectTown([mapOf(-5, 5, [], [{ ...SOURCES[0] }]), mapOf(5, 15, [], [{ ...SOURCES[0] }, SOURCES[1]])], BOUNDS);
  assert.deepEqual(sources, SOURCES);
  const samePage = [SOURCES[0], { ...SOURCES[0], name: "資料 C" }, { ...SOURCES[0], provider: "別の役所" }, { ...SOURCES[0], year: 2020 }];
  assert.deepEqual(collectTown([mapOf(-5, 5, [], samePage)], BOUNDS).sources, samePage);
});
