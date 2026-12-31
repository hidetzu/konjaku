// 外から読むリポジトリの約束を、本物（保存した返事を読む）と、画面の検査が使う作り物の両方に、同じ字で当てる。
//   作り物だけが約束からずれると、画面の検査は、本物では起きない形を見て緑になる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createReadGround } from "../../../public/infra/land/ground.js";
import { createGsiElevation } from "../../../public/infra/land/gsi-elevation.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";
import { createGsiLandform } from "../../../public/infra/land/gsi-landform.js";
import { createReadMonuments } from "../../../public/infra/nearby/monuments.js";
import { createReadWalks } from "../../../public/infra/nearby/walks.js";
import { createGsiPhotos } from "../../../public/infra/past/gsi-photos.js";
import { createGsiAddressSearch } from "../../../public/infra/place/gsi-address-search.js";
import { createFakeAddresses, createFakeElevation, createFakeGround, createFakeLandCovers, createFakeLandforms, createFakeList, createFakePhotos } from "../../render/fake/repositories.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../../render/fake/land.mjs";
import { createReplies } from "../../render/fake/replies.mjs";
import { readOutsideWith } from "../lib.mjs";

const TABLE = JSON.parse(readFileSync(new URL("../../../public/data/landform.json", import.meta.url), "utf8"));
const POINT = { lon: 139.7967, lat: 35.6553 }, AT = "35.6553,139.7967", ERA = "1961", PADDY = [251, 247, 176];
const NEAR = { northWest: { lon: 139.794, lat: 35.657 }, southEast: { lon: 139.799, lat: 35.653 } };
const plain = (value) => JSON.parse(JSON.stringify(value));

// 紙と絵。塗った色を画素で返す
const createCanvas = () => ({ getContext: () => ({ fillRect() {}, putImageData() {} }) });
globalThis.document = { createElement: createCanvas };
globalThis.ImageData = class {};
const openReal = (respond) => {
  const readOutside = readOutsideWith(async (url) => (url === "./data/landform.json" ? new Response(JSON.stringify(TABLE)) : respond(url)));
  const readImage = (url, source) => readOutside(url, { source, as: "json", parse: (color) => color, isNotFound: ({ status }) => status === 404 });
  const readPixels = (color, { size }) => Array.from({ length: size * size }, (_, i) => (color === "むら" ? [i % 200, 90, 90, 255] : color)).flat();
  const images = { tilesUrl: "https://cyberjapandata.gsi.go.jp/xyz", readImage, readPixels };
  return { landforms: createGsiLandform({ readOutside }), landCovers: createGsiLandCover(images), photos: createGsiPhotos(images), elevation: createGsiElevation({ tilesUrl: images.tilesUrl, readOutside }), readGround: createReadGround({ readOutside }), addresses: createGsiAddressSearch({ readOutside }),
    monuments: createReadMonuments({ readOutside }), walks: createReadWalks({ readOutside }) };
};
const openFake = (land) => {
  globalThis.fakeLand = { places: createPlace("ここ", AT, land), monuments: land.list, walks: land.list, addresses: { "深川": land.list } };
  return { landforms: createFakeLandforms(TABLE), landCovers: createFakeLandCovers(createCanvas), photos: createFakePhotos(), elevation: createFakeElevation(), readGround: createFakeGround(), addresses: createFakeAddresses(), monuments: createFakeList("monuments"), walks: createFakeList("walks") };
};
const reply = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const EVERYWHERE = { type: "Polygon", coordinates: [[[139, 36], [140, 36], [140, 35], [139, 35], [139, 36]]] };
const facesOf = (code) => reply({ features: [{ type: "Feature", properties: { code }, geometry: EVERYWHERE }] });
const both = (respond, land) => [["本物", openReal(respond)], ["作り物", openFake(land)]];

// 取れないときの答えは、どの口も同じ
const GONE = [["無い", reply({}, 404), "absent", "absent", "notFound"], ["断られた", reply({}, 403), { error: "refused" }, "unreachable", "refused"], ["混んでいる", reply({}, 429), { error: "tooManyRequests" }, "unreachable", "tooManyRequests"],
  ["こわれている", reply({}, 500), { error: "serverError" }, "unreachable", "serverError"], ["つながらない", () => { throw new TypeError("cut"); }, { error: "noConnection" }, "unreachable", "noConnection"],
  ["時間切れ", () => { throw Object.assign(new Error("late"), { name: "TimeoutError" }); }, { error: "timeout" }, "unreachable", "timeout"],
  ["読めない中身", () => new Response("<html>"), { error: "badResponse" }, "unreachable", "badResponse"]];
