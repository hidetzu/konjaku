// 地図の下地に、どの字と記号を出し、どこに置くか。描いて分かること（色、重なり）は test/render/basemap.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { 注記を選ぶ, isPhotoLabel, 置く所を決める, 上に掛かる } = loadScript("basemap-vector.js", { VTRead: { PMTiles: class {} } }).KonjakuBasemapVector;

const 物 = (x, y, vt_code, vt_text) => ({ x, y, ...注記を選ぶ({ vt_code, vt_text }) });
const 橋 = 413, 通称 = 220, 町 = 210, 駅 = 422, 国道 = 2901, 寺 = 3232;
// 置いた物の名（記号は絵の名）を、並べ替えて返す。字の幅は、1 字を正方形とみなす
const 置く = (...候補) => [...置く所を決める(候補, (文, 大) => [...文].length * 大)].map((a) => a.文 || a.絵).sort();

test("記号は、寺・神社・学校・郵便局だけを出す", () => {
  const 絵 = (c) => 注記を選ぶ({ vt_code: c })?.絵;
  assert.deepEqual([寺, 3231, 3212, 3213, 3214, 3218].map(絵), ["寺", "神社", "学校", "学校", "学校", "郵便局"]);
  assert.deepEqual([3243, 3211].map(絵), [undefined, undefined]);   // 病院、交番
});

test("字の無い町名と国道の番号、知らない番号の注記は、出さない", () => {
  for (const vt_code of [町, 国道, 9999]) assert.equal(注記を選ぶ({ vt_code }), null);
});

test("足した物は、同じ所の町の名を押しのけない（先に届いても）", () => {
  assert.deepEqual(置く(物(0, 0, 寺), 物(0, 0, 国道, "159"), 物(0, 0, 橋, "橋"), 物(0, 0, 通称, "通称"), 物(0, 0, 町, "町")), ["町"]);
});

test("足した物どうしは、国道の番号、橋の名、記号の順に置く", () => {
  assert.deepEqual(置く(物(0, 0, 寺), 物(0, 0, 橋, "橋"), 物(0, 0, 国道, "159")), ["159"]);
  assert.deepEqual(置く(物(0, 0, 寺), 物(0, 0, 橋, "橋")), ["橋"]);
});

test("離れていれば、どれも出る", () => {
  assert.deepEqual(置く(物(0, 0, 町, "町"), 物(100, 0, 寺), 物(200, 0, 国道, "159"), 物(300, 0, 橋, "橋")), ["159", "寺", "橋", "町"].sort());
});

test("同じ名は、近くに 1 つ。遠ければ、どちらも出る", () => {
  assert.deepEqual(置く(物(0, 0, 駅, "駅"), 物(239, 0, 駅, "駅")), ["駅"]);
  assert.deepEqual(置く(物(0, 0, 駅, "駅"), 物(301, 0, 駅, "駅")), ["駅", "駅"]);
});

test("地図の上の印が名を出している所では、同じ名の字を出さず、空いた所にほかの字を出す", () => {
  const 出す = (印の名, ...候補) => [...置く所を決める(候補, (文, 大) => [...文].length * 大, 印の名)].map((a) => a.文 || a.絵);
  const 印 = [{ 文: "橋の名", x: 5, y: 5 }];
  assert.deepEqual(出す(印, 物(0, 0, 橋, "橋の名"), 物(0, 0, 寺)), ["寺"]);
  assert.deepEqual(出す(印, 物(400, 0, 橋, "橋の名"), 物(0, 0, 橋, "ほか")).sort(), ["ほか", "橋の名"].sort());
  assert.deepEqual(出す([], 物(0, 0, 橋, "橋の名")), ["橋の名"]);
});

test("同じ記号と同じ番号の国道は、近くに在っても減らさない", () => {
  assert.deepEqual(置く(物(0, 0, 寺), 物(40, 0, 寺), 物(0, 40, 国道, "159"), 物(40, 40, 国道, "159")), ["159", "159", "寺", "寺"]);
});

test("検索欄に少しでも掛かる名と記号は出さず、すぐ下に収まるものは出す", () => {
  const 名 = { 大: 20, 行: ["町"] }, 二行 = { 大: 20, 行: ["長い町の", "名"] }, 記号 = { 大: 16, 絵: "寺", 行: [""] };
  assert.deepEqual([111, 112].map((y) => 上に掛かる(名, y, 100)), [true, false]);
  assert.deepEqual([123, 124].map((y) => 上に掛かる(二行, y, 100)), [true, false]);
  assert.deepEqual([107, 108].map((y) => 上に掛かる(記号, y, 100)), [true, false]);
});

test("昔の写真に重ねるのは、町・駅・神社・寺の名だけ", () => {
  for (const code of [町, 通称, 駅, 661, 662]) assert.ok(isPhotoLabel(code) && 注記を選ぶ({ vt_code: code, vt_text: "名" }), code);
  for (const code of [322, 橋, 国道, 寺, 3231, 673, 9999]) assert.equal(isPhotoLabel(code), false);
});
