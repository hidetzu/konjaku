// 国土地理院の標高タイルを、範囲で読む口。頼む枚と、絵の画素を高さに直す所。1 点で読む口は、ほかの取得先と一緒に見ている。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { toHeightLevels } from "../../../public/domain/land/elevation.js";
import { latitude, longitude } from "../../../public/domain/point/geo.js";
import { createGsiElevation } from "../../../public/infra/land/gsi-elevation.js";
import { readOutsideWith } from "../lib.mjs";

const BOUNDARIES = [10, 15, 20, 25, 30, 40, 50];
const at = (x, y, zoom) => ({ lon: longitude(x, zoom), lat: latitude(y, zoom) }), TILES = "https://cyberjapandata.gsi.go.jp/xyz";
// 1 枚に、色を左上から並べる。残りは値の無い色
const read = async ({ colors = [], reply = () => createAnswer({ value: "絵" }), readPixels, zoom = 14, tiles = [100.25, 200.25, 100.75, 200.75], signal }) => {
  const asked = [], maps = [], [west, north, east, south] = tiles, readZoom = Math.min(zoom, 14);
  const pixels = new Uint8ClampedArray(256 * 256 * 4); for (let i = 0; i < 256 * 256; i++) pixels.set(colors[i] ?? [128, 0, 0, 255], i * 4);
  const { readWithin } = createGsiElevation({ readOutside: () => { throw new Error("字の地図を頼んだ"); },
    readImage: async (url, source) => { assert.equal(source, "elevation"); asked.push(url); return reply(url); }, readPixels: readPixels ?? (() => pixels) });
  const result = await readWithin({ northWest: at(west, north, readZoom), southEast: at(east, south, readZoom) }, { zoom, signal, onMap: (map) => maps.push(map) });
  return { asked, maps, result };
};

test("画素 → 高さ: 0.01m 単位。半分より大きい数は海より低い。値の無い色と、透明な所は NaN", async () => {
  const { maps: [{ value: { heights } }] } = await read({ colors: [[0, 0, 0, 255], [0, 0, 1, 255], [0, 3, 232, 255], [5, 194, 244, 255], [127, 255, 255, 255], [128, 0, 0, 255], [128, 0, 1, 255], [255, 255, 255, 255], [0, 3, 232, 0], [0, 3, 232, 1]] });
  assert.deepEqual([...heights.slice(0, 10)], [0, .01, 10, 3775.88, 83886.07, NaN, -83886.07, -.01, NaN, 10].map(Math.fround));
});

// 前に画面が画素から段を決めていた式。段の境が 1 つもずれないことを、境のまわりの全部の数で見る
test("画素 → 段: 0m から 60m までの全部の値で、小数のまま比べた段と同じ", async () => {
  const numbers = Array.from({ length: 6001 }, (_, i) => i), { maps: [{ value: { heights } }] } = await read({ colors: numbers.map((number) => [0, number >> 8, number & 255, 255]) });
  assert.deepEqual([...toHeightLevels(heights.slice(0, 6001), BOUNDARIES)], numbers.map((number) => BOUNDARIES.filter((boundary) => number * .01 >= boundary).length + 1));
});

test("頼む枚: 掛かる枚だけを 1 回ずつ。14 より細かい段では、14 の地図を読む", async () => {
  const urls = (zoom, ...tiles) => tiles.map((tile) => `${TILES}/dem_png/${zoom}/${tile}.png`);
  assert.deepEqual((await read({ tiles: [100.5, 200.5, 101.5, 201.5] })).asked, urls(14, "100/200", "100/201", "101/200", "101/201"));
  for (const [zoom, readZoom] of [[16, 14], [15, 14], [14, 14], [9, 9]]) assert.deepEqual((await read({ zoom })).asked, urls(readZoom, "100/200"), String(zoom));
});

