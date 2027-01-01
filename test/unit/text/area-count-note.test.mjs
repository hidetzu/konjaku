// くわしく画面の、一帯の割合と、下に出す断り。
import { test } from "node:test";
import assert from "node:assert/strict";
import { LAND_COVER } from "../../../public/domain/land/land-cover.js";
import { areaCountNote } from "../../../public/text/answer.js";
import { toAreaView } from "../../../public/text/land-names.js";

const { paddy, openWater, wetland, reedBed, levee } = LAND_COVER;
const BASE = "約 1.2km × 0.8km で数えた 1,234,567 画素の割合です。", OPEN = { shares: [{ landCover: paddy, ratio: 1 }], lines: [], pixelCount: 1234567, noClassCount: 0 };
const small = [openWater, wetland, reedBed].map((landCover) => ({ landCover, ratio: .004 })), lines = [{ landCover: levee, pixelCount: 1 }];

test("分母はいつも言う。ほかの断りは、在るときだけ、決まった順で続ける", () => {
  const note = (more = {}) => { const area = { ...OPEN, ...more }; return areaCountNote(area, toAreaView(area)); };
  assert.equal(note(), BASE);
  assert.equal(note({ noClassCount: 1 }), `${BASE}ほかに、色の付いていない画素が 1 ありました。「何も無かった」という意味ではありません。`);
  assert.equal(note({ shares: [...OPEN.shares, small[0]] }), `${BASE}0.5% 未満の 1 区分は、省いています。`);
  assert.equal(note({ lines }), `${BASE}堤防も描かれています。線なので、割合に入れていません。`);
  assert.equal(note({ noClassCount: 98765, shares: [...OPEN.shares, ...small], pixelCount: 1, lines }),
    "約 1.2km × 0.8km で数えた 1 画素の割合です。ほかに、色の付いていない画素が 98,765 ありました。「何も無かった」という意味ではありません。0.5% 未満の 3 区分は、省いています。堤防も描かれています。線なので、割合に入れていません。");
});

test("割合は、名と、丸めた % にする。0.5% に足りない区分は出さない", () => {
  assert.deepEqual(toAreaView({ shares: [{ landCover: paddy, ratio: .9912 }, { landCover: openWater, ratio: .005 }, small[1]] }), { rows: [{ name: "田", percent: 99 }, { name: "河川・湖沼・海面", percent: 1 }], omittedCount: 1, minPercent: .5 });
});
