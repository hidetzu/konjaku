// 国土地理院の地形分類を読む所（public/source/land/gsi-landform.js）。返事 → 答えの読み替えと、同じ物を 2 回読まないこと。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuGsiLandform } = loadScript(["domain/point/point.js", "domain/point/displacement.js", "domain/point/geo.js", "domain/point/bounds.js", "domain/answer.js", "domain/land/landform.js",
  "source/land/gsi-landform.js"], { AbortSignal });
const POINT = { lon: 139.7967, lat: 35.6553 };
const square = (west, east) => ({ type: "Polygon", coordinates: [[[west, 35], [east, 35], [east, 36], [west, 36], [west, 35]]] });
const face = (code, geometry = square(139, 140)) => ({ properties: { code }, geometry });
const reply = (...features) => ({ status: 200, ok: true, json: async () => ({ features }) });
const TABLE = { state: "ok", data: { codes: { 10904: "旧水部", 11: "山地" } } };
const around = ({ lon, lat }, degrees) => ({ northWest: { lon: lon - degrees, lat: lat + degrees }, southEast: { lon: lon + degrees, lat: lat - degrees } });
const plain = (value) => JSON.parse(JSON.stringify(value));
const setUp = ({ tile = () => reply(face(10904)), table = () => TABLE } = {}) => {
  const tiles = [], statics = [], timeouts = [];
  const landforms = KonjakuGsiLandform.createGsiLandform({
    readStatic: async (path) => { statics.push(path); return table(statics.length); },
    fetch: async (url, { signal }) => { tiles.push(url); timeouts.push(signal instanceof AbortSignal); const { length } = tiles; await new Promise(setImmediate); return tile(length); },
    timeoutMs: 8000,
  });
  return { landforms, tiles, statics, timeouts };
};
const HOST = "https://maps.gsi.go.jp/xyz/experimental_landformclassification";
const MAPS = { detailed: [`${HOST}1/16/58217/25812.geojson`, 16], coarse: [`${HOST}1/13/7277/3226.geojson`, 13], artificial: [`${HOST}2/16/58217/25812.geojson`, 16] };

const CASES = [
  ["ok", () => reply(face(10904)), "ok", null, "10904"],
  ["ok。選んだ点を含む面だけを見る", () => reply(face(11, square(138, 139)), face("10904")), "ok", null, "10904"],
  ["empty。点を含む面が無い", () => reply(face(11, square(138, 139))), "empty", "noClass", null],
  ["empty。面が 1 つも無い", () => reply(), "empty", "noClass", null],
  ["empty。番号の無い面", () => reply({ geometry: square(139, 140) }), "empty", "noClass", null],
  ["empty。表に無い番号", () => reply(face(99999)), "empty", "unknownCode", "99999"],
  ["absent。404", () => ({ status: 404, ok: false }), "absent", null],
  ["unreachable。403 は「無い」にしない", () => ({ ...reply(), status: 403, ok: false }), "unreachable", "tileUnread"],
  ["unreachable。500。中身が読める形でも「無い」にしない", () => ({ ...reply(), status: 500, ok: false }), "unreachable", "tileUnread"],
  ["unreachable。つながらない", () => { throw new TypeError("cut"); }, "unreachable", "tileUnread"],
  ["unreachable。200 でも、面の並びが無い", () => ({ status: 200, ok: true, json: async () => ({}) }), "unreachable", "tileUnread"],
  ["unreachable。200 でも、字だけ", () => ({ status: 200, ok: true, json: async () => "メンテナンス中" }), "unreachable", "tileUnread"],
  ["unreachable。読めない形", () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError("x"); } }), "unreachable", "tileUnread"],
];
for (const [name, tile, state, reason, code] of CASES) test(`地形を読む: ${name}。どの地図でも同じ`, async () => {
  for (const [detail, [url, zoom]] of Object.entries(MAPS)) {
    const { landforms, tiles, timeouts } = setUp({ tile }), found = JSON.parse(JSON.stringify(await landforms.findAt(POINT, detail)));
    assert.deepEqual(found, { state, value: state === "ok" ? { key: "formerWater", displayKey: "formerWater" } : null, reason, source: "landform",
      asOf: null, basis: "measured", evidence: code === undefined ? null : { tile: url, zoom, code } });
    assert.deepEqual([tiles, timeouts], [[url], [true]]);
  }
});

