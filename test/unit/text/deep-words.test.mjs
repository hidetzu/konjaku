// くわしく画面の、節の最初に出す 1 文。ここの明治期、まわりの明治期、いちばん近い碑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameGapAsHere, listAreaShares, summarizeArea } from "../../../public/application/land/summarize-area.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createLandCoverMap, LAND_COVER, LEGEND, measureLandCover } from "../../../public/domain/land/land-cover.js";
import { toAreaMessage, toBorderMessage, toMonumentMessage, toNearJump, toPastJump, toPastMessage } from "../../../public/text/deep-words.js";
import { toAreaView } from "../../../public/text/land-names.js";
import { formatMessage } from "../../../public/text/format-message.js";

const { openWater, paddy, tidalFlatAndBeach, levee } = LAND_COVER, READ = { ok: 1, absent: 0, unreachable: 0 };
const rgbaOf = ({ color: { red, green, blue } }) => [red, green, blue, 255], NO_COLOR = [0, 0, 0, 0], OTHER_COLOR = [255, 0, 255, 255];
const areaOf = (tiles, ...runs) => {
  const pixels = runs.flatMap(([color, count]) => Array.from({ length: count }, () => (Array.isArray(color) ? color : rgbaOf(color))));
  return { ...measureLandCover([{ map: createLandCoverMap(pixels.flat(), pixels.length), left: 0, top: 0 }], { width: pixels.length, height: 1 }), tiles };
};
const here = (landCover) => createAnswer({ value: { key: landCover.key, isLine: landCover.isLine } });
const say = (area, landCover) => { const summary = summarizeArea({ area, landCover }); const message = summary && toAreaMessage(summary); return message && formatMessage(message, "ja"); };

test("まわり: 「も」は、ここと、いちばん広い区分が同じときだけ。水面と呼ぶのは、河川・湖沼・海面だけ", () => {
  const water = areaOf(READ, [openWater, 19], [paddy, 1]), field = areaOf(READ, [paddy, 4], [openWater, 1]);
  assert.equal(say(water, here(openWater)), "まわり約 1.2km × 0.8km も、95% が水面でした");
  assert.equal(say(water, here(paddy)), "まわり約 1.2km × 0.8km は、95% が水面でした");
  assert.equal(say(field, here(paddy)), "まわり約 1.2km × 0.8km も、80% が 田 でした");
  assert.equal(say(field, here(openWater)), "まわり約 1.2km × 0.8km は、80% が 田 でした");
  for (const landCover of LEGEND.filter(({ isLine }) => !isLine)) assert.equal(/水面でした/.test(say(areaOf(READ, [landCover, 1]), here(landCover))), landCover === openWater, landCover.key);
});

test("まわり: ここの区分を言えないとき、「も」と言わない", () => {
  for (const answer of [here(levee), createAnswer({ errorCode: "notFound" }), createAnswer({ errorCode: "serverError" }), { state: "empty", value: null, reason: "noClass" }])
    assert.equal(say(areaOf(READ, [paddy, 1]), answer), "まわり約 1.2km × 0.8km は、100% が 田 でした", answer.state);
});

test("まわり: 割合は、色の付いていない所も入れた全体の中。地図の無い枚、凡例に無い色、堤防は入れない", () => {
  const part = { ok: 1, absent: 1, unreachable: 0 };
  for (const [label, percent, area] of [["色の無い画素", 40, areaOf(READ, [paddy, 4], [openWater, 1], [NO_COLOR, 5])], ["色の無い所がいちばん広い", 27, areaOf(READ, [paddy, 27], [openWater, 8], [NO_COLOR, 65])],
    ["地図の無い枚", 80, areaOf(part, [paddy, 4], [openWater, 1])], ["凡例に無い色", 80, areaOf(READ, [paddy, 4], [openWater, 1], [OTHER_COLOR, 5])], ["堤防", 80, areaOf(READ, [paddy, 4], [openWater, 1], [levee, 15])]]) {
    assert.equal(say(area, here(paddy)), `まわり約 1.2km × 0.8km も、${percent}% が 田 でした`, label);
    assert.equal(say(area, here(openWater)), `まわり約 1.2km × 0.8km は、${percent}% が 田 でした`, label);
  }
});

test("まわり: 1 文の % は、一覧の同じ区分の % と同じ。一覧に出ないほど狭ければ、何も言わない", () => {
  for (let count = 1; count <= 400; count++) {
    const area = areaOf(READ, [paddy, count], [NO_COLOR, 400 - count]), row = toAreaView({ shares: listAreaShares(area) }).rows.find(({ landCover }) => landCover === paddy);
    assert.equal(say(area, here(paddy)), row ? `まわり約 1.2km × 0.8km も、${row.percent}% が 田 でした` : null, String(count));
  }
});

test("まわり: 同じ広さなら、ここと同じ区分を言う。ここがどちらでもなければ、凡例の順", () => {
  const half = areaOf(READ, [openWater, 1], [paddy, 1]);
  assert.equal(say(half, here(paddy)), "まわり約 1.2km × 0.8km も、50% が 田 でした");
  assert.equal(say(half, here(tidalFlatAndBeach)), "まわり約 1.2km × 0.8km は、50% が水面でした");
});

