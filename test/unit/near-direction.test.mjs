// 「近く」の答えの字と、地図の印が、同じ方角を指す（public/domain/nearby/border.js・domain/nearby/list.js・answer.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";
import { METERS_PER_DEGREE as degreesToM } from "../map-math.mjs";

const { KonjakuPoint, KonjakuDisplacement, KonjakuGeo } = loadScript(["domain/point.js", "domain/displacement.js", "domain/geo.js"]);
const { directionBetween } = KonjakuDisplacement, { border } = loadScript("domain/nearby/border.js", { KonjakuPoint, KonjakuDisplacement, KonjakuGeo }).KonjakuBorder;
const { classify, arrange } = loadScript("domain/nearby/list.js").KonjakuNear;
const { BORDER, bearingNames } = loadScript("text/answer.js").KonjakuAnswer;

const nameEntries = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
const latitude = 35.67, longitude = 139.8, shrink = Math.cos(latitude * Math.PI / 180);
const spread = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// 足元の広い面 A と、deg の向きの 10m 先から始まる面 B
const polygons = (deg) => {
  const t = deg * Math.PI / 180;
  const pointOf = (before, x) => [longitude + (before * Math.sin(t) + x * Math.cos(t)) / degreesToM / shrink, latitude + (before * Math.cos(t) - x * Math.sin(t)) / degreesToM];
  const polygon = (code, ringMark) => ({ properties: { code }, geometry: { type: "Polygon", coordinates: [[...ringMark, ringMark[0]]] } });
  return [polygon("A", [pointOf(-90, -90), pointOf(10, -90), pointOf(10, 90), pointOf(-90, 90)]), polygon("B", [pointOf(10, -90), pointOf(90, -90), pointOf(90, 90), pointOf(10, 90)])];
};

test("境目の 8 方角の字と、地図に置く印の場所が、同じ方角を指す", () => {
  nameEntries.forEach((text, i) => {
    const r = border(polygons(i * 45), { lon: longitude, lat: latitude });
    assert.equal(r.state, "ok");
    assert.equal(BORDER.directionText({ bearing: r.bearing, m: 10 }), `${text}へ 10m`);
    const [mark] = arrange(classify({ monument: { state: "ok", items: [] }, border: { ok: true, value: "B", from: "A", evidence: { unread: 0 }, ...r } }));
    const markDirectionOf = Math.atan2((mark.point.lon - longitude) * shrink, mark.point.lat - latitude) * 180 / Math.PI;
    assert.ok(spread(markDirectionOf, i * 45) < 1, `字は「${text}へ」なのに、印は ${markDirectionOf.toFixed()} 度に在る`);
  });
});

test("方角の字は、どの向きでも 22.5 度より狂わない", () => {
  for (let degrees = 0; degrees < 360; degrees++) {
    const t = degrees * Math.PI / 180, text = bearingNames[directionBetween({ lon: longitude, lat: latitude }, { lon: longitude + 10 * Math.sin(t) / degreesToM / shrink, lat: latitude + 10 * Math.cos(t) / degreesToM })];
    assert.ok(spread(nameEntries.indexOf(text) * 45, degrees) <= 22.5, `${degrees} 度を「${text}」と言う`);
  }
});
