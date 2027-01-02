// くわしく画面の、一帯の割合と、下に出す断り。
import { test } from "node:test";
import assert from "node:assert/strict";
import { listAreaShares } from "../../../public/application/land/summarize-area.js";
import { LAND_COVER } from "../../../public/domain/land/land-cover.js";
import { areaCountNote } from "../../../public/text/answer.js";
import { toAreaView } from "../../../public/text/land-names.js";

const { paddy, openWater, wetland, thatchGrass, levee } = LAND_COVER;
const BASE = "約 1.2km × 0.8km を数えた割合です。", OPEN = { shares: [{ landCover: paddy, pixelCount: 1000 }], lines: [], pixelCount: 1000, noClassCount: 0, unknownColorCount: 0, tiles: { ok: 1, absent: 0, unreachable: 0 } };
const levees = [{ landCover: levee, pixelCount: 1 }], ONE_OMITTED = "0.5% 未満の 1 区分は、省いています。", LEVEE_NOTE = "堤防も描かれています。線なので、割合に入れていません。";
/** 面の区分の画素の数と、ほかの数から、一帯の答えを作る */
const areaOf = (counts, more = {}) => ({ ...OPEN, shares: counts.map(([landCover, pixelCount]) => ({ landCover, pixelCount })), pixelCount: counts.reduce((sum, [, count]) => sum + count, 0), ...more });
const viewOf = (area) => toAreaView({ shares: listAreaShares(area) }), noteOf = (area) => areaCountNote(area, viewOf(area)), rowsOf = (area) => viewOf(area).rows.map(({ name, percent }) => `${name} ${percent}`);

test("数えた広さはいつも言う。ほかの断りは、在るときだけ、決まった順で続ける", () => {
  assert.equal(noteOf(OPEN), BASE);
  assert.equal(noteOf({ ...OPEN, noClassCount: 1000 }), `${BASE}色の付いていない所は、何も無かったという意味ではありません。`);
  assert.equal(noteOf({ ...OPEN, noClassCount: 1 }), `${BASE}色の付いていない所は、0.5% 未満なので省いています。`);
  assert.equal(noteOf(areaOf([[paddy, 996], [openWater, 4]])), BASE + ONE_OMITTED);
  assert.deepEqual([5, 6].map((unknownColorCount) => noteOf({ ...OPEN, unknownColorCount })), [BASE, `${BASE}区分を読み取れない色の所は、数えていません。`], "0.5% からは言う");
  assert.equal(noteOf({ ...OPEN, lines: levees }), BASE + LEVEE_NOTE);
  assert.equal(noteOf(areaOf([[paddy, 996], [openWater, 4]], { noClassCount: 1000, lines: levees, unknownColorCount: 20, tiles: { ok: 1, absent: 1, unreachable: 0 } })),
    `${BASE}色の付いていない所は、何も無かったという意味ではありません。${ONE_OMITTED}この地図が作られていない所は、数えていません。区分を読み取れない色の所は、数えていません。${LEVEE_NOTE}`);
});

test("割合は、色の付いていない所も入れて 100%。その所を先頭に置き、続きは広い順", () => {
  assert.deepEqual(rowsOf(areaOf([[openWater, 21], [thatchGrass, 13]], { noClassCount: 66 })), ["色の付いていない所 66", "河川・湖沼・海面 21", "茅 13"]);
  assert.deepEqual(rowsOf(OPEN), ["田 100"]);
});

test("割合に、堤防と、地図の無い枚と、読み取れない色を混ぜない", () => {
  assert.deepEqual(rowsOf(areaOf([[paddy, 50]], { noClassCount: 50, lines: levees, unknownColorCount: 900, tiles: { ok: 1, absent: 3, unreachable: 0 }, totalCount: 9999 })), ["色の付いていない所 50", "田 50"]);
});

test("割合は、丸めた % にする。0.5% に足りない区分は出さない", () => {
  const { rows, ...rest } = toAreaView({ shares: [{ landCover: paddy, ratio: .9912 }, { landCover: openWater, ratio: .005 }, { landCover: wetland, ratio: .004 }] });
  assert.deepEqual([rows.map(({ name, percent }) => [name, percent]), rest], [[["田", 99], ["河川・湖沼・海面", 1]], { omittedCount: 1, blank: null, minPercent: .5 }]);
});
