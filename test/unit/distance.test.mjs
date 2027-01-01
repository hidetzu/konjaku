// 距離の字。5m より近いときは、どの画面でも「すぐそば」。「0m」とも「北へ 0m」とも言わない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { BORDER, MONUMENT, formatDistance } = loadScript("text/answer.js").KonjakuAnswer;

test("距離の字: 5m より近ければ「すぐそば」、あとは 10m ごと、1km からは km", () => {
  const pairs = [[0, "すぐそば"], [4.9, "すぐそば"], [5, "10m"], [14.9, "10m"], [230, "230m"], [994, "990m"], [995, "1.0km"], [999, "1.0km"], [1000, "1.0km"], [1250, "1.3km"]];
  for (const [m, text] of pairs) assert.equal(formatDistance(m), text, `${m}m`);
});

test("距離の字: すぐそばのときは、地図の 1 行も、読み物の境目と碑も、数と方角を添えない", () => {
  assert.equal(BORDER.oneLine({ bearing: "N", m: 3, landClass: "水部" }), "すぐそばに、水部との境目があります");
  assert.equal(BORDER.oneLine({ bearing: "N", m: 230, landClass: "水部" }), "北へ 230mに、水部との境目があります");
  assert.deepEqual([3, 230].map((m) => BORDER.directionText({ bearing: "N", m })), ["すぐそば", "北へ 230m"]);
  assert.deepEqual([3, 230].map(MONUMENT.fromHere), ["すぐそば", "ここから 230m"]);
});

test("境目の字: 読み物に出す名は、向こうの区分を言って「との境目」", () => {
  assert.deepEqual(["水部", "台地･段丘"].map(BORDER.name), ["水部との境目", "台地･段丘との境目"]);
});

test("距離の字: 「近く」の頭の 1 行も、すぐそばのときは「先」も方角も添えない。2 つの文は、言い出しが同じ", () => {
  const { nearbyText: W, walkText } = loadScript("text/nearby-words.js", { KonjakuAnswer: loadScript("text/answer.js").KonjakuAnswer }).KonjakuNearbyWords;
  for (const [pairs, lead] of [["closest", "いちばん近い"], ["closestLoaded", "読めた中で近い"]]) {
    assert.deepEqual([4.9, 5, 1250].map((m) => W[pairs].border({ bearing: "NW", m })),
      ["すぐそば", "北西へ 10m 先", "北西へ 1.3km 先"].map((x) => `${lead}土地の境目は、${x}`));
    assert.deepEqual([4.9, 5, 1250].map((m) => W[pairs].monument({ m })),
      ["すぐそば", "10m 先", "1.3km 先"].map((x) => `${lead}災害の碑は、${x}`));
  }
  assert.deepEqual([4.9, 5].map((m) => walkText.farLandmark({ name: "木場公園", bearing: "W", m })),
    ["すぐそば", "西へ 10m"].map((x) => `いちばん近い目印は、木場公園（${x}）`));
});

test("距離の字: 「○以内」の範囲は、ちょうどの km なら小数を付けない。測った距離には付ける", () => {
  assert.deepEqual([500, 1000, 1500, 5000].map((m) => MONUMENT.absent({ rangeM: m, asOf: "2026-08-31" }).split("以内")[0]), ["500m", "1km", "1.5km", "5km"]);
  assert.equal(MONUMENT.fromHere(5000), "ここから 5.0km");
});

// 版を戻した直後は、開いたままの画面に前の部品が届き、方角が番号で来る
test("方角の字: 知らない方角（番号・無し・知らない字）なら、どの文も方角を言わず、距離だけを言う", () => {
  const { KonjakuAnswer } = loadScript("text/answer.js"), { nearbyText: W, walkText } = loadScript("text/nearby-words.js", { KonjakuAnswer }).KonjakuNearbyWords;
  const lines = [(at) => KonjakuAnswer.BORDER.oneLine({ ...at, landClass: "水部" }), KonjakuAnswer.BORDER.directionText, KonjakuAnswer.oldWaterLine,
    W.closest.border, W.closestLoaded.border, (at) => walkText.farLandmark({ ...at, name: "木場公園" })];
  for (const line of lines) {
    const known = line({ bearing: "E", m: 110 });
    assert.match(known, /東へ 110m/);
    for (const direction of [2, null, undefined, "東", "toString"]) assert.equal(line({ bearing: direction, m: 110 }), known.replace("東へ ", ""), `${direction}`);
  }
});

test("碑が無いときの字: 範囲と、誰の登録かと、いつの時点かを言う。日付は、月も日も 0 を付けない", () => {
  const sentenceOf = (rangeM, asOf) => MONUMENT.absent({ rangeM, asOf });
  assert.equal(sentenceOf(500, "2026-08-31"), "500m以内に、国土地理院に登録された碑はありません（2026年8月31日時点）");
  assert.equal(sentenceOf(5000, "2027-01-01"), "5km以内に、国土地理院に登録された碑はありません（2027年1月1日時点）");
});