const collect = async (read) => { const maps = [], result = await read((map) => maps.push(map)); return { maps, result }; };
const NEVER = new AbortController().signal;
for (const [name, respond, given, state, errorCode] of GONE) {
  const landWithout = { landform: given, coarseLandform: given, artificialLandform: given, landCover: given, photos: given, elevation: given, soil: given, forecast: given };
  test(`${name}: 点でも、範囲でも、${state} と ${errorCode} を返す`, async () => {
    for (const [who, { landforms, landCovers, photos, elevation, readGround }] of both(respond, landWithout)) {
      const found = { "詳しい地図": await landforms.findAt(POINT, "detailed"), "広い地図": await landforms.findAt(POINT, "coarse"), "盛土": await landforms.findAt(POINT, "artificial"),
        "明治期": await landCovers.findAt(POINT), "写真": await photos.findAt(POINT, ERA), "まわり": (await landforms.readAround(POINT)).here };
      for (const [part, answer] of Object.entries(found)) assert.deepEqual([answer.state, answer.errorCode, answer.value, answer.reason], [state, errorCode, null, null], `${who}・${part}`);
      for (const [part, answer] of Object.entries(found)) if (state === "unreachable") assert.deepEqual(Object.keys(answer.evidence), ["status"], `${who}・${part}`);
      // 地盤の「無い」は、印の付いた 404 だけ。下で見る
      const more = { "標高": await elevation.findAt(POINT), ...(state === "unreachable" && await readGround(POINT)) };
      for (const [part, answer] of Object.entries(more)) assert.deepEqual([answer.state, answer.errorCode, answer.value], [state, errorCode, null], `${who}・${part}`);
      if (state === "absent") assert.deepEqual(Object.keys(found["明治期"].evidence), ["tile"], who);
      for (const [part, read] of [["地形", (onMap) => landforms.readWithin(NEAR, "detailed", { signal: NEVER, onMap })], ["明治期", (onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap })]]) {
        const { maps, result } = await collect(read);
        assert.deepEqual(result, { state: "ok", errorCode: null }, `${who}・${part}`);
        assert.ok(maps.length && maps.every((map) => map.state === state && map.errorCode === errorCode), `${who}・${part}`);
      }
    }
  });
}

test("地形: 読めた・区分が付いていない・表に無い番号。わけと記録の形も同じ", async () => {
  for (const [code, given, state, reason, value, kept] of [["10301", 10301, "ok", null, { key: "terrace", displayKey: "terrace" }, "10301"], ["", { empty: "noClass" }, "empty", "noClass", null, null], ["99999", 99999, "empty", "unknownCode", null, "99999"]]) {
    for (const [who, { landforms }] of both(facesOf(code), { landform: given })) {
      const answer = await landforms.findAt(POINT, "detailed");
      assert.deepEqual([answer.state, answer.reason, answer.value, answer.source, answer.errorCode], [state, reason, value, "landform", null], `${who}・${code}`);
      assert.deepEqual([typeof answer.evidence.tile, answer.evidence.zoom, answer.evidence.code], ["string", 16, kept], `${who}・${code}`);
    }
  }
});

test("地形: 成り立ちの文は、配っている表のまま", async () => {
  const [real, fake] = await Promise.all(both(facesOf("10301"), { landform: 10301 }).map(([, { landforms }]) => landforms.readOrigin({ key: "terrace" })));
  assert.ok(real.why); assert.deepEqual(fake, real);
});

test("地形の範囲: 枚の範囲と順、面の形、まわりの 9 枚が同じ", async () => {
  const seen = [];
  for (const [, { landforms }] of both(facesOf("10301"), { landform: 10301 })) {
    const { maps } = await collect((onMap) => landforms.readWithin(NEAR, "detailed", { signal: NEVER, onMap })), around = await landforms.readAround(POINT);
    assert.equal(around.here, around.maps[4]);
    const shapeOf = (map) => ({ bounds: map.value.bounds, faces: map.value.faces.map(({ landform, unknownCode, shape }) => [landform, unknownCode, shape.type]) });
    seen.push(plain({ within: maps.map(shapeOf), around: around.maps.map(shapeOf), bounds: around.bounds }));
  }
  assert.ok(seen[0].within.length > 1); assert.equal(seen[0].around.length, 9);
  assert.deepEqual(seen[1], seen[0]);
});

