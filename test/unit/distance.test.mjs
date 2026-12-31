// 距離の字。5m より近いときは、どの画面でも「すぐそば」。「0m」とも「北へ 0m」とも言わない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { BORDER, MONUMENT, 距離の字 } = loadScript("answer.js").KonjakuAnswer;

test("距離の字: 5m より近ければ「すぐそば」、あとは 10m ごと、1km からは km", () => {
  const 組 = [[0, "すぐそば"], [4.9, "すぐそば"], [5, "10m"], [14.9, "10m"], [230, "230m"], [994, "990m"], [995, "1.0km"], [999, "1.0km"], [1000, "1.0km"], [1250, "1.3km"]];
  for (const [m, 字] of 組) assert.equal(距離の字(m), 字, `${m}m`);
});

test("距離の字: すぐそばのときは、地図の 1 行も、読み物の境目と碑も、数と方角を添えない", () => {
  assert.equal(BORDER.一行({ 方角: "N", m: 3, 区分: "水部" }), "すぐそばに、水部との境目があります");
  assert.equal(BORDER.一行({ 方角: "N", m: 230, 区分: "水部" }), "北へ 230mに、水部との境目があります");
  assert.deepEqual([3, 230].map((m) => BORDER.的({ 方角: "N", m })), ["すぐそば", "北へ 230m"]);
  assert.deepEqual([3, 230].map(MONUMENT.ここから), ["すぐそば", "ここから 230m"]);
});

test("距離の字: 「近く」の頭の 1 行も、すぐそばのときは「先」も方角も添えない。2 つの文は、言い出しが同じ", () => {
  const { 近くの字: W, 散歩道の字 } = loadScript("nearby-words.js", { KonjakuAnswer: loadScript("answer.js").KonjakuAnswer }).KonjakuNearbyWords;
  for (const [組, 頭] of [["いちばん", "いちばん近い"], ["読めた中で", "読めた中で近い"]]) {
    assert.deepEqual([4.9, 5, 1250].map((m) => W[組].border({ 方角: "NW", m })),
      ["すぐそば", "北西へ 10m 先", "北西へ 1.3km 先"].map((x) => `${頭}土地の境目は、${x}`));
    assert.deepEqual([4.9, 5, 1250].map((m) => W[組].monument({ m })),
      ["すぐそば", "10m 先", "1.3km 先"].map((x) => `${頭}災害の碑は、${x}`));
  }
  assert.deepEqual([4.9, 5].map((m) => 散歩道の字.遠い目印({ 名: "木場公園", 方角: "W", m })),
    ["すぐそば", "西へ 10m"].map((x) => `いちばん近い目印は、木場公園（${x}）`));
});

test("距離の字: 「○以内」の範囲は、ちょうどの km なら小数を付けない。測った距離には付ける", () => {
  assert.deepEqual([500, 1000, 1500, 5000].map((m) => MONUMENT.無い(m).split("以内")[0]), ["500m", "1km", "1.5km", "5km"]);
  assert.equal(MONUMENT.ここから(5000), "ここから 5.0km");
});

// 版を戻した直後は、開いたままの画面に前の部品が届き、方角が番号で来る
test("方角の字: 知らない方角（番号・無し・知らない字）なら、どの文も方角を言わず、距離だけを言う", () => {
  const { KonjakuAnswer } = loadScript("answer.js"), { 近くの字: W, 散歩道の字 } = loadScript("nearby-words.js", { KonjakuAnswer }).KonjakuNearbyWords;
  const lines = [(at) => KonjakuAnswer.BORDER.一行({ ...at, 区分: "水部" }), KonjakuAnswer.BORDER.的, KonjakuAnswer.oldWaterLine,
    W.いちばん.border, W.読めた中で.border, (at) => 散歩道の字.遠い目印({ ...at, 名: "木場公園" })];
  for (const line of lines) {
    const known = line({ 方角: "E", m: 110 });
    assert.match(known, /東へ 110m/);
    for (const direction of [2, null, undefined, "東", "toString"]) assert.equal(line({ 方角: direction, m: 110 }), known.replace("東へ ", ""), `${direction}`);
  }
});
