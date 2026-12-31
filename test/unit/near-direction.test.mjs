// 「近く」の答えの字と、地図の印が、同じ方角を指す。

import { test } from "node:test";
import assert from "node:assert/strict";
import { findNearbyWith, loadScript } from "./lib.mjs";
import { METERS_PER_DEGREE as degreesToM } from "../map-math.mjs";

const { KonjakuDisplacement } = loadScript("domain/point/displacement.js");
const { directionBetween } = KonjakuDisplacement, { findBorder } = loadScript("domain/land/find-border.js").KonjakuFindBorder;
const page = loadScript("application/nearby/find-nearby.js");
const { BORDER, bearingNames } = loadScript("text/answer.js").KonjakuAnswer;

const nameEntries = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
const latitude = 35.67, longitude = 139.8, shrink = Math.cos(latitude * Math.PI / 180);
const spread = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// 足元の広い面 terrace と、deg の向きの 10m 先から始まる面 lowland。読んだ範囲は、まわり 1km ほど
const surroundingsOf = (deg) => {
  const t = deg * Math.PI / 180;
  const pointOf = (before, x) => [longitude + (before * Math.sin(t) + x * Math.cos(t)) / degreesToM / shrink, latitude + (before * Math.cos(t) - x * Math.sin(t)) / degreesToM];
  const face = (key, ringMark) => ({ landform: { key }, unknownCode: null, shape: { type: "Polygon", coordinates: [[...ringMark, ringMark[0]]] } });
  const here = { state: "ok", value: { faces: [face("terrace", [pointOf(-90, -90), pointOf(10, -90), pointOf(10, 90), pointOf(-90, 90)]), face("lowland", [pointOf(10, -90), pointOf(90, -90), pointOf(90, 90), pointOf(10, 90)])] } };
  return { here, maps: [here], bounds: { northWest: { lon: longitude - 0.01, lat: latitude + 0.01 }, southEast: { lon: longitude + 0.01, lat: latitude - 0.01 } } };
};

test("境目の 8 方角の字と、地図に置く印の場所が、同じ方角を指す", () => {
  nameEntries.forEach((text, i) => {
    const border = findBorder(surroundingsOf(i * 45), { lon: longitude, lat: latitude });
    assert.equal(border.state, "ok");
    assert.equal(BORDER.directionText({ bearing: border.value.displacement.direction, m: 10 }), `${text}へ 10m`);
    const [mark] = findNearbyWith(page, { monuments: { state: "empty", value: null }, border }).items;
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
