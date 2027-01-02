// いまの街の建物の資料を作る道具。落とす物の選び方、止まり方、底の形の取り出し方と、読む側が同じ街に戻せること。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadableStream } from "node:stream/web";
import { createTaker, findWard, listFiles, mergeIndex, packTile, slopeOf, takeModel, toBoxes } from "../../scripts/build-town.mjs";
import { createAnswer } from "../../public/domain/answer.js";
import { latitude, longitude, position } from "../../public/domain/point/geo.js";
import { createTownFiles } from "../../public/infra/town/town-files.js";

const TILE = { x: 58217, y: 25808 }, GRID = 8192;
// 四角の中の目（東、南）を、場所にする
const placeAt = ([x, y], height) => ({ key: `${x} ${y} ${height}`, lon: longitude(TILE.x + x / GRID, 16), lat: latitude(TILE.y + y / GRID, 16), height });
// 底の三角を、同じ形の屋根と一緒に 1 棟にする
const buildingOf = (floor, { ground = 37, height = 12.3 } = {}) => [...floor.map((triangle) => triangle.map((spot) => placeAt(spot, ground))), ...floor.map((triangle) => triangle.map((spot) => placeAt(spot, ground + height)))];
const squareOf = (x, y, size) => { const [a, b, c, d] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]]; return [[a, b, c], [a, c, d]]; };
const spotsOf = (ring) => ring.map(({ x, y }) => `${x},${y}`).sort();

test("底の三角から、縁と穴と高さだけを取り出す。まっすぐな辺の途中の点と、つぶれた物は入れない", () => {
  const [square] = toBoxes(buildingOf(squareOf(100, 200, 50)));
  assert.deepEqual([square.tile, square.rings.length, spotsOf(square.rings[0]), square.height.toFixed(1), square.ground], ["58217-25808", 1, ["100,200", "100,250", "150,200", "150,250"], "12.3", 37]);
  const ring = [[0, 0], [30, 0], [30, 30], [0, 30]], hole = [[10, 10], [20, 10], [20, 20], [10, 20]];   // 3 × 3 の、真ん中だけが無い
  const [holed, ...others] = toBoxes(buildingOf([[0, 0], [10, 0], [20, 0], [0, 10], [20, 10], [0, 20], [10, 20], [20, 20]].flatMap(([x, y]) => squareOf(x, y, 10))));
  assert.deepEqual([others.length, holed.rings.map(spotsOf)], [0, [ring, hole].map((spots) => spots.map(String).sort())]);
  assert.deepEqual(toBoxes(buildingOf([...squareOf(0, 0, 10), ...squareOf(500, 0, 10)])).map(({ rings }) => spotsOf(rings[0])[0]).sort(), ["0,0", "500,0"]);   // 離れた底は、2 つに
  assert.equal(toBoxes(buildingOf([...squareOf(0, 0, 10), ...squareOf(10, 10, 10)])).length, 2);   // 角の 1 点だけで触れる底も、2 つに
  assert.deepEqual([toBoxes(buildingOf(squareOf(0, 0, 0.3))), toBoxes(buildingOf(squareOf(0, 0, 10), { height: 0 }))], [[], []]);
});

test("書いた四角は、読む側で同じ街に戻る。区の境では、出典が 2 つ", async () => {
  const boxes = [toBoxes(buildingOf(squareOf(8000, 8100, 300)))[0], toBoxes(buildingOf([[0, 0], [10, 0], [20, 0], [0, 10], [20, 10], [0, 20], [10, 20], [20, 20]].flatMap(([x, y]) => squareOf(x, y, 10)), { height: 333.3 }))[0]];
  const sources = ["a", "b"].map((name) => ({ name, provider: "国", year: 2025, pageUrl: `https://${name}.example/` }));
  const files = { "./data/town/index.json": mergeIndex(null, { "58217-25808": sources }), "./data/town/58217-25808.bin": packTile(boxes) }, maps = [];
  const center = { lon: longitude(TILE.x + 0.5, 16), lat: latitude(TILE.y + 0.5, 16) };
  await createTownFiles({ readOutside: async (url, { parse }) => createAnswer({ value: parse(files[url]) }) }).readWithin({ northWest: center, southEast: center }, { onMap: (map) => maps.push(map.value) });
  const back = maps[0].buildings.map(({ height, rings }) => [height, rings.map((ring) => ring.map((point) => { const { x, y } = position(point, 16); return `${Math.round((x - TILE.x) * GRID)},${Math.round((y - TILE.y) * GRID)}`; }).sort())]);
  assert.deepEqual(back.sort(([a], [b]) => a - b), boxes.map(({ height, rings }) => [Math.round(height * 10) / 10, rings.map(spotsOf)]));
  assert.deepEqual(maps[0].sources, sources);
});

