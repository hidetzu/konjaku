// 「近く」の答えの字と、地図の印が、同じ方角を指す（public/border.js・near.js・answer.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";
import { METERS_PER_DEGREE as 度m } from "../map-math.mjs";

const { KonjakuPoint, KonjakuDisplacement, KonjakuGeo } = loadScript(["domain/point.js", "domain/displacement.js", "geo.js"]);
const { directionBetween } = KonjakuDisplacement, { 境目 } = loadScript("border.js", { KonjakuPoint, KonjakuDisplacement, KonjakuGeo }).KonjakuBorder;
const { 見分ける, 並べる } = loadScript("near.js").KonjakuNear;
const { BORDER, 方角の名 } = loadScript("answer.js").KonjakuAnswer;

const 名 = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
const 緯度 = 35.67, 経度 = 139.8, 縮み = Math.cos(緯度 * Math.PI / 180);
const 開き = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// 足元の広い面 A と、deg の向きの 10m 先から始まる面 B
const 面たち = (deg) => {
  const t = deg * Math.PI / 180;
  const 点 = (前, 横) => [経度 + (前 * Math.sin(t) + 横 * Math.cos(t)) / 度m / 縮み, 緯度 + (前 * Math.cos(t) - 横 * Math.sin(t)) / 度m];
  const 面 = (code, 輪) => ({ properties: { code }, geometry: { type: "Polygon", coordinates: [[...輪, 輪[0]]] } });
  return [面("A", [点(-90, -90), 点(10, -90), 点(10, 90), 点(-90, 90)]), 面("B", [点(10, -90), 点(90, -90), 点(90, 90), 点(10, 90)])];
};

test("境目の 8 方角の字と、地図に置く印の場所が、同じ方角を指す", () => {
  名.forEach((字, i) => {
    const r = 境目(面たち(i * 45), { lon: 経度, lat: 緯度 });
    assert.equal(r.state, "ok");
    assert.equal(BORDER.的({ 方角: r.方角, m: 10 }), `${字}へ 10m`);
    const [印] = 並べる(見分ける({ monument: { state: "ok", items: [] }, border: { ok: true, value: "B", from: "A", evidence: { unread: 0 }, ...r } }));
    const 印の向き = Math.atan2((印.点.lon - 経度) * 縮み, 印.点.lat - 緯度) * 180 / Math.PI;
    assert.ok(開き(印の向き, i * 45) < 1, `字は「${字}へ」なのに、印は ${印の向き.toFixed()} 度に在る`);
  });
});

test("方角の字は、どの向きでも 22.5 度より狂わない", () => {
  for (let 度 = 0; 度 < 360; 度++) {
    const t = 度 * Math.PI / 180, 字 = 方角の名[directionBetween({ lon: 経度, lat: 緯度 }, { lon: 経度 + 10 * Math.sin(t) / 度m / 縮み, lat: 緯度 + 10 * Math.cos(t) / 度m })];
    assert.ok(開き(名.indexOf(字) * 45, 度) <= 22.5, `${度} 度を「${字}」と言う`);
  }
});