test("読めない枚・無い枚・画素にできない枚を分ける。ほかの枚は届く", async () => {
  const replies = { "100/200": createAnswer({ errorCode: "serverError" }), "100/201": createAnswer({ errorCode: "notFound" }) };
  const { maps, result } = await read({ tiles: [100.5, 200.5, 101.5, 201.5], reply: (url) => replies[url.match(/(\d+\/\d+)\.png/)[1]] ?? createAnswer({ value: url }), readPixels: (url) => { if (url.includes("101/200")) throw new Error("画素にできない"); return new Uint8ClampedArray(256 * 256 * 4); } });
  assert.deepEqual(maps.map(({ state, errorCode }) => `${state} ${errorCode}`).sort(), ["absent notFound", "ok null", "unreachable badResponse", "unreachable serverError"]);
  assert.deepEqual(result, { state: "ok", errorCode: null });
});

test("止めてあれば、頼まない", async () => {
  const { asked, maps } = await read({ signal: AbortSignal.abort() });
  assert.deepEqual([asked, maps], [[], []]);
});

// ほかの見かたから「近く」へ戻ると、画面は同じ範囲をもう一度頼む。外へは出ない
test("同じ範囲をもう一度読んでも、外へ頼むのは 1 枚に 1 回。「無い」も覚え、読めなかった枚だけ頼み直す", async () => {
  const asked = [], replies = { "100/201": 404, "101/200": 500 };
  const readOutside = readOutsideWith(async (url) => { asked.push(url.match(/(\d+\/\d+)\.png/)[1]); return new Response("{}", { status: replies[asked.at(-1)] ?? 200 }); });
  const { readWithin } = createGsiElevation({ readOutside, readImage: (url, source) => readOutside(url, { source, isNotFound: ({ status }) => status === 404 }), readPixels: () => new Uint8ClampedArray(256 * 256 * 4) });
  const readAgain = () => readWithin({ northWest: at(100.5, 200.5, 14), southEast: at(101.5, 201.5, 14) }, { zoom: 14, onMap() {} });
  await readAgain();
  assert.deepEqual(asked.splice(0).sort(), ["100/200", "100/201", "101/200", "101/201"]);
  await readAgain();
  assert.deepEqual(asked, ["101/200"]);
});

// 1 枚の字の地図。左上の 1 行に、渡した値を並べる
const textMap = (...cells) => [[...cells, ...Array(256 - cells.length).fill("e")].join(","), ...Array(255).fill(Array(256).fill("e").join(","))].join("\n");
test("線に沿って読む: 渡した順に答える。5m おきの地図だけを、1 枚に 1 回頼み、10m おきの地図へは替えない", async () => {
  const asked = [], maps = { "100/200": [200, textMap("3.25", "-1.84", "e", "")], "101/200": [404, ""], "102/200": [500, ""], "103/200": [200, "<html>"] };
  const readOutside = readOutsideWith(async (url) => { asked.push(url); const [status, body] = maps[url.match(/(\d+\/\d+)\.txt/)[1]]; return new Response(body, { status }); });
  const { findAlong } = createGsiElevation({ readOutside }), cell = (x, i) => at(x + (i + .5) / 256, 200 + .5 / 256, 15);
  const found = await findAlong([cell(101, 0), cell(100, 1), cell(100, 0), cell(100, 2), cell(100, 3), cell(102, 0), cell(103, 0), cell(101, 9)]);
  assert.deepEqual(found.map(({ state, value, reason, errorCode }) => [state, value ?? reason ?? errorCode]), [["absent", "notFound"], ["ok", -1.84], ["ok", 3.25], ["empty", "noValue"],
    ["unreachable", "badResponse"], ["unreachable", "serverError"], ["unreachable", "badResponse"], ["absent", "notFound"]]);
  assert.deepEqual(asked.sort(), ["100", "101", "102", "103"].map((x) => `${TILES}/dem5a/15/${x}/200.txt`));
});
