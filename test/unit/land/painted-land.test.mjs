// 地図に塗った土地の色を量る計算。読めなかったことを「無い」にしないことと、色の意味の並び。
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeColorRows, createPaintedLandforms, findOldWater, measurePaintedLandCovers } from "../../../public/application/land/painted-land.js";
import { LAND_COVER, createLandCoverMap } from "../../../public/domain/land/land-cover.js";
import { LAND_COLORS } from "../../../public/domain/land/landform.js";
import * as KonjakuGeo from "../../../public/domain/point/geo.js";

const square = (size) => ({ type: "Polygon", coordinates: [[[0, 0], [size, 0], [size, size], [0, size], [0, 0]]] });
const faceOf = (key, size) => ({ landform: key && { key }, shape: square(size) });
const replyOf = (...faces) => ({ state: "ok", value: { bounds: "範囲", faces } });
const UNREAD = { state: "unreachable", errorCode: "timeout" }, ABSENT = { state: "absent" };

// maps は、細かい地図と広い地図の返事。result は、表を読めたか
const paint = async ({ detailed = [], coarse = [], result = { state: "ok" }, stopAfterDetailed = false }) => {
  const asked = [], given = [], stop = new AbortController();
  const landforms = createPaintedLandforms(async (_bounds, detail, { signal, onMap }) => {
    assert.equal(signal, stop.signal, "止める印を渡していない");
    asked.push(detail);
    for (const reply of { detailed, coarse }[detail]) onMap(reply);
    if (stopAfterDetailed) stop.abort();
    return result;
  });
  await landforms.readWithin({}, { signal: stop.signal, onMap: (answer) => given.push(answer) });
  const count = (state) => given.filter((answer) => answer.state === state).length;
  return { asked, measured: landforms.measure({ loaded: count("ok"), absent: count("absent"), failed: count("unreachable") + (result.state === "ok" ? 0 : 1), pictures: given.filter(({ value }) => value).map(({ value }) => ({ map: value.shapes })) }) };
};

test("地形の色: 細かい地図に 1 面でも在れば、それだけで塗る。無ければ、広い地図で塗る", async () => {
  assert.deepEqual((await paint({ detailed: [ABSENT, replyOf(faceOf("lowland", 1))] })).asked, ["detailed"]);
  for (const detailed of [[ABSENT], [replyOf()], [replyOf(faceOf(null, 1))], [UNREAD]]) {
    const { asked, measured } = await paint({ detailed, coarse: [replyOf(faceOf("lowland", 1))] });
    assert.deepEqual([asked, measured.areas.map(({ key }) => key)], [["detailed", "coarse"], ["lowland"]]);
  }
});

test("地形の色: 止めたら、広い地図を頼まない。区分の表を読めなければ、広い地図も頼まず、量れたとも言わない", async () => {
  assert.deepEqual((await paint({ detailed: [ABSENT], stopAfterDetailed: true })).asked, ["detailed"]);
  assert.deepEqual(await paint({ result: UNREAD }), { asked: ["detailed"], measured: null });
});

test("地形の色: 同じ区分の面は足し合わせ、塗る色を添える。読めなかった枚は、一部か全部かを分け、無い枚は数えない", async () => {
  const { measured: { areas, unread } } = await paint({ detailed: [replyOf(faceOf("lowland", 1), faceOf("waterBody", 1.2)), ABSENT, replyOf(faceOf("lowland", 1))] });
  assert.deepEqual([areas.map(({ key, color }) => [key, color]), unread], [[["lowland", LAND_COLORS.low], ["waterBody", LAND_COLORS.water]], null]);
  assert.ok(areas[0].area > areas[1].area, "2 つの面を足していない");
  assert.equal((await paint({ detailed: [UNREAD, replyOf(faceOf("lowland", 1))] })).measured.unread, "part");
  assert.equal((await paint({ detailed: [UNREAD] })).measured.unread, "all");
  assert.equal((await paint({ detailed: [ABSENT], coarse: [ABSENT] })).measured.unread, null);
  assert.equal((await paint({})).measured, null, "1 枚も返っていない所");
});

