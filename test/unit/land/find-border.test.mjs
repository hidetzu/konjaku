// 土地の境目。見つかった境目と、見つからないときの 9 通りのわけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const DOMAIN = ["domain/point/point.js", "domain/point/displacement.js", "domain/point/geo.js", "domain/point/bounds.js", "domain/answer.js", "domain/land/find-border.js", "domain/land/select-headline.js", "application/land/answer-point.js"];
const { KonjakuFindBorder, KonjakuAnswerPoint, KonjakuAnswerType, KonjakuBounds } = loadScript(DOMAIN);
const { findBorder, BORDER_LIMIT, REQUIRED_VIEW } = KonjakuFindBorder, { createAnswer } = KonjakuAnswerType;

// 赤道の上。0.001 度が 111m
const HERE = { lon: 0, lat: 0 };
const TERRACE = { key: "terrace", displayKey: "terrace" }, LOWLAND = { key: "lowland", displayKey: "lowland" };
const face = (landform, west, east, unknownCode = null) => ({ landform, unknownCode,
  shape: { type: "Polygon", coordinates: [[[west, -1], [east, -1], [east, 1], [west, 1], [west, -1]]] } });
const mapOf = (...faces) => createAnswer({ value: { bounds: null, faces } });
const UNREAD = createAnswer({ errorCode: "serverError" }), ABSENT = createAnswer({ errorCode: "notFound" });
// 端まで east 度。ほかの 3 つの端は、もっと遠い
const surroundingsOf = ([here, ...others], east = 0.006) => ({ here, maps: [here, ...others],
  bounds: KonjakuBounds.createBounds({ lon: -0.05, lat: 0.05 }, { lon: east, lat: -0.05 }) });
const find = (maps, east) => JSON.parse(JSON.stringify(findBorder(surroundingsOf(maps, east), HERE)));
// わけは、reason か errorCode のどちらか片方
const summaryOf = ({ state, reason, errorCode, value }) => [state, reason ?? errorCode, value?.displacement.distance ?? null];

test("境目までの距離と向き、線の上の点、足元と向こうの区分を返す", () => {
  const { value: { point, ...rest }, ...answer } = find([mapOf(face(TERRACE, -1, 0.001), face(LOWLAND, 0.001, 1))]);
  assert.deepEqual(answer, { state: "ok", reason: null, errorCode: null, source: "landform", asOf: null, basis: "measured", evidence: null });
  assert.deepEqual(rest, { displacement: { distance: 111, direction: "E" }, from: TERRACE, to: LOWLAND });
  assert.ok(Math.abs(point.lon - 0.001) < 1e-12 && Math.abs(point.lat) < 1e-12);
});

test("同じ区分の面の継ぎ目は、番号がちがっても、別の 1 枚に在っても、境目にしない", () => {
  const maps = [mapOf(face(TERRACE, -1, 0.001)), mapOf(face({ ...TERRACE }, 0.001, 0.002), face(LOWLAND, 0.002, 1))];
  assert.deepEqual(summaryOf(find(maps)), ["ok", null, 223]);
});

test("いちばん近い境目を選ぶ。線の途中が近ければ途中、線の先のほうが近くても端まで。穴の縁も見る", () => {
  const corner = { landform: LOWLAND, unknownCode: null, shape: { type: "Polygon", coordinates: [[[0.0005, 0.001], [1, 0.001], [1, 1], [0.0005, 1], [0.0005, 0.001]]] } };
  assert.deepEqual(summaryOf(find([mapOf(face(TERRACE, -1, 1), corner)])), ["ok", null, 124], "右上の角");
  assert.deepEqual(summaryOf(find([mapOf(face(TERRACE, -0.001, 0.003), face(LOWLAND, 0.003, 1), face(LOWLAND, -1, -0.001))])), ["ok", null, 111]);
  const square = (size) => [[-size, -size], [size, -size], [size, size], [-size, size], [-size, -size]];
  const around = { landform: LOWLAND, unknownCode: null, shape: { type: "MultiPolygon", coordinates: [[square(1), square(0.002)]] } };
  assert.deepEqual(summaryOf(find([mapOf(face(TERRACE, -0.002, 0.002), around)])), ["ok", null, 223]);
});