test("明治期: 読めた・色が無い・凡例に無い色。1 枚の番号も同じ", async () => {
  for (const [color, given, state, reason, key, number] of [[[...PADDY, 255], PADDY, "ok", null, "paddy", 7], [[0, 0, 0, 0], { empty: "noClass" }, "empty", "noClass", undefined, 0], [[255, 0, 0, 255], [255, 0, 0], "empty", "unknownColor", undefined, 255]]) {
    const bounds = [];
    for (const [who, { landCovers }] of both(reply(color), { landCover: given })) {
      const answer = await landCovers.findAt(POINT), { maps } = await collect((onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap }));
      assert.deepEqual([answer.state, answer.reason, answer.value?.key, answer.source, answer.asOf], [state, reason, key, "landCover", "meiji"], `${who}・${color}`);
      assert.deepEqual([typeof answer.evidence.tile, answer.evidence.pixel.length], ["string", 4], who);
      assert.ok(maps.every(({ state, value }) => state === "ok" && value.image && value.classes.length === 256 * 256 && value.classes.every((x) => x === number)), `${who}・${color}`);
      bounds.push(plain(maps.map(({ value }) => value.bounds)).sort((a, b) => a.northWest.lon - b.northWest.lon || a.northWest.lat - b.northWest.lat));   // 渡す順は、約束に無い
    }
    assert.deepEqual(bounds[1], bounds[0]);
  }
});

test("写真: 写っている・白紙。住所は、組み立てられる形", async () => {
  for (const [image, given, state, reason] of [["むら", "ok", "ok", null], [[255, 255, 255, 255], { empty: "blank" }, "empty", "blank"]]) for (const [who, { photos }] of both(reply(image), { photos: given })) {
    const { value, evidence, ...answer } = await photos.findAt(POINT, ERA);
    assert.deepEqual([answer.state, answer.reason, answer.source, evidence.zoom], [state, reason, "photos", 16], who);
    if (state === "ok") assert.ok(evidence.tile.startsWith(`${value.baseUrl}/${value.zoom}/`) && evidence.tile.endsWith(`.${value.ext}`), who);
  }
});

test("範囲で読む口: 止めたら、もう渡さない", async () => {
  for (const [who, { landforms, landCovers }] of both((url) => (url.includes("swale") ? reply([...PADDY, 255]) : facesOf("10301"))(), { landform: 10301, landCover: PADDY })) {
    for (const read of [(options) => landforms.readWithin(NEAR, "detailed", options), (options) => landCovers.readWithin(NEAR, options)]) {
      const stop = new AbortController(); let told = 0;
      await read({ signal: stop.signal, onMap: () => { told++; stop.abort(); } });
      assert.equal(told, 1, who);
    }
  }
});

test("碑・散歩道・住所: 読めたときの形と、読めないとき", async () => {
  const readData = (path) => JSON.parse(readFileSync(new URL(`../../../public/data/${path}`, import.meta.url), "utf8")), feature = { properties: { title: "東京都江東区深川" }, geometry: { coordinates: [139.8, 35.67] } };
  const real = openReal((url) => reply(url.includes("monument") ? readData("monument/all.json") : url.includes("walk") ? readData("walk.json") : [feature])());
  const list = { monuments: (await real.monuments()).value.slice(0, 2), walks: (await real.walks()).value, "深川": [{ title: "東京都江東区深川", type: "address", cityCode: "", point: { lon: 139.8, lat: 35.67 } }] };
  openFake({}); globalThis.fakeLand = { places: [], ...list, addresses: { "深川": list["深川"], "まぼろし": [] } };
  assert.deepEqual(plain(await createFakeList("monuments")()), { ...plain(await real.monuments()), value: plain(list.monuments) }); assert.deepEqual(plain(await createFakeList("walks")()), plain(await real.walks()));
  assert.deepEqual(plain(await createFakeAddresses().searchAddress("深川")), plain(await real.addresses.searchAddress("深川")));
  assert.deepEqual(plain(await createFakeAddresses().searchAddress("まぼろし")), plain(await openReal(reply([])).addresses.searchAddress("まぼろし")));
  for (const [who, { monuments, walks, addresses }] of both(reply({}, 500), { list: { error: "serverError" } })) for (const answer of [await monuments(), await walks(), await addresses.searchAddress("深川")])
    assert.deepEqual([answer.state, answer.errorCode], ["unreachable", "serverError"], who);
});