test("区分の表を読めなければ、タイルを頼まずに「読めない」。次に頼まれたら読み直す", async () => {
  const { landforms, tiles, statics } = setUp({ table: (count) => (count === 1 ? { state: "unreachable", why: "503" } : TABLE) });
  const first = await landforms.findAt(POINT, "detailed");
  assert.deepEqual([first.state, first.reason, first.value, tiles.length], ["unreachable", "tableUnread", null, 0]);
  assert.equal((await landforms.findAt(POINT, "detailed")).state, "ok");
  assert.deepEqual(statics, ["./data/landform.json", "./data/landform.json"]);
});

test("同じ 1 枚は、同時に頼んでも、範囲で読む口から頼んでも 1 回だけ。404 も覚え、読めなかったことだけ忘れる", async () => {
  for (const [first, count] of [[reply(face(11)), 1], [{ status: 404, ok: false }, 1], [{ status: 500, ok: false }, 2]]) {
    const { landforms, tiles, statics } = setUp({ tile: (n) => (n === 1 ? first : reply(face(11))) }), here = around(POINT, 1e-4);
    await Promise.all([landforms.findAt(POINT, "detailed"), landforms.findAt(POINT, "detailed"), landforms.readWithin(here, "detailed", { onMap() {} })]);
    assert.equal(tiles.length, 1);
    await landforms.findAt(POINT, "detailed");
    assert.deepEqual([tiles.length, statics.length], [count, 1]);
  }
});

test("まわりを読む: その点の 1 枚と、まわりの 8 枚を、詳しい地図から 1 枚ずつ、同じ順で頼む。もう読んだ枚は頼まない", async () => {
  const { landforms, tiles } = setUp();
  await landforms.findAt(POINT, "detailed");
  const before = tiles.length, reading = landforms.readAround(POINT);
  assert.equal(tiles.length - before, 1, "同時に 2 枚頼まない");
  const { maps, here, bounds } = await reading;
  const around = [58216, 58217, 58218].flatMap((x) => [25811, 25812, 25813].map((y) => `${HOST}1/16/${x}/${y}.geojson`));
  assert.deepEqual(tiles.slice(before), around.filter((url) => url !== MAPS.detailed[0]));
  assert.deepEqual([maps.length, maps.indexOf(here)], [9, 4]);
  const { northWest, southEast } = here.value.bounds;
  assert.ok(northWest.lon < POINT.lon && POINT.lon < southEast.lon && southEast.lat < POINT.lat && POINT.lat < northWest.lat, "here は、点の在る枚");
  assert.deepEqual(plain(bounds), plain({ northWest: maps[0].value.bounds.northWest, southEast: maps[8].value.bounds.southEast }));
});

test("まわりを読む: 1 枚ごとに、無いと読めないを分ける。面は番号の無い物だけ外し、表に無い番号は残す", async () => {
  const replies = { 1: () => ({ status: 404, ok: false }), 2: () => ({ ...reply(), status: 403, ok: false }), 3: () => { throw new TypeError("cut"); },
    4: () => reply(face(10904), face(99999), face(""), { geometry: square(139, 140) }, { properties: { code: 11 } }, { properties: { code: 11 }, geometry: null }) };
  const { landforms, tiles } = setUp({ tile: (n) => (replies[n] ?? reply)() }), { maps } = await landforms.readAround(POINT);
  assert.deepEqual(plain(maps.map(({ state, reason, value, source }) => [state, reason, value?.faces.length ?? null, source])), [
    ["absent", null, null, "landform"], ["unreachable", "tileUnread", null, "landform"], ["unreachable", "tileUnread", null, "landform"],
    ["ok", null, 2, "landform"], ...Array(5).fill(["ok", null, 0, "landform"])]);
  assert.deepEqual(plain(maps[3].value.faces), [
    { landform: { key: "formerWater", displayKey: "formerWater" }, unknownCode: null, shape: square(139, 140) },
    { landform: null, unknownCode: "99999", shape: square(139, 140) }]);
  await landforms.readAround(POINT);
  assert.equal(tiles.length, 11, "読めなかった 2 枚だけ、読み直す");
});

