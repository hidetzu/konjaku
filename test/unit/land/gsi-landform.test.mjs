// 国土地理院の地形分類を読む所（public/source/land/gsi-landform.js）。返事 → 答えの読み替えと、同じ物を 2 回読まないこと。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuGsiLandform } = loadScript(["domain/point.js", "domain/displacement.js", "geo.js", "domain/answer.js", "domain/land/landform-keys.js",
  "domain/land/display-keys.js", "domain/land/landform-table.js", "source/land/gsi-landform.js"], { AbortSignal });
const POINT = { lon: 139.7967, lat: 35.6553 };
const square = (west, east) => ({ type: "Polygon", coordinates: [[[west, 35], [east, 35], [east, 36], [west, 36], [west, 35]]] });
const face = (code, geometry = square(139, 140)) => ({ properties: { code }, geometry });
const reply = (...features) => ({ status: 200, ok: true, json: async () => ({ features }) });
const TABLE = { state: "ok", data: { codes: { 10904: "旧水部", 11: "山地" } } };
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

test("同じ 1 枚は、同時に頼んでも、生のタイルを読む口から頼んでも 1 回だけ。404 も覚え、読めなかったことだけ忘れる", async () => {
  for (const [first, count] of [[reply(face(11)), 1], [{ status: 404, ok: false }, 1], [{ status: 500, ok: false }, 2]]) {
    const { landforms, tiles, statics } = setUp({ tile: (n) => (n === 1 ? first : reply(face(11))) }), { NAT, FINE, tile } = landforms.landformTiles;
    await Promise.all([landforms.findAt(POINT, "detailed"), landforms.findAt(POINT, "detailed"), tile(NAT, FINE, 58217, 25812)]);
    assert.equal(tiles.length, 1);
    await landforms.findAt(POINT, "detailed");
    assert.deepEqual([tiles.length, statics.length], [count, 1]);
  }
});