test("作り物: 書いていない土地・欄・値を頼まれたら、「無い」と言わず、わけを知らせて落ちる", async () => {
  const told = []; globalThis.reportError = (error) => told.push(error.message);
  try {
    const { landforms, landCovers, photos, addresses } = openFake({ landform: 10301, photos: "はい" }), far = { lon: 135, lat: 35 };
    for (const [read, why] of [[() => landforms.findAt(far, "detailed"), "35,135 の土地を書いていない"], [() => landCovers.findAt(POINT), "ここ の landCover を書いていない"], [() => photos.findAt(POINT, ERA), "知らない値"],
      [() => addresses.searchAddress("まぼろし"), "住所検索 の まぼろし を書いていない"], [() => landforms.readWithin({ northWest: { lon: 135, lat: 35.01 }, southEast: { lon: 135.01, lat: 35 } }, "detailed", { onMap() {} }), "の土地を書いていない"]]) {
      await assert.rejects(read(), (error) => error.message.includes(why)); assert.ok(told.pop().includes(why));
    }
  } finally { delete globalThis.reportError; }
});

// 届き方は、土地の書き方とは別に書く。画面の代わりに、口を受け取るだけの物を渡す
test("作り物の届き方: 止めて放す・途中から読めない・1 回目だけ読めない・逆の順", async () => {
  const names = ["askDelivery", "waitRelease"], page = { exposeFunction: async (name, run) => { globalThis[name] = run; }, addInitScript: async () => {}, on() {} };
  const open = async () => ({ ...openFake({ landform: 10301, landCover: PADDY, photos: "ok" }), replies: await createReplies(page) }), tick = () => new Promise((done) => setTimeout(done, 5));
  const errorsOf = ({ maps }) => maps.map(({ errorCode }) => errorCode);
  try {
    { const { photos, landCovers, replies } = await open(), held = replies.hold("photos"); let answer = null;
      const reading = photos.findAt(POINT, ERA).then((given) => { answer = given; });
      assert.equal((await landCovers.findAt(POINT)).state, "ok", "止めていない口は、すぐ返る");
      await tick(); assert.equal(answer, null, "止めたのに返った");
      held.release(); await reading; assert.equal(answer.state, "ok"); }
    { const { landCovers, replies } = await open(), held = replies.hold("landCover.readWithin", { after: 1 }), maps = [];
      const reading = landCovers.readWithin(NEAR, { signal: NEVER, onMap: (map) => maps.push(map) });
      await tick(); assert.equal(maps.length, 1, "1 枚届いた所で止まる");
      held.release(); await reading; assert.ok(maps.length > 1); }
    { const { landCovers, replies } = await open(); replies.breakAfter("landCover.readWithin", 1, "timeout");
      const errors = errorsOf(await collect((onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap })));
      assert.ok(errors.length > 1); assert.deepEqual(errors, errors.map((_, i) => (i < 1 ? null : "timeout"))); }
    { const { photos, replies } = await open(); replies.failOnce("photos", "serverError");
      assert.deepEqual([(await photos.findAt(POINT, ERA)).errorCode, (await photos.findAt(POINT, "1974")).errorCode, (await photos.findAt(POINT, ERA)).errorCode], ["serverError", "serverError", null], "同じ頼みの 1 回目だけ"); }
    { const { landCovers, replies } = await open(), read = (onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap }), boundsOf = ({ maps }) => plain(maps.map(({ value }) => value.bounds));
      const before = boundsOf(await collect(read)); replies.reverse("landCover.readWithin");
      assert.deepEqual(boundsOf(await collect(read)), before.toReversed()); }
  } finally { for (const name of names) delete globalThis[name]; }
});

