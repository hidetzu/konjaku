// 土地の境目。見つかった境目と、見つからないときの 9 通りのわけ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerBorder } from "../../../public/application/land/answer-point.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { BORDER_LIMIT, findBorder, REQUIRED_VIEW } from "../../../public/domain/land/find-border.js";
import { MONUMENT_RANGES } from "../../../public/domain/nearby/nearby.js";
import { createBounds } from "../../../public/domain/point/bounds.js";

// 赤道の上。0.001 度が 111m
const HERE = { lon: 0, lat: 0 };
const TERRACE = { key: "terrace", displayKey: "terrace" }, LOWLAND = { key: "lowland", displayKey: "lowland" };
const face = (landform, west, east, unknownCode = null) => ({ landform, unknownCode,
  shape: { type: "Polygon", coordinates: [[[west, -1], [east, -1], [east, 1], [west, 1], [west, -1]]] } });
const mapOf = (...faces) => createAnswer({ value: { bounds: null, faces } });
const UNREAD = createAnswer({ errorCode: "serverError" }), ABSENT = createAnswer({ errorCode: "notFound" });
// 端まで east 度。ほかの 3 つの端は、もっと遠い
const surroundingsOf = ([here, ...others], east = 0.006) => ({ here, maps: [here, ...others],
  bounds: createBounds({ lon: -0.05, lat: 0.05 }, { lon: east, lat: -0.05 }) });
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

// 日本の緯度。期待する m は手計算。緯度 1 度は 2π × 6,378,137 ÷ 360 = 111,319.49m、経度 1 度はその cos 緯度 倍（24 度 0.913545、35 度 0.819152、45 度 0.707107）
const polygonAt = ({ lon, lat }, landform, ...corners) => ({ landform, unknownCode: null, shape: { type: "Polygon", coordinates: [[...corners, corners[0]].map(([east, north]) => [lon + east, lat + north])] } });
const findAt = (here, others, east = 1) => findBorder({ maps: [mapOf(polygonAt(here, TERRACE, [-1, -1], [1, -1], [1, 1], [-1, 1]), ...others.map(([landform, ...corners]) => polygonAt(here, landform, ...corners)))],
  bounds: createBounds({ lon: here.lon - 1, lat: here.lat + 1 }, { lon: here.lon + east, lat: here.lat - 1 }) }, here);
const isPoint = ({ lon, lat }, east, north, here) => assert.ok(Math.abs(lon - here.lon - east) < 1e-8 && Math.abs(lat - here.lat - north) < 1e-8, `${lon}, ${lat}`);
const LAKE = { key: "lake", displayKey: "lake" };
const EAST = [LOWLAND, [0.0032, -1], [1, -1], [1, 1], [0.0032, 1]], ABOVE = [LAKE, [-1, 0.003], [1, 0.003], [1, 1], [-1, 1]];

for (const [name, here, eastDistance] of [["南の端、石垣島のあたり", { lon: 124.2, lat: 24 }, 325], ["東京のあたり", { lon: 139.8, lat: 35 }, 292], ["北の端、稚内のあたり", { lon: 141.7, lat: 45 }, 252]])
  test(`日本の緯度（${name}、${here.lat} 度）: 東へ 0.0032 度（${eastDistance}m）は、北へ 0.003 度（334m）より近い。度のまま比べると逆になる`, () => {
    for (const [faces, distance, direction, to, east, north] of [[[EAST], eastDistance, "E", LOWLAND, 0.0032, 0], [[ABOVE], 334, "N", LAKE, 0, 0.003], [[ABOVE, EAST], eastDistance, "E", LOWLAND, 0.0032, 0]]) {
      const { value } = findAt(here, faces);
      assert.deepEqual([value.displacement, value.to], [{ distance, direction }, to]);
      isPoint(value.point, east, north, here);
    }
  });

test("日本の緯度: 斜めの線では、線の途中のいちばん近い点を返す", () => {
  // 東へ 273.56m と、北へ 278.30m を結ぶ線。足までは 273.56 × 278.30 ÷ 390.24 = 195.09m、足は東へ 139.13m・北へ 136.76m
  const here = { lon: 139.8, lat: 35 }, { value } = findAt(here, [[LOWLAND, [0.003, 0], [0.1, 0.1], [0, 0.0025]]]);
  assert.deepEqual(value.displacement, { distance: 195, direction: "NE" });
  isPoint(value.point, 0.00152574, 0.00122855, here);
});

test("日本の緯度: 東へ 0.006 度まで読めたとき、見えた広さは 24 度で 610m、35 度で 547m、45 度で 472m", () => {
  for (const [lat, reason] of [[24, "noBorderWithin"], [35, "noBorderWithin"], [45, "notFullySeen"]]) assert.equal(findAt({ lon: 139.8, lat }, [], 0.006).reason, reason, `${lat} 度`);
});

test("遠さは 1m に丸めてから、600m と比べる。600m は出し、601m は出さない", () => {
  const at = (degrees) => mapOf(face(TERRACE, -1, degrees), face(LOWLAND, degrees, 1));
  assert.deepEqual(summaryOf(find([at(0.00539)])), ["ok", null, 600]);
  assert.deepEqual(summaryOf(find([at(0.0054)])), ["empty", "borderBeyondLimit", null]);
  assert.deepEqual(summaryOf(find([at(0.00539)], 0.00538)), ["empty", "noBorderWithin", null], "599m まで見え、600m に在る");
});

test("どの向きの端も見る。いちばん近い端で決まる", () => {
  for (const [west, north, east, south] of [[-0.004, 1, 1, -1], [-1, 0.004, 1, -1], [-1, 1, 0.004, -1], [-1, 1, 1, -0.004]]) {
    const bounds = createBounds({ lon: west, lat: north }, { lon: east, lat: south });
    assert.equal(findBorder({ bounds, maps: [same], here: same }, HERE).reason, "notFullySeen");
  }
});

test("「無い」と言うのに要る近さは、災害の碑を探す範囲と同じ。出す遠さは 600m まで", () => {
  assert.deepEqual([REQUIRED_VIEW, BORDER_LIMIT], [MONUMENT_RANGES.nearby.radius, 600]);
});

test("まわりの地図を読んで答える。面の形が崩れていたら「読めない」", async () => {
  const answer = (surroundings) => createAnswerBorder({ readAround: async (point) => { assert.equal(point, HERE); return surroundings; } })(HERE);
  assert.equal((await answer(surroundingsOf([near]))).value.displacement.distance, 111);
  const broken = await answer(surroundingsOf([mapOf({ landform: TERRACE, unknownCode: null, shape: { type: "Polygon" } })]));
  assert.deepEqual([broken.state, broken.errorCode, broken.value, broken.source], ["unreachable", "badResponse", null, "landform"]);
});
