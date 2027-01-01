// 外から読むリポジトリの約束を、本物（保存した返事を読む）と、画面の検査が使う作り物の両方に、同じ字で当てる。
//   作り物だけが約束からずれると、画面の検査は、本物では起きない形を見て緑になる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { landCoverAt } from "../../../public/domain/land/land-cover.js";
import { createGround } from "../../../public/infra/land/ground.js";
import { createGsiElevation } from "../../../public/infra/land/gsi-elevation.js";
import { createGsiLandCover } from "../../../public/infra/land/gsi-land-cover.js";
import { createGsiLandform } from "../../../public/infra/land/gsi-landform.js";
import { createMonuments } from "../../../public/infra/nearby/monuments.js";
import { createWalks } from "../../../public/infra/nearby/walks.js";
import { createGsiPhotoImages, createGsiPhotos } from "../../../public/infra/past/gsi-photos.js";
import { createGsiAddressSearch } from "../../../public/infra/place/gsi-address-search.js";
import { KEY, openSavedPlaces } from "../../../public/infra/saved/saved-places.js";
import { createFakeAddresses, createFakeElevation, createFakeGround, createFakeLandCovers, createFakeLandforms, createFakeList, createFakePhotos, createFakeSavedPlaces } from "../../render/fake/repositories.mjs";
import { LAND_COVER, LANDFORM, createLand, createPlace } from "../../render/fake/land.mjs";
import { createMistakes, judgeMistakes } from "../../render/fake/mistakes.mjs";
import { createReplies } from "../../render/fake/replies.mjs";
import { findShapeFault } from "../../answer-shape.mjs";
import { toColors } from "../../png.mjs";
import { readOutsideWith } from "../lib.mjs";

const TABLE = JSON.parse(readFileSync(new URL("../../../public/data/landform.json", import.meta.url), "utf8"));
const POINT = { lon: 139.7967, lat: 35.6553 }, AT = "35.6553,139.7967", ERA = "1961", PADDY = [251, 247, 176];
const NEAR = { northWest: { lon: 139.794, lat: 35.657 }, southEast: { lon: 139.799, lat: 35.653 } };
const FAR_AND_WIDE = { northWest: { lon: 139.785, lat: 35.66 }, southEast: { lon: 139.805, lat: 35.65 } };   // 粗い地図でも、2 枚以上に掛かる広さ
const plain = (value) => JSON.parse(JSON.stringify(value));

// 紙と絵。塗った色を画素で返す
const createCanvas = () => ({ getContext: () => ({ fillRect() {}, putImageData() {} }) });
globalThis.document = { createElement: createCanvas };
globalThis.ImageData = class {};
// 1 点を読む口と、一覧を読む口。返る答えは、どの検査の中でも、形を見てから渡す
const READS = [["landforms", "findAt", "landform"], ["landCovers", "findAt", "landCover"], ["photos", "findAt", "photos"], ["elevation", "findAt", "elevation"], ["ground", "findSoilAt", "soil"], ["ground", "findForecastAt", "forecast"],
  ["addresses", "searchAddress", "addressSearch"], ["monuments", "readAll", "monuments"], ["walks", "readAll", "walks"]];
const shapesSeen = new Map([["本物", new Set()], ["作り物", new Set()], ["保存した返事", new Set()]]);
const withShapeCheck = (who, repositories) => {
  const checked = { ...repositories };
  for (const [part, name, source] of READS) if (checked[part]) checked[part] = { ...checked[part], [name]: async (...given) => {
    const answer = await repositories[part][name](...given);
    assert.equal(findShapeFault(answer, source), null, `${who}・${source}`);
    shapesSeen.get(who).add(`${source} ${answer.state}`);
    return answer;
  } };
  return checked;
};
const openReal = (respond) => {
  const readOutside = readOutsideWith(async (url) => (url === "./data/landform.json" ? new Response(JSON.stringify(TABLE)) : respond(url)));
  const readImage = (url, source) => readOutside(url, { source, as: "json", parse: (color) => color, isNotFound: ({ status }) => status === 404 });
  const readPixels = (color, { size }) => Array.from({ length: size * size }, (_, i) => (color === "むら" ? [i % 200, 90, 90, 255] : color)).flat();
  const images = { tilesUrl: "https://cyberjapandata.gsi.go.jp/xyz", readImage, readPixels };
  return withShapeCheck("本物", { landforms: createGsiLandform({ readOutside }), landCovers: createGsiLandCover(images), photos: createGsiPhotos({ ...images, images: createGsiPhotoImages() }), elevation: createGsiElevation({ ...images, readOutside }), ground: createGround({ readOutside }), addresses: createGsiAddressSearch({ readOutside }),
    monuments: createMonuments({ readOutside }), walks: createWalks({ readOutside }) });
};
const createFakes = () => withShapeCheck("作り物", { landforms: createFakeLandforms(TABLE), landCovers: createFakeLandCovers(createCanvas), photos: createFakePhotos(), elevation: createFakeElevation(), ground: createFakeGround(), addresses: createFakeAddresses(), monuments: createFakeList("monuments"), walks: createFakeList("walks") });
const openFake = (land) => {
  const { list, ...fields } = land;
  globalThis.fakeLand = createLand({ places: createPlace("ここ", AT, fields), ...(list && { monuments: list, walks: list, addresses: { "深川": list } }) });
  return createFakes();
};
const readGround = async ({ findSoilAt, findForecastAt }) => ({ soil: await findSoilAt(POINT), forecast: await findForecastAt(POINT) });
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
    for (const [who, { landforms, landCovers, photos, elevation, ground }] of both(respond, landWithout)) {
      const found = { "詳しい地図": await landforms.findAt(POINT, "detailed"), "広い地図": await landforms.findAt(POINT, "coarse"), "盛土": await landforms.findAt(POINT, "artificial"),
        "明治期": await landCovers.findAt(POINT), "写真": await photos.findAt(POINT, ERA), "まわり": (await landforms.readAround(POINT)).here };
      for (const [part, answer] of Object.entries(found)) assert.deepEqual([answer.state, answer.errorCode, answer.value, answer.reason], [state, errorCode, null, null], `${who}・${part}`);
      for (const [part, answer] of Object.entries(found)) if (state === "unreachable") assert.deepEqual(Object.keys(answer.evidence), ["status"], `${who}・${part}`);
      // 地盤の「無い」は、印の付いた 404 だけ。下で見る
      const more = { "標高": await elevation.findAt(POINT), ...(state === "unreachable" && await readGround(ground)) };
      for (const [part, answer] of Object.entries(more)) assert.deepEqual([answer.state, answer.errorCode, answer.value], [state, errorCode, null], `${who}・${part}`);
      if (state === "absent") assert.deepEqual(Object.keys(found["明治期"].evidence), ["tile"], who);
      for (const [part, read] of [["地形", (onMap) => landforms.readWithin(NEAR, "detailed", { signal: NEVER, onMap })], ["明治期", (onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap })], ["標高", (onMap) => elevation.readWithin(NEAR, { zoom: 16, signal: NEVER, onMap })]]) {
        const { maps, result } = await collect(read);
        assert.deepEqual(result, { state: "ok", errorCode: null }, `${who}・${part}`);
        assert.ok(maps.length && maps.every((map) => map.state === state && map.errorCode === errorCode), `${who}・${part}`);
      }
    }
  });
}