test("目録は、ほかの四角を残して足す。作り直した四角は、出典も替わる", () => {
  const [a, b, c] = ["a", "b", "c"].map((name) => ({ name, provider: "国", year: 2025, pageUrl: `https://${name}.example/` }));
  const index = mergeIndex(mergeIndex(null, { "1-1": [b], "2-2": [b, c] }), { "2-2": [a] });
  assert.deepEqual(index, { version: 1, zoom: 16, sources: [a, b], tiles: { "1-1": [1], "2-2": [0] } });
});

// 四角の番号で書いた範囲を、目録の書き方（西・南・東・北、ラジアン）にする
const regionOf = (left, top, right, bottom) => ({ region: [longitude(left, 16), latitude(bottom, 16), longitude(right, 16), latitude(top, 16), 0, 9].map((value) => value * Math.PI / 180) });
const RANGE = { from: { x: 10, y: 10 }, to: { x: 11, y: 11 } };
const nodeOf = (name, area, children) => ({ boundingVolume: regionOf(...area), content: { uri: `data/${name}.b3dm` }, children });
const listOf = (root) => listFiles({ root }, "https://a.example/town/tileset.json", RANGE).map(({ url }) => url);

test("範囲に掛かる、いちばん細かい物だけを選ぶ。よその住所や、知らない置き方は止まる", () => {
  const leaves = [nodeOf("in", [11.9, 11.9, 13, 13]), nodeOf("right", [12.1, 10, 13, 11]), nodeOf("left", [8, 10, 9.9, 11]), nodeOf("below", [10, 12.1, 11, 13])];
  assert.deepEqual(listOf({ ...nodeOf("top", [0, 0, 20, 20], leaves), refine: "REPLACE" }), ["https://a.example/town/data/in.b3dm"]);
  assert.deepEqual(listOf({ ...nodeOf("top", [0, 0, 20, 20], leaves), refine: "ADD" }), ["top", "in"].map((name) => `https://a.example/town/data/${name}.b3dm`));
  const inside = nodeOf("in", [10, 10, 11, 11]);
  for (const broken of [{ ...inside, content: { uri: "https://b.example/in.b3dm" } }, { ...inside, content: { uri: "more.json" } }, { ...inside, transform: [1] }, { ...inside, boundingVolume: { box: [] } }]) assert.throws(() => listOf(broken), /目録に/);
  assert.throws(() => listOf({ ...nodeOf("top", [0, 0, 20, 20], [inside, { ...inside, content: { uri: "more/in.b3dm" } }]), refine: "REPLACE" }), /同じ名/);
});

test("一覧からは、いちばん新しい年度を選ぶ。区の中の区も引ける", () => {
  const model = { city: "大きい市", city_code: "1", type_en: "bldg", lod: "1" }, page = { city_code: "1", gspatialjp_dataset_url: "https://a.example/new" };
  const catalog = { datasets: [{ ...model, year: 2023, url: "old" }, { ...model, year: 2025, url: "new" }, { ...model, year: 2026, lod: "2", url: "fine" }, { ...model, ward: "北区", ward_code: "11", year: 2024, url: "ward" }], citygml: [{ ...page, year: 2023, gspatialjp_dataset_url: "https://a.example/old" }, { ...page, year: 2025 }, { ...page, ward_code: "11", year: 2024 }] };
  const { url, source } = findWard(catalog, "1");
  assert.deepEqual([url, source.name, source.year, source.pageUrl, findWard(catalog, "11").url], ["new", "3D都市モデル（Project PLATEAU）大きい市（2025年度）", 2025, "https://a.example/new", "ward"]);
  assert.throws(() => findWard(catalog, "2"), /建物が無い/);
});

