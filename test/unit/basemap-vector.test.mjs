// 地図の下地に、どの字と記号を出し、どこに置くか。描いて分かること（色、重なり）は test/render/basemap.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { pickLabels, isPhotoLabel, placeLabels, isUnderMarks } = loadScript("map/basemap-vector.js", { VTRead: { PMTiles: class {} } }).KonjakuBasemapVector;

const feature = (x, y, vt_code, vt_text) => ({ x, y, ...pickLabels({ vt_code, vt_text }) });
const bridge = 413, commonName = 220, town = 210, station = 422, nationalRoad = 2901, temple = 3232;
// 置いた物の名（記号は絵の名）を、並べ替えて返す。字の幅は、1 字を正方形とみなす
const put = (...candidates) => [...placeLabels(candidates, (sentence, large) => [...sentence].length * large)].map((a) => a.sentence || a.image).sort();

test("記号は、寺・神社・学校・郵便局だけを出す", () => {
  const image = (c) => pickLabels({ vt_code: c })?.image;
  assert.deepEqual([temple, 3231, 3212, 3213, 3214, 3218].map(image), ["寺", "神社", "学校", "学校", "学校", "郵便局"]);
  assert.deepEqual([3243, 3211].map(image), [undefined, undefined]);   // 病院、交番
});

test("字の無い町名と国道の番号、知らない番号の注記は、出さない", () => {
  for (const vt_code of [town, nationalRoad, 9999]) assert.equal(pickLabels({ vt_code }), null);
});

test("足した物は、同じ所の町の名を押しのけない（先に届いても）", () => {
  assert.deepEqual(put(feature(0, 0, temple), feature(0, 0, nationalRoad, "159"), feature(0, 0, bridge, "橋"), feature(0, 0, commonName, "通称"), feature(0, 0, town, "町")), ["町"]);
});

test("足した物どうしは、国道の番号、橋の名、記号の順に置く", () => {
  assert.deepEqual(put(feature(0, 0, temple), feature(0, 0, bridge, "橋"), feature(0, 0, nationalRoad, "159")), ["159"]);
  assert.deepEqual(put(feature(0, 0, temple), feature(0, 0, bridge, "橋")), ["橋"]);
});

test("離れていれば、どれも出る", () => {
  assert.deepEqual(put(feature(0, 0, town, "町"), feature(100, 0, temple), feature(200, 0, nationalRoad, "159"), feature(300, 0, bridge, "橋")), ["159", "寺", "橋", "町"].sort());
});

test("同じ名は、近くに 1 つ。遠ければ、どちらも出る", () => {
  assert.deepEqual(put(feature(0, 0, station, "駅"), feature(239, 0, station, "駅")), ["駅"]);
  assert.deepEqual(put(feature(0, 0, station, "駅"), feature(301, 0, station, "駅")), ["駅", "駅"]);
});

test("地図の上の印が名を出している所では、同じ名の字を出さず、空いた所にほかの字を出す", () => {
  const show = (markNames, ...candidates) => [...placeLabels(candidates, (sentence, large) => [...sentence].length * large, markNames)].map((a) => a.sentence || a.image);
  const mark = [{ sentence: "橋の名", x: 5, y: 5 }];
  assert.deepEqual(show(mark, feature(0, 0, bridge, "橋の名"), feature(0, 0, temple)), ["寺"]);
  assert.deepEqual(show(mark, feature(400, 0, bridge, "橋の名"), feature(0, 0, bridge, "ほか")).sort(), ["ほか", "橋の名"].sort());
  assert.deepEqual(show([], feature(0, 0, bridge, "橋の名")), ["橋の名"]);
});

test("同じ記号と同じ番号の国道は、近くに在っても減らさない", () => {
  assert.deepEqual(put(feature(0, 0, temple), feature(40, 0, temple), feature(0, 40, nationalRoad, "159"), feature(40, 40, nationalRoad, "159")), ["159", "159", "寺", "寺"]);
});

test("検索欄に少しでも掛かる名と記号は出さず、すぐ下に収まるものは出す", () => {
  const name = { large: 20, rows: ["町"] }, twoLines = { large: 20, rows: ["長い町の", "名"] }, symbols = { large: 16, image: "寺", rows: [""] };
  assert.deepEqual([111, 112].map((y) => isUnderMarks(name, y, 100)), [true, false]);
  assert.deepEqual([123, 124].map((y) => isUnderMarks(twoLines, y, 100)), [true, false]);
  assert.deepEqual([107, 108].map((y) => isUnderMarks(symbols, y, 100)), [true, false]);
});

test("昔の写真に重ねるのは、町・駅・神社・寺の名だけ", () => {
  for (const code of [town, commonName, station, 661, 662]) assert.ok(isPhotoLabel(code) && pickLabels({ vt_code: code, vt_text: "名" }), code);
  for (const code of [322, bridge, nationalRoad, temple, 3231, 673, 9999]) assert.equal(isPhotoLabel(code), false);
});