// 並びの中に、面でない物が 1 つでも混じれば、その枚は崩れている
const MIXED = { "null のあとに面": [null, face(10904)], "面のあとに null": [face(10904), null], "null だけ": [null], "数": [face(10904), 1], "字": ["x", face(10904)], "真偽": [true], "並び": [face(10904), []] };
for (const [name, features] of Object.entries(MIXED)) test(`面の並びに、面でない物が混じる: ${name}。点も、まわりも、塗る 1 枚も「読めない」で、覚えない`, async () => {
  const { landforms, tiles } = setUp({ tile: () => reply(...features) }), painted = [];
  const point = await landforms.findAt(POINT, "detailed").catch((error) => ({ state: error.name })), { here } = await landforms.readAround(POINT);
  await landforms.readWithin(around(POINT, 1e-4), "detailed", { onMap: ({ state }) => painted.push(state) });
  assert.deepEqual([point.state, point.reason, here.state, here.reason, ...painted], ["unreachable", "tileUnread", "unreachable", "tileUnread", "unreachable"]);
  assert.equal(tiles.filter((url) => url === MAPS.detailed[0]).length, 3, "頼むたびに読み直す");
});
test("形が null の面は、崩れたと見ない。ほかの面で答える", async () => {
  const { landforms } = setUp({ tile: () => reply({ type: "Feature", properties: { code: 11 }, geometry: null }, face(10904)) });
  assert.equal((await landforms.findAt(POINT, "detailed")).value?.key, "formerWater");
  const { here } = await landforms.readAround(POINT);
  assert.deepEqual([here.state, here.value.faces.length], ["ok", 1]);
});

test("まわりを読む: 区分の表を読めなくても面は渡す。区分は全部 null で、番号が残る", async () => {
  const { landforms } = setUp({ table: () => ({ state: "unreachable" }) }), { here } = await landforms.readAround(POINT);
  assert.deepEqual([here.state, plain(here.value.faces[0]).landform, here.value.faces[0].unknownCode], ["ok", null, "10904"]);
});

// POINT の枚から、東と南へ 1 枚ずつ。2 列 × 2 行
const FOUR = { northWest: POINT, southEast: { lon: POINT.lon + .0055, lat: POINT.lat - .0045 } };
const FOUR_URLS = ["58217/25812", "58217/25813", "58218/25812", "58218/25813"].map((tile) => `${HOST}1/16/${tile}.geojson`);
test("範囲で読む: 掛かる枚を、西の列から、北から順に 1 枚ずつ頼み、届くたびに渡す", async () => {
  const replies = { 2: () => ({ status: 404, ok: false }), 3: () => ({ ...reply(), status: 500, ok: false }) }, order = [];
  const { landforms, tiles } = setUp({ tile: (n) => (replies[n] ?? (() => reply(face(10904))))() });
  const result = await landforms.readWithin(FOUR, "detailed", { onMap: ({ state }) => order.push([state, tiles.length]) });
  assert.deepEqual([tiles, order, plain(result)], [FOUR_URLS, [["ok", 1], ["absent", 2], ["unreachable", 3], ["ok", 4]], { state: "ok", reason: null }]);
});

test("範囲で読む: 止めたら、まだの枚を頼まず、届いた枚も渡さない。頼んだ枚は控えに残る", async () => {
  const { landforms, tiles } = setUp(), stop = new AbortController(), given = [];
  const reading = landforms.readWithin(FOUR, "detailed", { signal: stop.signal, onMap: (map) => given.push(map) });
  while (!tiles.length) await new Promise(setImmediate);
  stop.abort();
  await reading;
  assert.deepEqual([tiles, given.length], [FOUR_URLS.slice(0, 1), 0]);
  await landforms.readWithin(FOUR, "detailed", { onMap: (map) => given.push(map) });
  assert.deepEqual([tiles, given.length], [FOUR_URLS, 4], "1 枚目は頼み直さない");
});

// 上の検査の器は、import を読まずに globalThis から引く。使う部品の import を書き忘れると、画面では例外になり、境目がいつも「読めない」になる
test("画面と同じに import で読んでも、まわりの地図を読んで、境目を答える", async () => {
  const { createGsiLandform } = await import("../../../public/source/land/gsi-landform.js"), { createAnswerBorder } = await import("../../../public/application/land/answer-point.js");
  const east = { properties: { code: 11 }, geometry: square(POINT.lon + 0.001, 140) }, west = { properties: { code: 10904 }, geometry: square(139, POINT.lon + 0.001) };
  const landforms = createGsiLandform({ readStatic: async () => ({ state: "ok", data: { codes: { 10904: "旧水部", 11: "台地･段丘" } } }), fetch: async () => reply(west, east), timeoutMs: 1000 });
  const { state, value } = await createAnswerBorder(landforms)(POINT);
  assert.deepEqual([state, value?.from.key, value?.displacement.direction], ["ok", "formerWater", "E"]);
});

test("範囲で読む: 区分の表を読めなければ、タイルを頼まず、何も渡さずに「読めない」", async () => {
  const { landforms, tiles } = setUp({ table: () => ({ state: "unreachable" }) }), given = [];
  const result = await landforms.readWithin(FOUR, "detailed", { onMap: (map) => given.push(map) });
  assert.deepEqual([plain(result), tiles, given], [{ state: "unreachable", reason: "tableUnread" }, [], []]);
});
