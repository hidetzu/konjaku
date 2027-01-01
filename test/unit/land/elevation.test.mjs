// 土地の高さ。段に分ける計算と、絵の地図の画素を高さに直す所。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { combineHeightStates, toHeightLevels } from "../../../public/domain/land/elevation.js";
import { latitude, longitude } from "../../../public/domain/point/geo.js";
import { createGsiElevation } from "../../../public/infra/land/gsi-elevation.js";

const BOUNDARIES = [10, 15, 20, 25, 30, 40, 50], levelsOf = (heights, boundaries = BOUNDARIES) => [...toHeightLevels(heights, boundaries)];

test("段: 境ちょうどは上の段。海より低い所はいちばん低い段、値の無い所は 0", () => {
  assert.deepEqual(levelsOf([NaN, -3, -0.01, 0, 9.99, 10, 14.99, 15, 20, 25, 30, 40, 49.99, 50, 3776]), [0, 1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 7, 7, 8, 8]);
});

test("段: 境が無ければ全部 1 段。境の数だけ増え、渡した物は変えない", () => {
  const heights = Object.freeze([NaN, -5, 0, 5]);
  assert.deepEqual([levelsOf(heights, []), levelsOf(heights, Object.freeze([0])), levelsOf([], BOUNDARIES)], [[0, 1, 1, 1], [0, 1, 2, 2], []]);
});

test("見せてよいか: 1 枚でも読めなければ見せない。次に、まだの枚。無い枚が混じるだけなら見せる", () => {
  for (const [states, expected] of [[["ok", "pending", "unreachable"], "unreachable"], [["ok", "pending", "absent"], "pending"], [["absent", "ok"], "ok"], [["absent", "absent"], "absent"], [[], "absent"]])
    assert.equal(combineHeightStates(states), expected, states.join());
});

const at = (x, y, zoom) => ({ lon: longitude(x, zoom), lat: latitude(y, zoom) }), TILES = "https://tiles.example/xyz";
// 1 枚に、色を左上から並べる。残りは値の無い色
const read = async ({ colors = [], reply = () => createAnswer({ value: "絵" }), readPixels, zoom = 14, tiles = [100.25, 200.25, 100.75, 200.75], signal }) => {
  const asked = [], maps = [], [west, north, east, south] = tiles, readZoom = Math.min(zoom, 14);
  const pixels = new Uint8ClampedArray(256 * 256 * 4); for (let i = 0; i < 256 * 256; i++) pixels.set(colors[i] ?? [128, 0, 0, 255], i * 4);
  const { readWithin } = createGsiElevation({ tilesUrl: TILES, readOutside: () => { throw new Error("字の地図を頼んだ"); },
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
  assert.deepEqual(levelsOf(heights.slice(0, 6001)), numbers.map((number) => BOUNDARIES.filter((boundary) => number * .01 >= boundary).length + 1));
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
