// くわしく画面の、節の最初に出す 1 文。まわりの明治期と、いちばん近い碑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeArea } from "../../../public/application/land/summarize-area.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createLandCoverMap, LAND_COVER, LEGEND, measureLandCover } from "../../../public/domain/land/land-cover.js";
import { toAreaMessage, toMonumentMessage } from "../../../public/text/deep-words.js";
import { formatMessage } from "../../../public/text/format-message.js";

const { openWater, paddy, tidalFlatAndBeach, levee } = LAND_COVER, READ = { ok: 1, absent: 0, unreachable: 0 };
const rgbaOf = ({ color: { red, green, blue } }) => [red, green, blue, 255], NO_COLOR = [0, 0, 0, 0], OTHER_COLOR = [255, 0, 255, 255];
const areaOf = (tiles, ...runs) => {
  const pixels = runs.flatMap(([color, count]) => Array.from({ length: count }, () => (Array.isArray(color) ? color : rgbaOf(color))));
  return { ...measureLandCover([{ map: createLandCoverMap(pixels.flat(), pixels.length), left: 0, top: 0 }], { width: pixels.length, height: 1 }), tiles };
};
const here = (landCover) => createAnswer({ value: { key: landCover.key, isLine: landCover.isLine } });
const say = (area, landCover) => { const summary = summarizeArea({ area, landCover }); return summary && formatMessage(toAreaMessage(summary), "ja"); };

test("まわり: 「も」は、ここと、いちばん広い区分が同じときだけ。水面と呼ぶのは、河川・湖沼・海面だけ", () => {
  const water = areaOf(READ, [openWater, 19], [paddy, 1]), field = areaOf(READ, [paddy, 4], [openWater, 1]);
  assert.equal(say(water, here(openWater)), "明治期は、まわり約 1.2km × 0.8km も、95% が水面でした");
  assert.equal(say(water, here(paddy)), "明治期、まわり約 1.2km × 0.8km は、95% が水面でした");
  assert.equal(say(field, here(paddy)), "明治期は、まわり約 1.2km × 0.8km も、80% が 田 でした");
  assert.equal(say(field, here(openWater)), "明治期、まわり約 1.2km × 0.8km は、80% が 田 でした");
  for (const landCover of LEGEND.filter(({ isLine }) => !isLine)) assert.equal(/水面でした/.test(say(areaOf(READ, [landCover, 1]), here(landCover))), landCover === openWater, landCover.key);
});

test("まわり: ここの区分を言えないとき、「も」と言わない", () => {
  for (const answer of [here(levee), createAnswer({ errorCode: "notFound" }), createAnswer({ errorCode: "serverError" }), { state: "empty", value: null, reason: "noClass" }])
    assert.equal(say(areaOf(READ, [paddy, 1]), answer), "明治期、まわり約 1.2km × 0.8km は、100% が 田 でした", answer.state);
});

test("まわり: 分母は面の区分だけ。数えられない所が混じれば、色の付いた所では、と言う", () => {
  const part = { ok: 1, absent: 1, unreachable: 0 };
  for (const [label, area] of [["色の無い画素", areaOf(READ, [paddy, 4], [openWater, 1], [NO_COLOR, 15])], ["地図の無い枚", areaOf(part, [paddy, 4], [openWater, 1])],
    ["凡例に無い色", areaOf(READ, [paddy, 4], [openWater, 1], [OTHER_COLOR, 15])]]) {
    assert.equal(say(area, here(paddy)), "明治期は、まわり約 1.2km × 0.8km も、色の付いた所では、80% が 田 でした", label);
    assert.equal(say(area, here(openWater)), "明治期、まわり約 1.2km × 0.8km は、色の付いた所では、80% が 田 でした", label);
  }
  const water = areaOf(part, [openWater, 1]);
  assert.equal(say(water, here(openWater)), "明治期は、まわり約 1.2km × 0.8km も、色の付いた所では、100% が水面でした");
  assert.equal(say(water, here(paddy)), "明治期、まわり約 1.2km × 0.8km は、色の付いた所では、100% が水面でした");
  assert.equal(say(areaOf(READ, [paddy, 4], [openWater, 1], [levee, 15]), here(paddy)), "明治期は、まわり約 1.2km × 0.8km も、80% が 田 でした", "堤防");
});

test("まわり: 同じ広さなら、ここと同じ区分を言う。ここがどちらでもなければ、凡例の順", () => {
  const half = areaOf(READ, [openWater, 1], [paddy, 1]);
  assert.equal(say(half, here(paddy)), "明治期は、まわり約 1.2km × 0.8km も、50% が 田 でした");
  assert.equal(say(half, here(tidalFlatAndBeach)), "明治期、まわり約 1.2km × 0.8km は、50% が水面でした");
});

test("まわり: 1 枚でも読めないか、面の区分が無ければ、何も言わない", () => {
  for (const [label, area] of [["一部が読めない", areaOf({ ok: 8, absent: 0, unreachable: 1 }, [paddy, 1])], ["色が無い", areaOf(READ, [NO_COLOR, 1])],
    ["堤防だけ", areaOf(READ, [levee, 1])], ["凡例に無い色だけ", areaOf(READ, [OTHER_COLOR, 1])]]) assert.equal(say(area, here(paddy)), null, label);
});

test("碑: いちばん近い碑の、方角、距離、名。数で言えない近さなら、方角も言わない", () => {
  const sayMonument = (distance, direction, name = "波除碑") => formatMessage(toMonumentMessage({ subject: { name, builtYear: 1794 }, displacement: { distance, direction } }), "ja");
  assert.equal(sayMonument(1523, "N"), "いちばん近い碑は、北へ 1.5km の「波除碑」");
  assert.equal(sayMonument(349, "SW"), "いちばん近い碑は、南西へ 350m の「波除碑」");
  assert.equal(sayMonument(5, "E"), "いちばん近い碑は、東へ 10m の「波除碑」");
  assert.equal(sayMonument(4.9, "E"), "いちばん近い碑は、すぐそばの「波除碑」");
  assert.equal(sayMonument(0, null), "いちばん近い碑は、すぐそばの「波除碑」");
  assert.equal(sayMonument(120, "NE", "三陸大海嘯<br>溺死者・諸精霊供養搭<br>"), "いちばん近い碑は、北東へ 120m の「三陸大海嘯 溺死者・諸精霊供養搭」");
});
