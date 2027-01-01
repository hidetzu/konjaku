// 明治期の低湿地を読む所。返事と画素 → 答えの読み替え。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswer } from "../../../public/domain/answer.js";
import { LAND_COVER, UNKNOWN_COLOR, landCoverAt, visitPixels } from "../../../public/domain/land/land-cover.js";
import { latitude, longitude } from "../../../public/domain/point/geo.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";

const TILE = "https://tiles.example/xyz/swale/16/58217/25812.png", PIXEL = [58217, 25812, 54, 114], POINT = { lon: 139.7967, lat: 35.6553 };
const find = async (reply, rgba, point = POINT) => {
  const asked = [], read = [];
  const { findAt } = createGsiLandCover({
    tilesUrl: "https://tiles.example/xyz",
    readImage: async (url, source) => { assert.equal(source, "landCover"); asked.push(url); return reply; },
    readPixels: (image, area) => { read.push([image, { ...area }]); if (!rgba) throw new Error("画素にできない"); return new Uint8ClampedArray(rgba); },
  });
  return { found: await findAt(point), asked, read };
};
const OK = createAnswer({ value: "絵" }), toUnread = (errorCode, status = null) => createAnswer({ errorCode, evidence: { status } });
const { levee, paddy } = LAND_COVER;
const both = { tile: TILE, pixel: PIXEL };

for (const [name, reply, rgba, state, value, reason, evidence, errorCode = null] of [
  ["ok。面で描かれた区分", OK, [251, 247, 176, 255], "ok", paddy, null, both],
  ["ok。線で描かれた区分は、線だと言う", OK, [144, 73, 11, 255], "ok", levee, null, both],
  ["ok。薄くても、色が在れば読む", OK, [251, 247, 176, 1], "ok", paddy, null, both],
  ["empty。色が無い", OK, [0, 0, 0, 0], "empty", null, "noClass", both],
  ["empty。凡例に無い色は、「色が無い」と分ける", OK, [0, 0, 0, 255], "empty", null, "unknownColor", both],
  ["absent。地図が無い", toUnread("notFound", 404), null, "absent", null, null, { tile: TILE }, "notFound"],
  ["unreachable。読めないわけを、そのまま伝える", toUnread("tooManyRequests", 429), null, "unreachable", null, null, { status: 429 }, "tooManyRequests"],
  ["unreachable。届いた絵を画素にできない", OK, null, "unreachable", null, null, null, "badResponse"],
]) test(`明治期の区分を読む: ${name}`, async () => {
  const { found, asked, read } = await find(reply, rgba);
  assert.equal(found.value, value, "表の区分そのもの");
  assert.deepEqual(found, { state, value, reason, errorCode, source: "landCover", asOf: "meiji", basis: "measured", evidence });
  assert.deepEqual(asked, [TILE]);
  assert.deepEqual(read, reply === OK ? [["絵", { left: PIXEL[2], top: PIXEL[3], size: 1 }]] : []);
});

test("明治期の区分を読む: タイルの端の画素も、その 1 枚の中で読む", async () => {
  const lonOf = (x) => x / 2 ** 16 * 360 - 180;
  for (const [offset, left] of [[0.5 / 256, 0], [255.5 / 256, 255]]) {
    const { found } = await find(OK, [251, 247, 176, 255], { lon: lonOf(58217 + offset), lat: POINT.lat });
    assert.deepEqual(found.evidence.pixel, [58217, 25812, left, PIXEL[3]]);
  }
});

test("範囲で読む: 画素にできない絵は「読めない」。地図が無い枚と分ける", async () => {
  const given = [], at = (x, y) => ({ lon: longitude(x, 16), lat: latitude(y, 16) });
  const { readWithin } = createGsiLandCover({
    tilesUrl: "https://tiles.example/xyz",
    readImage: async (url) => (url === TILE ? OK : toUnread("notFound", 404)),
    readPixels: () => { throw new Error("画素にできない"); },
  });
  await readWithin({ northWest: at(58217.25, 25812.25), southEast: at(58217.75, 25813.75) }, { onMap: ({ state, errorCode, value }) => given.push([state, errorCode, value]) });
  assert.deepEqual(given.sort(), [["absent", "notFound", null], ["unreachable", "badResponse", null]]);
});

test("範囲で読む: 同じ 1 枚は、画素を 1 回だけ読み、同じ区分の地図を渡す", async () => {
  const found = createAnswer({ value: {} }), at = (part) => ({ lon: longitude(58214 + part, 16), lat: latitude(25809 + part, 16) }), given = [];
  let readCount = 0;
  const { readWithin } = createGsiLandCover({ tilesUrl: "https://tiles.example/xyz", readImage: async () => found, readPixels: () => { readCount++; return new Uint8ClampedArray(262144); } });
  for (let i = 0; i < 2; i++) await readWithin({ northWest: at(.25), southEast: at(.75) }, { onMap: ({ value }) => given.push(value.map) });
  assert.deepEqual([readCount, given.length, given[0] === given[1]], [1, 2, true]);
});

test("範囲で読む: 絵の画素と、区分の並びが合う", async () => {
  const COLORS = { [3 + 2 * 256]: [251, 247, 176, 255], [255 + 255 * 256]: [144, 73, 11, 255], [256]: [0, 0, 0, 255] }, given = [], at = (part) => ({ lon: longitude(58217 + part, 16), lat: latitude(25812 + part, 16) });
  const picture = {}, { readWithin } = createGsiLandCover({ tilesUrl: "https://tiles.example/xyz", readImage: async () => createAnswer({ value: picture }), readPixels: () => new Uint8ClampedArray(Array.from({ length: 65536 }, (_, i) => COLORS[i] ?? [0, 0, 0, 0]).flat()) });
  await readWithin({ northWest: at(.25), southEast: at(.75) }, { onMap: ({ value }) => given.push(value) });
  const [{ image, map, bounds }] = given;
  assert.equal(image, picture);
  const drawn = []; visitPixels(map, () => true, (left, top) => drawn.push([left, top, landCoverAt(map, { left, top })]));
  assert.deepEqual([map.width, map.height, drawn, landCoverAt(map, { left: 0, top: 1 })], [256, 256, [[3, 2, paddy], [255, 255, levee]], UNKNOWN_COLOR]);
  for (const [actual, expected] of [[bounds.northWest, at(0)], [bounds.southEast, at(1)]]) assert.ok(Math.abs(actual.lon - expected.lon) < 1e-9 && Math.abs(actual.lat - expected.lat) < 1e-9);
});