test("まわり: 100% と言うのは、本当に全部のときだけ。ほかの区分が 1 画素でも在れば 99% まで", () => {
  assert.equal(say(areaOf(READ, [openWater, 1000]), here(openWater)), "まわり約 1.2km × 0.8km も、100% が水面でした");
  for (const count of [999, 994]) assert.equal(say(areaOf(READ, [openWater, count], [paddy, 1]), here(openWater)), "まわり約 1.2km × 0.8km も、99% が水面でした");
});

test("まわり: 数えた所が、堤防を除いたまわりの半分に満たなければ、何も言わない", () => {
  const sayWith = (...rest) => say(areaOf(READ, [paddy, 5], ...rest), here(paddy));
  assert.equal(sayWith([OTHER_COLOR, 5]), "まわり約 1.2km × 0.8km も、100% が 田 でした");
  assert.equal(sayWith([OTHER_COLOR, 6]), null);
  assert.equal(sayWith([OTHER_COLOR, 5], [levee, 20]), "まわり約 1.2km × 0.8km も、100% が 田 でした", "堤防");
  const half = { ...areaOf({ ok: 1, absent: 1, unreachable: 0 }, [paddy, 5]), totalCount: 11 };   // 地図の無い枚
  assert.equal(say(half, here(paddy)), null);
});

test("まわり: わけが、ここと、まわりの全部とで同じか", () => {
  const noColor = { state: "empty", value: null, reason: "noClass" }, absent = createAnswer({ errorCode: "notFound" }), cut = createAnswer({ errorCode: "serverError" });
  const tilesOf = (ok, none, unreachable) => ({ ok, absent: none, unreachable }), GAP = [NO_COLOR, 4];
  for (const [label, area, landCover, isSame] of [
    ["色が無い", areaOf(tilesOf(4, 0, 0), GAP), noColor, true], ["まわりには色が在る", areaOf(tilesOf(4, 0, 0), GAP, [paddy, 1]), noColor, false],
    ["まわりに堤防が在る", areaOf(tilesOf(4, 0, 0), GAP, [levee, 1]), noColor, false], ["地図の無い枚も在る", areaOf(tilesOf(3, 1, 0), GAP), noColor, false],
    ["読めない枚も在る", areaOf(tilesOf(3, 0, 1), GAP), noColor, false], ["地図が無い", areaOf(tilesOf(0, 4, 0), GAP), absent, true], ["地図の在る枚も、色が無い", areaOf(tilesOf(1, 3, 0), GAP), absent, true], ["ほかは読めない", areaOf(tilesOf(0, 3, 1), GAP), absent, false],
    ["読めない", areaOf(tilesOf(0, 0, 4), GAP), cut, true], ["ここだけ読めない", areaOf(tilesOf(1, 0, 3), GAP), cut, false], ["ここは田", areaOf(tilesOf(4, 0, 0), GAP), here(paddy), false],
  ]) assert.equal(isSameGapAsHere({ area, landCover }), isSame, label);
});

test("昔: 水面と呼ぶのは、河川・湖沼・海面だけ。明治期を言えなければ写真のことを言い、写真も無ければ何も言わない", () => {
  const sayPast = (landCover, photoCount = 7) => { const message = toPastMessage(landCover, photoCount); return message && formatMessage(message, "ja"); };
  const answerOf = (landCover) => createAnswer({ value: landCover });
  assert.equal(sayPast(answerOf(openWater), 0), "水面だった所の、明治期から今まで");
  assert.equal(sayPast(answerOf(paddy)), "田 だった所の、明治期から今まで");
  for (const landCover of LEGEND.filter(({ isLine }) => !isLine)) assert.equal(/^水面だった/.test(sayPast(answerOf(landCover))), landCover === openWater, landCover.key);
  for (const answer of [answerOf(levee), createAnswer({ errorCode: "notFound" }), createAnswer({ errorCode: "serverError" }), { state: "empty", value: null, reason: "noClass" }])
    assert.deepEqual([sayPast(answer), sayPast(answer, 0)], ["空中写真で見る、昔から今まで", null], answer.state);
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

test("境目: 方角と距離と、両側の区分。数で言えない近さなら、方角も言わない", () => {
  const sayBorder = (distance) => formatMessage(toBorderMessage({ displacement: { distance, direction: "N" }, from: { key: "formerWater" }, to: { key: "waterBody" } }), "ja");
  assert.equal(sayBorder(140), "北へ 140m に、「旧水部」と「水部」の境目があります。");
  assert.equal(sayBorder(3), "すぐそばに、「旧水部」と「水部」の境目があります。");
});

test("節へ動く行: 明治期と言うのは、面の区分を言えるときだけ。写真も碑も無ければ、節に在る物だけを言う", () => {
  const sayJump = (message) => formatMessage(message, "ja"), missing = createAnswer({ errorCode: "serverError" });
  assert.deepEqual([[createAnswer({ value: paddy }), 0], [createAnswer({ value: levee }), 3], [missing, 3], [missing, 0]].map((given) => sayJump(toPastJump(...given))),
    ["明治期から今までの移り変わり", "昔から今までの移り変わり", "昔から今までの移り変わり", "明治期の地図と、空中写真"]);
  const near = (distance) => sayJump(toNearJump({ displacement: { distance, direction: "NW" } }));
  assert.deepEqual([near(349), near(2), sayJump(toNearJump(undefined))], ["いちばん近い碑、北西へ 350m", "いちばん近い碑、すぐそば", "碑と、土地の境目"]);
});