// ---- 明治期 ----
const TILE = 256, ZOOM = 16, CORNER = { x: 58000, y: 25000 };
// 1 枚。spots は [左から, 上から, 区分]。ほかは色が無い
const tileOf = (...spots) => {
  const rgba = new Uint8ClampedArray(TILE * TILE * 4);
  for (const [left, top, { color }] of spots) rgba.set([color.red, color.green, color.blue, 255], (top * TILE + left) * 4);
  return createLandCoverMap(rgba, TILE);
};
const arrive = (map, counts = {}) => ({ loaded: 1, absent: 0, failed: 0, zoom: ZOOM, left: CORNER.x * TILE, top: CORNER.y * TILE, width: TILE - 1, height: TILE - 1, pictures: map ? [{ map, ...CORNER, left: 0, top: 0 }] : [], ...counts });
const { openWater, levee, paddy } = LAND_COVER;

test("明治期の色: 線で描かれた物も区分に入れ、資料の色を添える。読めなかった枚は、一部か全部かを分ける", () => {
  const { areas, unread } = measurePaintedLandCovers(arrive(tileOf([0, 0, paddy], [1, 0, paddy], [2, 0, levee])));
  assert.deepEqual([areas, unread], [[{ key: "paddy", color: "rgb(251,247,176)", area: 2 }, { key: "levee", color: "rgb(144,73,11)", area: 1 }], null]);
  assert.equal(measurePaintedLandCovers(arrive(tileOf(), { failed: 1 })).unread, "part");
  assert.equal(measurePaintedLandCovers(arrive(null, { loaded: 0, failed: 1 })).unread, "all");
  assert.deepEqual(measurePaintedLandCovers(arrive(null, { loaded: 0, absent: 1 })).areas, []);
  assert.equal(measurePaintedLandCovers(arrive(null, { loaded: 0 })), null, "1 枚も返っていない所");
});

test("近い昔の水面: 「ここ」に色が無いときだけ、塗った中から探す。読めなかった枚が在れば、言わない", () => {
  const point = { lon: KonjakuGeo.longitude(CORNER.x + 128.5 / TILE, ZOOM), lat: KonjakuGeo.latitude(CORNER.y + 128.5 / TILE, ZOOM) }, NO_COLOR = { state: "empty", reason: "noClass" };
  const map = tileOf([168, 128, openWater]), { waterArea } = measurePaintedLandCovers(arrive(map)), find = (found, area = waterArea) => findOldWater({ point, landCover: NO_COLOR, ...found }, area);
  const { state, value } = find({});
  assert.equal(state, "ok");
  assert.ok(Math.abs(value.distance - 40 * KonjakuGeo.tileWidthM(point.lat, ZOOM) / TILE) < .01, `${value.distance}`);
  for (const landCover of [undefined, null, { state: "ok", value: paddy }, { state: "empty", reason: "unknownColor" }, { state: "absent" }, UNREAD]) assert.equal(find({ landCover }), null, JSON.stringify(landCover));
  assert.equal(find({ nearestWater: {} }), null, "もう見つけてある");
  assert.equal(find({}, null), null, "まだ塗っていない");
  assert.equal(find({}, measurePaintedLandCovers(arrive(map, { failed: 1 })).waterArea), null);
});

test("色の意味の行: 「ここ」が先で、残りは広い順。選んだあとに同じ色を 1 行にまとめ、入らなかった区分の数を返す", () => {
  const areas = [["low1", "緑", 1], ["water", "青", 5], ["low2", "緑", 3], ["sand", "茶", 4]].map(([key, color, area]) => ({ key, color, area }));
  assert.deepEqual(arrangeColorRows(areas, { currentKey: "low1", limit: 3 }), { rows: [{ color: "緑", keys: ["low1"] }, { color: "青", keys: ["water"] }, { color: "茶", keys: ["sand"] }], restCount: 1 });
  assert.deepEqual(arrangeColorRows(areas, { currentKey: null }), { rows: [{ color: "青", keys: ["water"] }, { color: "茶", keys: ["sand"] }, { color: "緑", keys: ["low2", "low1"] }], restCount: 0 });
  assert.deepEqual(arrangeColorRows(areas, { currentKey: "映っていない", limit: 1 }), { rows: [{ color: "青", keys: ["water"] }], restCount: 3 });
});
