// 明治期の色の一覧。いまの地図画面の凡例の計算と、同じ並びと色になるかも比べる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { listLandCoverRows } from "../../../public/application/land/land-cover-rows.js";
import { LAND_COVER, LEGEND, createLandCoverMap, measureLandCover } from "../../../public/domain/land/land-cover.js";
import { select } from "../../../public/domain/land/legend.js";

// 横に並べた画素から、高さ 1 の 1 枚を作る。null は、色の無い画素
const mapOf = (...landCovers) => createLandCoverMap(Uint8ClampedArray.from(landCovers.flatMap((landCover) => landCover ? [landCover.color.red, landCover.color.green, landCover.color.blue, 255] : [0, 0, 0, 0])), landCovers.length);
const { paddy, openWater, levee, wetland } = LAND_COVER;
const rowsOf = (parts, size, currentKey = null) => listLandCoverRows(parts, size, { currentKey }).map(({ color, keys, isCurrent }) => [color, keys.join(), isCurrent]);

test("いまいる所が先頭、残りは広い順。線で描かれた物も並ぶ。色の無い画素と、映っていない画素は数えない", () => {
  const parts = [{ map: mapOf(wetland, wetland, wetland, paddy, paddy, null), left: -2, top: 0 }, { map: mapOf(openWater, openWater, openWater, levee, levee, levee, levee, paddy), left: 4, top: 0 }], size = { width: 11, height: 1 };
  // 映っているのは、湿地 1・田 2・水面 3・堤防 4
  const [water, rice, bank, wet] = [["rgb(147,200,254)", "openWater"], ["rgb(251,247,176)", "paddy"], ["rgb(144,73,11)", "levee"], ["rgb(200,200,228)", "wetland"]];
  assert.deepEqual(rowsOf(parts, size), [[...bank, false], [...water, false], [...rice, false], [...wet, false]]);
  assert.deepEqual(rowsOf(parts, size, "paddy"), [[...rice, true], [...bank, false], [...water, false], [...wet, false]]);
  assert.deepEqual(rowsOf(parts, size, "peatland"), rowsOf(parts, size), "映っていない区分を足した");
  assert.deepEqual([rowsOf([], size, "paddy"), rowsOf([{ map: mapOf(null), left: 0, top: 0 }], size)], [[], []]);
});

test("どの区分にいても、いまの凡例と同じ並びと色。広さが同じでも替わらない", () => {
  const pixels = LEGEND.flatMap((landCover, i) => Array(i % 4 + 1).fill(landCover)), parts = [{ map: mapOf(...pixels), left: 0, top: 0 }], size = { width: pixels.length, height: 1 };
  const { shares, lines } = measureLandCover(parts, size), seen = new Map([...shares, ...lines].map(({ landCover, pixelCount }) => [landCover.key, pixelCount]));
  for (const current of [null, ...LEGEND.map(({ key }) => key)]) {
    const expected = select(seen, current).show.map((key) => { const { red, green, blue } = LAND_COVER[key].color; return [`rgb(${red},${green},${blue})`, key, key === current]; });
    assert.equal(expected.length, LEGEND.length); assert.deepEqual(rowsOf(parts, size, current), expected, current);
  }
});