// ---- 保存した本物の返事 ----
// 散歩道の検査のために控えた、国土地理院の 2 か所のタイル。それを本物に読ませ、同じ土地を手で書いた作り物と、答えを丸ごと比べる
const SAVED = new URL("../../fixtures/walk/", import.meta.url), savedFiles = JSON.parse(readFileSync(new URL("_meta.json", SAVED), "utf8")).files;
// 絵を、画素の色の並びにする。控えた絵は、256 四方・1 画素 4 バイト・重ね書き無し
const toColors = (png) => {
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25], png[28]], [256, 256, 8, 6, 0]);
  const parts = [], WIDE = 256 * 4, colors = new Uint8Array(256 * WIDE);
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const lines = inflateSync(Buffer.concat(parts));
  const guess = (left, up, corner) => { const near = [left, up, corner], sum = left + up - corner, gaps = near.map((x) => Math.abs(sum - x)); return near[gaps.indexOf(Math.min(...gaps))]; };
  for (let y = 0; y < 256; y++) for (let x = 0; x < WIDE; x++) {
    const at = y * WIDE + x, left = x < 4 ? 0 : colors[at - 4], up = y ? colors[at - WIDE] : 0, corner = x < 4 || !y ? 0 : colors[at - WIDE - 4];
    colors[at] = lines[y * (WIDE + 1) + 1 + x] + [0, left, up, (left + up) >> 1, guess(left, up, corner)][lines[y * (WIDE + 1)]];
  }
  return colors;
};
const openSaved = () => {
  const load = (url) => { assert.ok(savedFiles[url], `控えに無い: ${url}`); return readFileSync(new URL(savedFiles[url], SAVED)); };
  const readOutside = readOutsideWith(async (url) => new Response(url === "./data/landform.json" ? JSON.stringify(TABLE) : load(url)));
  const readImage = (url, source) => readOutside(url, { source, as: "blob", parse: async (blob) => toColors(Buffer.from(await blob.arrayBuffer())) });
  return { landforms: createGsiLandform({ readOutside }), landCovers: createGsiLandCover({ tilesUrl: "https://cyberjapandata.gsi.go.jp/xyz", readImage, readPixels: (colors, { left, top, size }) => (size === 256 ? colors : colors.subarray((top * 256 + left) * 4)) }) };
};
const SAVED_PLACES = [
  ["旧安田庭園", "35.69857,139.79369", { landform: 5010301, artificialLandform: 11014, landCover: { empty: "noClass" } }],
  ["旧安田庭園の池", "35.69847,139.79369", { landform: 5010201, artificialLandform: { empty: "noClass" }, landCover: LAND_COVER.openWater }],
  ["兼六園", "36.56281,136.66322", { landform: 10314, artificialLandform: { empty: "noClass" }, landCover: { empty: "noClass" } }],
  ["兼六園の池", "36.56281,136.66302", { landform: 10903, artificialLandform: { empty: "noClass" }, landCover: { empty: "noClass" } }],
];
for (const [name, at, land] of SAVED_PLACES) test(`保存した本物の返事と、手で書いた作り物の答えが同じ: ${name}`, async () => {
  const [lat, lon] = at.split(",").map(Number), answers = [], { landforms, landCovers } = openFake(land);
  globalThis.fakeLand.places = createPlace(name, at, land);
  for (const real of [openSaved(), { landforms, landCovers }]) {
    const found = [await real.landforms.findAt({ lon, lat }, "detailed"), await real.landforms.findAt({ lon, lat }, "artificial"), await real.landCovers.findAt({ lon, lat })];
    // 読んだ住所は、作り物では偽の名。枚の番号より後ろだけを比べる
    answers.push(plain(found).map((answer) => ({ ...answer, evidence: { ...answer.evidence, tile: answer.evidence.tile.split("/").slice(-3).join("/") } })));
  }
  assert.deepEqual(answers[1], answers[0]);
});

test("作り物の土地に書く番号と色が、本物の表に在る", async () => {
  for (const [name, code] of Object.entries(LANDFORM)) assert.ok(TABLE.codes[code], name);
  for (const [name, color] of Object.entries(LAND_COVER)) assert.equal((await openReal(reply([...color, 255])).landCovers.findAt(POINT)).value?.key, name);
});

test("標高と地盤: 読めたときの形と、測っていない所", async () => {
  const elevationOf = (cell) => () => new Response(Array(256).fill(Array(256).fill(cell).join(",")).join("\n"));
  for (const [cell, given, state, reason] of [["3.2", 3.2, "ok", null], ["e", { empty: "noValue" }, "empty", "noValue"]]) for (const [who, { elevation }] of both(elevationOf(cell), { elevation: given })) {
    const answer = await elevation.findAt(POINT);
    assert.deepEqual([answer.state, answer.value, answer.reason, answer.source], [state, state === "ok" ? 3.2 : null, reason, "elevation"], who);
    if (state === "ok") assert.deepEqual([typeof answer.evidence.tile, answer.evidence.pixel.length, answer.evidence.raw, answer.evidence.meshMeters], ["string", 4, "3.2", 5], who);
  }
  const PERCENTS = [["T30_I45_PS", .9], ["T30_I50_PS", .7], ["T30_I55_PS", .3], ["T30_I60_PS", .05]];
  const soil = { microLandform: "埋立地", amplification: 2.1, AVS30: 180 }, forecast = PERCENTS.map(([key, probability]) => ({ key, probability }));
  const [real, fake] = await Promise.all(both(reply({ features: [{ properties: { JNAME: "埋立地", ARV: "2.1", AVS: "180", ...Object.fromEntries(PERCENTS) } }] }), { soil, forecast }).map(([, { readGround }]) => readGround(POINT)));
  assert.equal(real.soil.state, "ok"); assert.deepEqual(plain(fake), plain(real));
  for (const [who, { readGround }] of both(reply({ error: { code: "NOT_FOUND" } }, 404), { soil: "absent", forecast: "absent" })) for (const answer of Object.values(await readGround(POINT))) assert.deepEqual([answer.state, answer.errorCode], ["absent", "notFound"], who);
});