const near = mapOf(face(TERRACE, -1, 0.001), face(LOWLAND, 0.001, 1)), far = mapOf(face(TERRACE, -1, 0.0055), face(LOWLAND, 0.0055, 1));
const same = mapOf(face(TERRACE, -1, 1)), elsewhere = mapOf(face(LOWLAND, 0.001, 1));
const unknown = (from, to) => mapOf(face(from, -1, 0.001, from ? null : "1"), face(to, 0.001, 1, to ? null : "2"));
const CASES = [
  ["1 見つかったが、足元の番号が表に無い", [unknown(null, LOWLAND)], "unreachable", "badResponse"],
  ["1 見つかったが、向こうの番号が表に無い", [unknown(TERRACE, null)], "unreachable", "badResponse"],
  ["1 表を読めず、どちらも番号だけ", [unknown(null, null)], "unreachable", "badResponse"],
  ["1 は、読めない枚が在っても同じ", [unknown(TERRACE, null), UNREAD], "unreachable", "badResponse"],
  ["同じ番号どうしは、表に無くても境目にしない", [mapOf(face(null, -1, 0.001, "1"), face(null, 0.001, 1, "1"))], "empty", "noBorderWithin"],
  ["2 見つかったが、読めない枚が在る", [near, UNREAD], "partial", "serverError", 111],
  ["3 見つかった。地図の無い枚が在っても同じ", [near, ABSENT], "ok", null, 111],
  ["4 読めない枚が在って、見つからない", [same, UNREAD], "unreachable", "serverError"],
  ["4 は、遠くに在っても同じ", [far, UNREAD], "unreachable", "serverError"],
  ["4 は、足元に区分が無くても同じ", [elsewhere, UNREAD], "unreachable", "serverError"],
  ["4 は、足元の枚を読めないときも同じ", [UNREAD, elsewhere], "unreachable", "serverError"],
  ["5 足元に区分が無い", [elsewhere], "empty", "noLandformHere"],
  ["5 足元の地図が無い", [ABSENT, elsewhere], "empty", "noLandformHere"],
  ["6 600m より遠い。地図の無い枚が在る", [far, ABSENT], "empty", "borderBeyondView"],
  ["7 見えた範囲に無い。地図の無い枚が在る", [same, ABSENT], "empty", "notFullySeen"],
  ["8 500m まで見えて、600m より遠い", [far], "empty", "borderBeyondLimit"],
  ["9 500m まで見えて、無い", [same], "empty", "noBorderWithin"],
];
for (const [name, maps, state, reason, distance = null] of CASES)
  test(`見つかり方と、見つからないわけ: ${name}`, () => assert.deepEqual(summaryOf(find(maps)), [state, reason, distance]));

test("読めない枚のわけが混ざったら、待ってほしい物を先に上げる。地図の無い枚は、わけに入れない", () => {
  const [refused, cut] = ["refused", "noConnection"].map((errorCode) => createAnswer({ errorCode }));
  for (const maps of [[same, cut, refused, ABSENT], [same, ABSENT, refused, cut]]) assert.deepEqual(summaryOf(find(maps)), ["unreachable", "refused", null]);
  assert.deepEqual(summaryOf(find([near, ABSENT, cut])), ["partial", "noConnection", 111]);
});

test("読んだ範囲の外の境目は、無いとも在るとも言わない。500m まで見えたかで分ける", () => {
  const at = (degrees) => mapOf(face(TERRACE, -1, degrees), face(LOWLAND, degrees, 1));
  assert.deepEqual(summaryOf(find([at(0.0045)], 0.0044)), ["empty", "notFullySeen", null], "490m まで見え、501m に在る");
  assert.deepEqual(summaryOf(find([at(0.0051)], 0.005)), ["empty", "noBorderWithin", null], "557m まで見え、568m に在る");
  assert.deepEqual(summaryOf(find([far], 0.0044)), ["empty", "borderBeyondView", null], "490m まで見え、612m に在る");
  assert.deepEqual(summaryOf(find([at(0.0053)])), ["ok", null, 590], "600m までは出す");
});

test("どの向きの端も見る。いちばん近い端で決まる", () => {
  for (const [west, north, east, south] of [[-0.004, 1, 1, -1], [-1, 0.004, 1, -1], [-1, 1, 0.004, -1], [-1, 1, 1, -0.004]]) {
    const bounds = KonjakuBounds.createBounds({ lon: west, lat: north }, { lon: east, lat: south });
    assert.equal(findBorder({ bounds, maps: [same], here: same }, HERE).reason, "notFullySeen");
  }
});

test("「無い」と言うのに要る近さは、災害の碑を探す範囲と同じ。出す遠さは 600m まで", () => {
  const { KonjakuNearby } = loadScript("domain/nearby/nearby.js");
  assert.deepEqual([REQUIRED_VIEW, BORDER_LIMIT], [KonjakuNearby.MONUMENT_RANGES.nearby.radius, 600]);
});

test("まわりの地図を読んで答える。面の形が崩れていたら「読めない」", async () => {
  const answer = (surroundings) => KonjakuAnswerPoint.createAnswerBorder({ readAround: async (point) => { assert.equal(point, HERE); return surroundings; } })(HERE);
  assert.equal((await answer(surroundingsOf([near]))).value.displacement.distance, 111);
  const broken = await answer(surroundingsOf([mapOf({ landform: TERRACE, unknownCode: null, shape: { type: "Polygon" } })]));
  assert.deepEqual([broken.state, broken.errorCode, broken.value, broken.source], ["unreachable", "badResponse", null, "landform"]);
});
