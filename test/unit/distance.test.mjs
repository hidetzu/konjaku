// 距離の字。5m より近いときは、どの画面でも「すぐそば」。「0m」とも「北へ 0m」とも言わない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const { BORDER, MONUMENT, 距離の字 } = 読み込む("answer.js").KonjakuAnswer;

test("距離の字: 5m より近ければ「すぐそば」、あとは 10m ごと、1km からは km", () => {
  const 組 = [[0, "すぐそば"], [4.9, "すぐそば"], [5, "10m"], [14.9, "10m"], [230, "230m"], [1000, "1.0km"], [1250, "1.3km"]];
  for (const [m, 字] of 組) assert.equal(距離の字(m), 字, `${m}m`);
});

test("距離の字: すぐそばのときは、地図の 1 行も、読み物の境目と碑も、数と方角を添えない", () => {
  assert.equal(BORDER.一行("北", 3, "水部"), "すぐそばに、水部との境目があります");
  assert.equal(BORDER.一行("北", 230, "水部"), "北へ 230mに、水部との境目があります");
  assert.deepEqual([3, 230].map((m) => BORDER.的("北", m)), ["すぐそば", "北へ 230m"]);
  assert.deepEqual([3, 230].map(MONUMENT.ここから), ["すぐそば", "ここから 230m"]);
});