test("落とすのは 1 度だけ。断られたら、やり直さずに止まる。決めた数と重さを超えない", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "town-")), asked = [];
  t.after(() => rmSync(folder, { recursive: true }));
  const open = (most, reply = () => new Response("12345", { headers: { "content-length": "5" } })) => createTaker({ folder, mostFiles: 9, mostBytes: 100, ...most, spaceMs: 0, fetch: async (url) => { asked.push(url); return reply(); } });
  const taker = open({ mostFiles: 2 });
  for (const name of ["a", "a", "b"]) assert.equal(String(await taker.take(name, name)), "12345");
  await assert.rejects(taker.take("c", "c"), /止まる/); assert.deepEqual(asked.splice(0), ["a", "b"]); assert.deepEqual(taker.taken, { count: 2, size: 10 });
  await assert.rejects(open({}, () => new Response("", { status: 429 })).take("d", "d"), /429/);
  await assert.rejects(open({ mostBytes: 4 }).take("e", "e"), /重さ/);
  const nameless = () => new Response(new ReadableStream({ pull(stream) { stream.enqueue(new Uint8Array(40)); } }));   // 重さを名乗らず、終わりも無い
  await assert.rejects(open({}, nameless).take("f", "f"), /途中で止まる/);
  assert.deepEqual([asked, readdirSync(folder).sort()], [["d", "e", "f"], ["a", "b"]]);
});

test("形の所だけを切って取る。全部が送られてきたら、受け取らずに止まる", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "town-")), features = '{"BATCH_LENGTH":3}', table = "x".repeat(500), model = "形の中身";
  t.after(() => rmSync(folder, { recursive: true }));
  const sizes = Buffer.alloc(24), body = Buffer.concat([Buffer.from("b3dm"), sizes, Buffer.from(features + table + model)]), asked = [];
  [1, body.length, features.length, 0, table.length, 0].forEach((value, i) => body.writeUInt32LE(value, 4 + i * 4));
  const open = (reply) => createTaker({ folder, mostFiles: 9, mostBytes: 1000, spaceMs: 0, fetch: async (_url, { headers: { range } }) => { asked.push(range); return reply(...range.match(/\d+/g).map(Number)); } });
  const cut = open((from, to) => new Response(body.subarray(from, to + 1), { status: 206, headers: { "content-range": `bytes ${from}-${to}/${body.length}` } }));
  const taken = await takeModel(cut, { url: "https://a.example/", name: "a" });
  assert.deepEqual([taken.count, String(taken.model), asked.splice(0)], [3, model, ["bytes=0-255", `bytes=${28 + features.length + table.length}-${body.length - 1}`]]);
  let isStopped = false;
  const whole = open(() => new Response(new ReadableStream({ cancel() { isStopped = true; } }), { status: 200 }));
  await assert.rejects(takeModel(whole, { url: "https://a.example/", name: "b" }), /切って送られない/); assert.deepEqual([isStopped, asked.length], [true, 1]);
  await assert.rejects(takeModel(open(() => new Response("x", { status: 206, headers: { "content-range": "bytes 9-9/10" } })), { url: "https://a.example/", name: "c" }), /違う所/);
});

test("地面の差は、橋や堤防の 1 棟では決まらない", () => {
  const flat = Array.from({ length: 40 }, (_, i) => ({ ground: 37 + (i % 2) * 0.5 }));
  assert.equal(slopeOf([...flat, { ground: 60 }]), 0.5); assert.equal(slopeOf([...flat, ...flat.map(({ ground }) => ({ ground: ground + 8 }))]), 8.5); assert.equal(slopeOf([]), 0);
});