test("地形: 読めた・区分が付いていない・表に無い番号。わけと記録の形も同じ", async () => {
  for (const [code, given, state, reason, value, kept] of [["10301", 10301, "ok", null, { key: "terrace", displayKey: "terrace" }, "10301"], ["", { empty: "noClass" }, "empty", "noClass", null, null], ["99999", { unknown: 99999 }, "empty", "unknownCode", null, "99999"]]) {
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

const PIXELS = Array.from({ length: 65536 }, (_, i) => ({ left: i % 256, top: Math.floor(i / 256) }));
test("明治期: 読めた・色が無い・凡例に無い色。1 枚の地図も同じ", async () => {
  for (const [color, given, state, reason, key, pixelKey] of [[[...PADDY, 255], PADDY, "ok", null, "paddy", "paddy"], [[0, 0, 0, 0], { empty: "noClass" }, "empty", "noClass", undefined, "noClass"], [[255, 0, 0, 255], { unknown: [255, 0, 0] }, "empty", "unknownColor", undefined, "unknownColor"]]) {
    const bounds = [];
    for (const [who, { landCovers }] of both(reply(color), { landCover: given })) {
      const answer = await landCovers.findAt(POINT), { maps } = await collect((onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap }));
      assert.deepEqual([answer.state, answer.reason, answer.value?.key, answer.source, answer.asOf], [state, reason, key, "landCover", "meiji"], `${who}・${color}`);
      assert.deepEqual([typeof answer.evidence.tile, answer.evidence.pixel.length], ["string", 4], who);
      assert.ok(maps.every(({ state, value }) => state === "ok" && value.image && value.map.width === 256 && value.map.height === 256 && PIXELS.every((spot) => landCoverAt(value.map, spot).key === pixelKey)), `${who}・${color}`);
      bounds.push(plain(maps.map(({ value }) => value.bounds)).sort((a, b) => a.northWest.lon - b.northWest.lon || a.northWest.lat - b.northWest.lat));   // 渡す順は、約束に無い
    }
    assert.deepEqual(bounds[1], bounds[0]);
  }
});

test("標高の範囲: 1 枚の範囲と、画素ごとの高さが同じ。見せる地図が細かくても、在る中でいちばん細かい地図を読む", async () => {
  for (const [color, given, height] of [[[0, 4, 210, 255], 12.34, 12.34], [[255, 254, 212, 255], -3, -3], [[0, 0, 0, 255], 0, 0], [[128, 0, 0, 255], { empty: "noValue" }, NaN]]) for (const [zoom, count] of [[16, 4], [14, 4], [13, 2]]) {
    const bounds = [];
    for (const [who, { elevation }] of both(reply(color), { reach: 9000, elevation: given })) {
      const { maps, result } = await collect((onMap) => elevation.readWithin(FAR_AND_WIDE, { zoom, signal: NEVER, onMap }));
      assert.deepEqual([result, maps.length], [{ state: "ok", errorCode: null }, count], `${who}・${zoom}`);
      assert.ok(maps.every(({ state, source, value: { heights } }) => state === "ok" && source === "elevation" && heights.length === 256 * 256 && heights.every((one) => Object.is(one, Math.fround(height)))), `${who}・${color}`);
      bounds.push(plain(maps.map(({ value }) => value.bounds)).sort((a, b) => a.northWest.lon - b.northWest.lon || a.northWest.lat - b.northWest.lat));
    }
    assert.deepEqual(bounds[1], bounds[0]);
  }
});

test("写真: 写っている・白紙。値は、在るというだけ。読んだ 1 枚の住所は、記録に残る", async () => {
  for (const [image, given, state, reason] of [["むら", "ok", "ok", null], [[255, 255, 255, 255], { empty: "blank" }, "empty", "blank"]]) for (const [who, { photos }] of both(reply(image), { photos: given })) {
    const { value, evidence, ...answer } = await photos.findAt(POINT, ERA);
    assert.deepEqual([answer.state, answer.reason, answer.source, evidence.zoom], [state, reason, "photos", 16], who);
    assert.equal(value, state === "ok" ? true : null, who);
    assert.match(evidence.tile, /\/16\/\d+\/\d+\.\w+$/, who);
  }
});

test("範囲で読む口: 止めたら、もう渡さない", async () => {
  for (const [who, { landforms, landCovers, elevation }] of both((url) => (/swale|dem_png/.test(url) ? reply([...PADDY, 255]) : facesOf("10301"))(), { landform: 10301, landCover: PADDY, elevation: 3 })) {
    for (const read of [(options) => landforms.readWithin(NEAR, "detailed", options), (options) => landCovers.readWithin(NEAR, options), (options) => elevation.readWithin(FAR_AND_WIDE, { zoom: 14, ...options })]) {
      const stop = new AbortController(); let told = 0;
      await read({ signal: stop.signal, onMap: () => { told++; stop.abort(); } });
      assert.equal(told, 1, who);
    }
  }
});

test("碑・散歩道・住所: 読めたときの形と、読めないとき", async () => {
  const readData = (path) => JSON.parse(readFileSync(new URL(`../../../public/data/${path}`, import.meta.url), "utf8")), feature = { properties: { title: "東京都江東区深川" }, geometry: { coordinates: [139.8, 35.67] } };
  const real = openReal((url) => reply(url.includes("monument") ? readData("monument/all.json") : url.includes("walk") ? readData("walk.json") : [feature])());
  const list = { monuments: (await real.monuments.readAll()).value.slice(0, 2), walks: (await real.walks.readAll()).value, "深川": [{ title: "東京都江東区深川", type: "address", cityCode: "", point: { lon: 139.8, lat: 35.67 } }] };
  globalThis.fakeLand = createLand({ places: [], monuments: list.monuments, walks: list.walks, addresses: { "深川": list["深川"], "まぼろし": [] } });
  const fake = createFakes();
  assert.deepEqual(plain(await fake.monuments.readAll()), { ...plain(await real.monuments.readAll()), value: plain(list.monuments), asOf: "2001-02-03" }); assert.deepEqual(plain(await fake.walks.readAll()), plain(await real.walks.readAll()));
  assert.deepEqual(plain(await fake.addresses.searchAddress("深川")), plain(await real.addresses.searchAddress("深川")));
  assert.deepEqual(plain(await fake.addresses.searchAddress("まぼろし")), plain(await openReal(reply([])).addresses.searchAddress("まぼろし")));
  for (const [who, { monuments, walks, addresses }] of both(reply({}, 500), { list: { error: "serverError" } })) for (const answer of [await monuments.readAll(), await walks.readAll(), await addresses.searchAddress("深川")])
    assert.deepEqual([answer.state, answer.errorCode], ["unreachable", "serverError"], who);
});

// 画面が例外を受け止めても、走者の控えと、画面のエラーに 1 回ずつ残る
const listen = async (run) => {
  const told = [], errors = [], mistakes = createMistakes(), { error } = console;
  mistakes.watch({ on: (name, hear) => { assert.equal(name, "console"); console.error = (text) => { told.push(text); hear({ text: () => text }); }; } }, "この検査");
  globalThis.reportError = (one) => errors.push(one.message);
  try { await run(); } finally { console.error = error; delete globalThis.reportError; }
  assert.deepEqual(errors, told); assert.deepEqual(mistakes.take("ほかの検査"), []);
  return { told, found: mistakes.take("この検査"), rest: mistakes.takeRest() };
};
test("作り物: 書いていない土地や欄を頼まれたら、「無い」と言わず、投げた物を全部、1 回ずつ知らせて落ちる", async () => {
  const { landforms, landCovers, photos, addresses, monuments, ground } = openFake({ landform: 10301, photos: "ok" }), far = { lon: 135, lat: 35 }, page = { onMap() {} };
  const around = createPlace("となり", "35.6553,139.8640", { landform: "absent" });   // 「ここ」と、地図の 1 枚を分け合う
  for (const [read, why] of [[() => landforms.findAt(far, "detailed"), "landform.findAt: 35,135 の土地を書いていない"], [() => landCovers.findAt(POINT), "ここ の landCover を書いていない"], [() => landforms.findAt(POINT, "coarse"), "ここ の coarseLandform を書いていない"],
    [() => addresses.searchAddress("まぼろし"), "検査 の addresses を書いていない"], [() => monuments.readAll(), "検査 の monuments を書いていない"], [() => ground.findSoilAt(POINT), "ここ の soil を書いていない"], [() => ground.findForecastAt(POINT), "ここ の forecast を書いていない"],
    [() => landforms.readWithin({ northWest: { lon: 135, lat: 35.01 }, southEast: { lon: 135.01, lat: 35 } }, "detailed", page), "の土地を書いていない"],
    [async () => { globalThis.fakeLand = createLand({ places: [], addresses: { "深川": [] } }); await addresses.searchAddress("まぼろし"); }, "住所検索 の まぼろし を書いていない"],
    [async () => { globalThis.fakeLand = undefined; await photos.findAt(POINT, ERA); }, "土地を渡していない"], [() => monuments.readAll(), "を書いていない"],
    // 土地の形を確かめずに渡した、わけの名の書き間違い。どんな例外でも残る
    [async () => { globalThis.fakeLand = { places: [{ name: "ここ", bounds: createPlace("ここ", AT, {})[0].bounds, photos: { [ERA]: { error: "timout" } } }] }; await photos.findAt(POINT, ERA); }, "timout"],
    [async () => { globalThis.fakeLand = createLand({ places: [...createPlace("ここ", AT, { landform: 10301 }), ...around] }); await landforms.readWithin({ northWest: { lon: 139.829, lat: 35.656 }, southEast: { lon: 139.832, lat: 35.655 } }, "detailed", page); }, "割れている"]]) {
    const { told, found, rest } = await listen(() => assert.rejects(read(), (error) => error.message.includes(why)));
    assert.equal(told.length, 1, why); assert.deepEqual(found, told); assert.deepEqual(rest, []);
    assert.ok(judgeMistakes(found).includes(why)); assert.equal(judgeMistakes(found, [why]), null);
  }
});
test("走者の控え: わざとまちがえる検査は、書いた物が出なくても、ほかの物が出ても落ちる。終わったあとの分も残る", () => {
  assert.equal(judgeMistakes([]), null);
  assert.match(judgeMistakes([], ["土地"]), /言わない: 土地/); assert.equal(judgeMistakes(["作り物: 土地", "作り物: 欄"], ["土地"]), "作り物: 欄");
  const mistakes = createMistakes(); let hear;
  mistakes.watch({ on: (_, run) => { hear = run; } }, "前の検査");
  for (const text of ["作り物: あ", "作り物: あ", "ほかの字"]) hear({ text: () => text });
  assert.deepEqual(mistakes.take("前の検査"), ["作り物: あ"]); assert.deepEqual(mistakes.take("前の検査"), []);
  hear({ text: () => "作り物: い" }); assert.deepEqual(mistakes.takeRest().map(({ owner, text }) => [owner, text]), [["前の検査", "作り物: い"]]);
});

test("作り物の土地: 書き間違いは、画面に渡す前に落ちる", () => {
  const point = { lon: 139.8, lat: 35.6 }, place = (fields) => () => createPlace("ここ", AT, fields), east = (fields, more = {}) => place({ landform: 10301, landCover: PADDY, photos: "ok", ...more, eastSide: { from: 100, ...fields } }), land = (fields) => () => createLand({ places: [], ...fields });
  const walk = { id: "a", name: "道", landmarks: [{ id: "a-1", number: 1, name: "橋", point }, { id: "a-2", number: 2, name: "寺", point }] }, soil = { microLandform: "埋立地", amplification: 2 };
  const monument = { id: "1", point, name: "碑", disasterKind: "津波", disasterName: "", builtYear: null };
  for (const [write, why] of [
    [place({ photos: { error: "timout" } }), "timout"], [place({ landform: { error: "notFound" } }), "notFound"], [place({ landform: { eror: "timeout" } }), "書けない値"], [place({ landform: { error: undefined } }), "知らないわけの名"], [place({ landform: { error: "timeout", empty: "noClass" } }), "知らない欄 empty"],
    [place({ landform: { error: "serverError", status: 404 } }), "番号 404"], [place({ landform: "abesnt" }), "abesnt"], [place({ landform: { empty: "noClas" } }), "noClas"], [place({ landform: { empty: "blank" } }), "blank"], [place({ landform: { empty: "unknownCode" } }), "unknownCode"], [place({ photos: { empty: "noClass" } }), "noClass"], [place({ soil: { empty: "noValue" } }), "noValue"],
    [place({ landform: LANDFORM.terace }), "undefined"], [place({ landform: 99999 }), "99999"], [place({ landform: "10301" }), "10301"], [place({ landform: { unknown: 10301 } }), "10301"], [place({ landCover: [251, 247, 175] }), "175"], [place({ landCover: [251, 247] }), "書けない値"], [place({ landCover: { unknown: PADDY } }), "書けない値"],
    [place({ landfrom: 10301 }), "知らない欄 landfrom"], [place({ photos: { 1975: "ok", rest: "absent" } }), "知らない年代 1975"], [place({ photos: { 1974: "ok" } }), "1936 年の写真"], [place({ photos: "はい" }), "はい"], [place({ photos: undefined }), "undefined"], [place({ elevation: "3.2" }), "3.2"], [place({ elevation: NaN }), "書けない値"],
    [place({ soil: { microLandform: "埋立地" } }), "書けない値"], [place({ soil: { ...soil, AVS30: 180 } }), "書けない値"], [place({ forecast: [{ intensity: "lower5", probability: .5 }] }), "4 段"],
    [() => createPlace("ここ", "139.7967", {}), "緯度,経度"], [() => createPlace("ここ", ",139", {}), "緯度,経度"], [() => createPlace("ここ", AT, { reach: "3000" }), "reach"], [() => createPlace("", AT, {}), "名が無い"],
    [east({ landform: "absent" }), "landform は、1 枚の途中で"], [east({ landform: "absent" }, { landform: "absent" }), "途中で"], [east({ landform: 10701 }, { landform: "absent" }), "途中で"], [east({ landCover: { error: "timeout" } }), "途中で"], [east({ photos: { 1974: "absent", rest: "ok" } }), "途中で"], [east({ from: 3000 }), "from"], [east({ from: undefined }), "from"], [east({ landfrom: 1 }), "知らない欄 landfrom"],
    [place({ landform: 10301, northSide: { from: 100, landform: "absent" } }), "ここの北: landform は、1 枚の途中で"], [place({ northSide: { from: 3000 } }), "northSide の from"], [place({ northSide: null }), "northSide の形"], [place({ eastSide: { from: 100 }, northSide: { from: 100 } }), "両方は書けない"],
    [() => createLand(), "土地を渡していない"], [() => createLand({}), "places"], [land({ places: [{ name: "手で書いた" }] }), "createPlace で作っていない"], [land({ monument: [] }), "知らない欄 monument"], [land({ savedPlaces: [{ lat: 35.6 }] }), "控え"], [land({ monuments: "absent" }), "碑"], [land({ monuments: undefined }), "碑"], [land({ monuments: [{ ...monument, builtYaer: 1 }] }), "碑"],
    [land({ walks: { error: "timout" } }), "timout"], [land({ walks: [walk] }), "散歩道"], [land({ walks: { walks: [{ ...walk, landmarks: walk.landmarks.toReversed() }], note: "出典" } }), "散歩道"], [land({ addresses: { "深川": [{ title: "深川", point }] } }), "住所検索「深川」"], [land({ addresses: { "深川": "absent" } }), "住所検索「深川」"],
  ]) assert.throws(write, (error) => error.message.startsWith("作り物の土地: ") && error.message.includes(why), why);
  // 書ける物は、そのまま通る
  const places = createPlace("ここ", AT, { landform: { unknown: 99999 }, coarseLandform: 41, artificialLandform: { empty: "noClass" }, landCover: { unknown: [255, 0, 0] }, photos: { 1974: { empty: "blank" }, rest: "absent" }, elevation: { empty: "noValue" }, soil, forecast: { error: "refused", status: 403 }, eastSide: { from: 100, landform: 10301, photos: { 1974: "ok", rest: "absent" }, soil: "absent" } });
  assert.equal(places.length, 2);
  // 北で替わる土地は、すき間なく重ならず、北の側だけが替わる
  const [own, north] = createPlace("ここ", AT, { landform: 10301, northSide: { from: 100, landform: 10701 } }), edge = own.bounds.northWest.lat, [lat] = AT.split(",").map(Number);
  assert.deepEqual([own.landform, north.landform, north.bounds.southEast.lat], [10301, 10701, edge]); assert.ok(Math.abs((edge - lat) * 111195 - 100) < 1, "北へ 100m の所でない");
  const written = createLand({ places: [places], monuments: [monument], walks: { walks: [walk], note: "出典" }, addresses: { "深川": [{ title: "深川", type: "address", cityCode: "", point }], "無い": [] } });
  assert.throws(() => { written.places[0].landform = "abesnt"; }, TypeError, "確かめたあとで、書き替えられる");
});

test("地形の区分の表を読めないとき: 本物と同じく、範囲は 1 枚も渡さず、まわりの面は番号だけになる", async () => {
  const noTable = createGsiLandform({ readOutside: readOutsideWith(async (url) => (url === "./data/landform.json" ? new Response("", { status: 500 }) : facesOf("10301")())) });
  const { landforms } = openFake({ landform: 10301 });
  globalThis.askDelivery = () => ({ tableError: "serverError" });
  try {
    const seen = [];
    for (const one of [noTable, landforms]) {
      const { maps, result } = await collect((onMap) => one.readWithin(NEAR, "detailed", { signal: NEVER, onMap })), found = await one.findAt(POINT, "detailed"), { here } = await one.readAround(POINT);
      seen.push([maps.length, result, found.state, found.errorCode, here.state, here.value.faces.map(({ landform, unknownCode }) => [landform, unknownCode])]);
    }
    assert.deepEqual(seen[0], [0, { state: "unreachable", errorCode: "serverError" }, "unreachable", "serverError", "ok", [[null, "10301"]]]); assert.deepEqual(seen[1], seen[0]);
    globalThis.askDelivery = () => ({}); assert.equal((await landforms.findAt(POINT, "detailed")).state, "ok");
    globalThis.askDelivery = () => ({ tableError: "serverError" }); await listen(() => assert.rejects(landforms.findAt(POINT, "detailed"), /もう読めている/));
  } finally { delete globalThis.askDelivery; }
});

// 届き方は、土地の書き方とは別に書く。画面の代わりに、口を受け取るだけの物を渡す
test("作り物の届き方: 止めて放す・途中から読めない・1 回目だけ読めない・逆の順", async () => {
  const names = ["askDelivery", "waitRelease"], page = { exposeFunction: async (name, run) => { globalThis[name] = run; }, addInitScript: async () => {}, on() {}, route: async (_pattern, run) => { page.askPicture = run; }, context: () => ({ addInitScript: async (run, land) => run(land) }) };
  const land = { landform: 10301, landCover: PADDY, photos: "ok" }, open = async (addresses = {}) => ({ ...openFake(land), replies: await createReplies(page, { places: createPlace("ここ", AT, land), addresses }) }), tick = () => new Promise((done) => setTimeout(done, 5));
  const errorsOf = ({ maps }) => maps.map(({ errorCode }) => errorCode);
  try {
    { const { photos, landCovers, replies } = await open(), held = replies.hold("photos"); let answer = null;
      const reading = photos.findAt(POINT, ERA).then((given) => { answer = given; });
      assert.equal((await landCovers.findAt(POINT)).state, "ok", "止めていない口は、すぐ返る");
      await tick(); assert.equal(answer, null, "止めたのに返った");
      held.release(); await reading; assert.equal(answer.state, "ok"); }
    { const { addresses, replies } = await open({ "古町": [], "新町": [], "町": [] }), held = ["古町", "新町"].map((query) => replies.hold("addresses", { query })), arrived = [];
      const search = (query) => addresses.searchAddress(query).then(() => { arrived.push(query); });
      const reading = [search("古町"), search("新町"), search("町")];
      await tick(); assert.deepEqual(arrived, ["町"], "字を決めた止めは、その字の頼みだけに掛かる");
      held[0].release(); await reading[0]; await tick(); assert.deepEqual(arrived, ["町", "古町"], "片方だけ放せる");
      held[1].release(); await reading[1];
      const all = replies.hold("addresses"), last = search("町"); await tick(); assert.equal(arrived.length, 3, "字を付けなければ、どの字も止まる"); all.release(); await last; }
    { const { addresses, replies } = await open({ "古町": [], "新町": [] }), held = replies.hold("addresses", { count: 1 }), arrived = [];
      const reading = ["古町", "新町"].map((query) => addresses.searchAddress(query).then(() => { arrived.push(query); }));
      await reading[1]; await tick(); assert.deepEqual(arrived, ["新町"], "回数を決めた止めは、そのあとの頼みには掛からない");
      held.release(); await reading[0]; }
    { const { landCovers, replies } = await open(), held = replies.hold("landCover.readWithin", { after: 1 }), maps = [];
      const reading = landCovers.readWithin(NEAR, { signal: NEVER, onMap: (map) => maps.push(map) });
      await tick(); assert.equal(maps.length, 1, "1 枚届いた所で止まる");
      held.release(); await reading; assert.ok(maps.length > 1); }
    { const { landCovers, replies } = await open(); replies.breakAfter("landCover.readWithin", 1, "timeout");
      const errors = errorsOf(await collect((onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap })));
      assert.ok(errors.length > 1); assert.deepEqual(errors, errors.map((_, i) => (i < 1 ? null : "timeout"))); }
    { const { photos, replies } = await open(); replies.failOnce("photos", "serverError");
      assert.deepEqual([(await photos.findAt(POINT, ERA)).errorCode, (await photos.findAt(POINT, "1974")).errorCode, (await photos.findAt(POINT, ERA)).errorCode], ["serverError", "serverError", null], "同じ頼みの 1 回目だけ"); }
    { const { photos, replies } = await open(); replies.failOnce("photos", "serverError");
      const both = await Promise.all([photos.findAt(POINT, ERA), photos.findAt(POINT, ERA)]);
      assert.deepEqual([...both, await photos.findAt(POINT, ERA)].map(({ errorCode }) => errorCode), ["serverError", "serverError", null], "重なった同じ頼みは、本物と同じく 1 回にまとまる"); }
    { const { photos, landforms, replies } = await open(), count = (...names) => names.map(replies.countAsked);
      assert.deepEqual(count("photos", "landform"), [0, 0]);
      await Promise.all([photos.findAt(POINT, ERA), photos.findAt(POINT, ERA), photos.findAt(POINT, "1974")]); await photos.findAt(POINT, ERA); await landforms.findAt(POINT, "detailed"); await landforms.readAround(POINT);
      assert.deepEqual(count("photos", "landform", "landform.findAt", "landform.readWithin", "monuments"), [3, 2, 1, 0, 0]); assert.throws(() => replies.countAsked("photo"), /知らない口/); }
    { const { landforms, replies } = await open(), table = replies.breakTable("timeout"); assert.equal((await landforms.findAt(POINT, "detailed")).errorCode, "timeout"); table.restore(); assert.equal((await landforms.findAt(POINT, "detailed")).state, "ok"); }
    { const { replies } = await open();
      for (const [write, why] of [[() => replies.hold("photo"), "知らない口 photo"], [() => replies.hold("photos", { after: 1 }), "知らない口"], [() => replies.hold("photos", { query: "古町" }), "検索の字は付けられない"], [() => replies.failOnce("photos", "timout"), "timout"], [() => replies.breakAfter("landCover.findAt", 1, "timeout"), "知らない口"],
        [() => replies.breakAfter("landCover", 1), "知らないわけの名"], [() => replies.breakTable("notFound"), "notFound"], [() => replies.reverse("photos"), "知らない口"]]) assert.throws(write, (error) => error.message.includes(why), why);
      await assert.rejects(createReplies(page), /土地を渡していない/); }
    // 絵の届き方。検査は住所を書かない。画面が絵を頼んだことにして、届いたか（fallback）、届かなかったか（abort）を見る
    { const { replies } = await open(), ask = async (layer) => { let result = null; const done = page.askPicture({ request: () => ({ url: () => `https://tiles.example/xyz/${layer}/16/1/2.png` }), abort: async () => { result = "届かない"; }, fallback: async () => { result = "届く"; } }); await tick(); return { done, result: () => result }; };
      const resultOf = async (layer) => (await ask(layer)).result();
      assert.deepEqual([await resultOf("fake-photo-1974"), await resultOf("fake-photo-latest"), await resultOf("fake-landCover")], ["届く", "届く", "届く"], "何も書かなければ届く");
      const one = replies.failPicture("photos", "1974");
      assert.deepEqual([await resultOf("fake-photo-1974"), await resultOf("fake-photo-1961"), await resultOf("fake-landCover")], ["届かない", "届く", "届く"], "書いた年代だけ");
      one.restore(); const all = replies.failPicture("photos"), cover = replies.failPicture("landCover");
      assert.deepEqual([await resultOf("fake-photo-1974"), await resultOf("fake-photo-latest"), await resultOf("fake-landCover")], ["届かない", "届かない", "届かない"], "年代を省くと、その絵の全部");
      all.restore(); cover.restore();
      const part = replies.failPicture("photos", "1979", ({ x, y }) => x === 1 && y === 2), other = replies.failPicture("photos", "1984", ({ x }) => x === 9);
      assert.deepEqual([await resultOf("fake-photo-1979"), await resultOf("fake-photo-1984")], ["届かない", "届く"], "枚を選んだら、その枚だけ");
      part.restore(); other.restore();
      const held = replies.holdPicture("photos", "1961"), waiting = await ask("fake-photo-1961");
      assert.deepEqual([waiting.result(), await resultOf("fake-photo-1974")], [null, "届く"], "止めた年代だけ、返らない");
      replies.failPicture("photos", "1961"); held.release(); await waiting.done;
      assert.equal(waiting.result(), "届かない", "止めている間に書いた届き方で、放したときに返る");
      assert.deepEqual([replies.countPictures("photos", "1974"), replies.countPictures("photos", "1961"), replies.countPictures("photos"), replies.countPictures("landCover")], [4, 2, 10, 3], "頼んだ枚数");
      assert.deepEqual(["fake-photo-1974", "fake-photo-latest", "fake-landCover"].map((layer) => replies.keyOfPicture(`https://tiles.example/xyz/${layer}/16/1/2.png`)), ["1974", "latest", "landCover"], "置かれた絵が、どの絵か");
      assert.throws(() => replies.keyOfPicture("https://tiles.example/xyz/other/16/1/2.png"), /作り物の絵でない/);
      for (const [write, why] of [[() => replies.failPicture("photo"), "知らない絵 photo"], [() => replies.holdPicture("photos", "1975"), "知らない絵 1975"], [() => replies.countPictures("landCover", "1974"), "知らない絵 1974"], [() => replies.failPicture("photos", 1974), "知らない絵 1974"]])
        assert.throws(write, (error) => error.message.includes(why), why); }
    { const { landCovers, replies } = await open(), read = (onMap) => landCovers.readWithin(NEAR, { signal: NEVER, onMap }), boundsOf = ({ maps }) => plain(maps.map(({ value }) => value.bounds));
      const before = boundsOf(await collect(read)); replies.reverse("landCover.readWithin");
      assert.deepEqual(boundsOf(await collect(read)), before.toReversed()); }
  } finally { for (const name of names) delete globalThis[name]; }
});

// ---- 保存した本物の返事 ----
// 散歩道の検査のために控えた、国土地理院の 2 か所のタイル。それを本物に読ませ、同じ土地を手で書いた作り物と、答えを丸ごと比べる
const SAVED = new URL("../../fixtures/walk/", import.meta.url), savedFiles = JSON.parse(readFileSync(new URL("_meta.json", SAVED), "utf8")).files;
const openSaved = () => {
  const load = (url) => { assert.ok(savedFiles[url], `控えに無い: ${url}`); return readFileSync(new URL(savedFiles[url], SAVED)); };
  const readOutside = readOutsideWith(async (url) => new Response(url === "./data/landform.json" ? JSON.stringify(TABLE) : load(url)));
  const readImage = (url, source) => readOutside(url, { source, as: "blob", parse: async (blob) => toColors(Buffer.from(await blob.arrayBuffer())) });
  return withShapeCheck("保存した返事", { landforms: createGsiLandform({ readOutside }), landCovers: createGsiLandCover({ tilesUrl: "https://cyberjapandata.gsi.go.jp/xyz", readImage, readPixels: (colors, { left, top, size }) => (size === 256 ? colors : colors.subarray((top * 256 + left) * 4)) }) });
};
const SAVED_PLACES = [
  ["旧安田庭園", "35.69857,139.79369", { landform: 5010301, artificialLandform: 11014, landCover: { empty: "noClass" } }],
  ["旧安田庭園の池", "35.69847,139.79369", { landform: 5010201, artificialLandform: { empty: "noClass" }, landCover: LAND_COVER.openWater }],
  ["兼六園", "36.56281,136.66322", { landform: 10314, artificialLandform: { empty: "noClass" }, landCover: { empty: "noClass" } }],
  ["兼六園の池", "36.56281,136.66302", { landform: 10903, artificialLandform: { empty: "noClass" }, landCover: { empty: "noClass" } }],
];
for (const [name, at, land] of SAVED_PLACES) test(`保存した本物の返事と、手で書いた作り物の答えが同じ: ${name}`, async () => {
  const [lat, lon] = at.split(",").map(Number), answers = [], { landforms, landCovers } = openFake(land);
  globalThis.fakeLand = createLand({ places: createPlace(name, at, land) });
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
  const PERCENTS = [["T30_I45_PS", "lower5", .9], ["T30_I50_PS", "upper5", .7], ["T30_I55_PS", "lower6", .3], ["T30_I60_PS", "upper6", .05]];
  const soil = { microLandform: "埋立地", amplification: 2.1 }, forecast = PERCENTS.map(([, intensity, probability]) => ({ intensity, probability }));
  const [real, fake] = await Promise.all(both(reply({ features: [{ properties: { JNAME: "埋立地", ARV: "2.1", AVS: "180", ...Object.fromEntries(PERCENTS.map(([field, , probability]) => [field, probability])) } }] }), { soil, forecast }).map(([, { ground }]) => readGround(ground)));
  assert.equal(real.soil.state, "ok"); assert.deepEqual(plain(fake), plain(real));
  for (const [who, { ground }] of both(reply({ error: { code: "NOT_FOUND" } }, 404), { soil: "absent", forecast: "absent" })) for (const answer of Object.values(await readGround(ground))) assert.deepEqual([answer.state, answer.errorCode], ["absent", "notFound"], who);
});

// 控え。順番は、止めて放す。本物は順番待ち（locks）と時計を、作り物は返事の届き方を、検査が持つ
test("控え: 読む・変える・順番を待つ・順番が来ない・ほかのタブの知らせが、本物と作り物で同じ", async (t) => {
  const row = (name, lat) => ({ lat, lon: 139.8, name, value: "低地", at: 1 }), FIRST = row("浦安", 35.65), SECOND = row("豊洲", 35.66), OTHER = row("春日部", 35.97);
  const openBoth = {
    "本物": () => {
      let text = JSON.stringify([FIRST]), tell, turn = null;
      const store = { getItem: () => text, setItem: (_, next) => { text = next; } };
      const locks = { request: async (_, { signal }, run) => { await turn; if (!signal.aborted) run(); } };
      Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
      t.mock.timers.reset(); t.mock.timers.enable({ apis: ["setTimeout"] });
      return { places: openSavedPlaces(() => store, { addEventListener: (_, listen) => { tell = listen; } }),
        hold: () => { let release; turn = new Promise((done) => { release = done; }); return () => { turn = null; release(); }; },
        loseTurn: async (run) => { turn = new Promise(() => {}); const answer = run(); t.mock.timers.tick(2000); turn = null; return answer; },
        changeFromOtherTab: (change, { isTold = true } = {}) => { text = JSON.stringify(change(JSON.parse(text))); if (isTold) tell({ key: KEY }); } };
    },
    "作り物": () => {
      const places = createFakeSavedPlaces([FIRST]);
      let plan = {}, turn = null;
      globalThis.askDelivery = async () => plan; globalThis.waitRelease = () => turn;
      return { places, changeFromOtherTab: places.changeFromOtherTab,
        hold: () => { let release; plan = { isHeld: true }; turn = new Promise((done) => { release = done; }); return () => { plan = {}; release(); }; },
        loseTurn: async (run) => { plan = { error: "noTurn" }; const answer = await run(); plan = {}; return answer; } };
    },
  };
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator"), seen = {}, doors = {};
  try {
    for (const [who, open] of Object.entries(openBoth)) {
      const { places, hold, loseTurn, changeFromOtherTab } = open(), { load, change } = places, steps = seen[who] = [], names = () => load().list.map(({ name }) => name);
      doors[who] = Object.keys(places).filter((name) => name !== "changeFromOtherTab").sort();
      let toldCount = 0; places.watch(() => { toldCount++; });
      steps.push(["はじめ", places.canUse, load()]);
      steps.push(["足す", await change((list) => places.add(list, SECOND)), load()]);
      steps.push(["変えない", await change((list) => list), names()]);
      const { list: given } = await change((list) => [...list]); given.length = 0;
      steps.push(["返った並びを書き替えても、中身は替わらない", names()]);
      let calledCount = 0;
      steps.push(["順番が来ない", await loseTurn(() => change((list) => { calledCount++; return [...list, OTHER]; })), calledCount, names()]);
      const release = hold(), waiting = change((list) => places.takeOut(list, SECOND).list);
      changeFromOtherTab((list) => [...list, OTHER], { isTold: false });
      steps.push(["順番を待つあいだ", names(), toldCount]);
      release(); steps.push(["順番が来た。待つあいだの変わりも残る", (await waiting).ok, names(), toldCount]);
      changeFromOtherTab(() => []); steps.push(["ほかのタブの知らせ", names(), toldCount]);
    }
  } finally { Object.defineProperty(globalThis, "navigator", navigatorBefore); delete globalThis.askDelivery; delete globalThis.waitRelease; }
  assert.deepEqual(doors["作り物"], doors["本物"], "口の名");
  assert.deepEqual(plain(seen["作り物"]), plain(seen["本物"]));
  assert.deepEqual(plain(seen["本物"]).slice(4), [["順番が来ない", { ok: false, list: [] }, 0, ["豊洲", "浦安"]], ["順番を待つあいだ", ["豊洲", "浦安", "春日部"], 0], ["順番が来た。待つあいだの変わりも残る", true, ["浦安", "春日部"], 0], ["ほかのタブの知らせ", [], 1]]);
});

test("答えの形: 本物も作り物も、起きうる状態を全部通り、保存した返事は、読めたときと区分が無いときを通った", () => {
  const TILED = ["landform", "landCover", "photos", "elevation"], every = [...TILED.flatMap((source) => ["ok", "empty", "absent"].map((state) => `${source} ${state}`)), ...["soil", "forecast"].flatMap((source) => [`${source} ok`, `${source} absent`]),
    "addressSearch ok", "addressSearch empty", "monuments ok", "walks ok", ...READS.map(([, , source]) => `${source} unreachable`)].sort();
  assert.deepEqual([...shapesSeen.get("本物")].sort(), every); assert.deepEqual([...shapesSeen.get("作り物")].sort(), every);
  assert.deepEqual([...shapesSeen.get("保存した返事")].sort(), ["landCover empty", "landCover ok", "landform empty", "landform ok"]);
});
