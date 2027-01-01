// 答えの形を見る部品が、約束と違う所を見つけること。本物・作り物・保存した返事に当てるのは、外から読むリポジトリの検査
import { test } from "node:test";
import assert from "node:assert/strict";
import { findShapeFault } from "../answer-shape.mjs";

const answer = (source, more) => ({ state: "ok", value: 1, reason: null, errorCode: null, source, asOf: null, basis: "measured", evidence: null, ...more });
const TILE = "https://example.test/1.png", READ = { tile: TILE, zoom: 16, code: "10301" }, PIXEL = { tile: TILE, pixel: [58217, 25807, 0, 255] };
const HEIGHT = { ...PIXEL, raw: "3.2", meshMeters: 5 }, EMPTY = { state: "empty", value: null }, UNREAD = { state: "unreachable", value: null, evidence: { status: 500 }, errorCode: "serverError" };

test("合っている形は、わけを返さない", () => {
  for (const [source, more] of [["landform", { evidence: READ }], ["landform", { ...EMPTY, reason: "noClass", evidence: { ...READ, code: null } }], ["landform", UNREAD], ["landCover", { asOf: "meiji", evidence: PIXEL }], ["elevation", { evidence: HEIGHT }], ["elevation", { ...EMPTY, reason: "noValue" }],
    ["elevation", { ...UNREAD, errorCode: "badResponse", evidence: null }], ["soil", { state: "absent", value: null, errorCode: "notFound", evidence: { status: 404 } }], ["monuments", { asOf: "2026-08-31", evidence: { status: 200 } }], ["addressSearch", {}]])
    assert.equal(findShapeFault(answer(source, more), source), null, `${source} ${JSON.stringify(more)}`);
});

test("約束と違う所を、1 つずつ見つける", () => {
  const { asOf, ...noDate } = answer("landform", { evidence: READ });
  for (const [source, given, why] of [
    ["sea", answer("sea"), "知らない取得先"], ["monuments", answer("monuments", { evidence: { status: 200 } }), "いつの物か"], ["landform", null, "答えの欄"], ["landform", noDate, "答えの欄"], ["landform", { ...noDate, asOf, more: 1 }, "答えの欄"],
    ["landform", answer("landCover", { evidence: READ }), "取得先の名"], ["landCover", answer("landCover", { evidence: PIXEL }), "いつの物か"], ["landform", answer("landform", { evidence: READ, basis: "estimated" }), "いつの物か"],
    ["monuments", answer("monuments", { state: "absent", value: null, errorCode: "notFound" }), "起きない状態"], ["landform", answer("landform", { state: "partial", errorCode: "timeout" }), "起きない状態"],
    ["landform", answer("landform", { value: null, evidence: READ }), "値の在る無し"], ["landform", answer("landform", { ...UNREAD, value: 1 }), "値の在る無し"],
    ["photos", answer("photos", { ...EMPTY, reason: "noClass" }), "わけの名"], ["landform", answer("landform", { reason: "noClass", evidence: READ }), "わけの名"],
    ["landform", answer("landform", { ...UNREAD, errorCode: "timout" }), "読めないわけの名"], ["landform", answer("landform", { ...UNREAD, errorCode: "notFound" }), "読めないわけの名"], ["landform", answer("landform", { evidence: READ, errorCode: "timeout" }), "読めないわけの名"],
    ["landform", answer("landform"), "記録の在る無し"], ["elevation", answer("elevation", { ...EMPTY, reason: "noValue", evidence: HEIGHT }), "記録の在る無し"], ["landform", answer("landform", { ...UNREAD, errorCode: "badResponse", evidence: null }), "記録の在る無し"], ["elevation", answer("elevation", { ...UNREAD, evidence: null }), "記録の在る無し"],
    ["soil", answer("soil", { evidence: { status: 200, tile: TILE } }), "記録の項目"], ["landform", answer("landform", { evidence: { tile: TILE, zoom: 16 } }), "記録の項目"],
    ["landform", answer("landform", { evidence: { ...READ, tile: "1.png" } }), "記録の tile"], ["landform", answer("landform", { evidence: { ...READ, zoom: "16" } }), "記録の zoom"], ["landform", answer("landform", { evidence: { ...READ, code: 10301 } }), "記録の code"],
    ["landCover", answer("landCover", { asOf: "meiji", evidence: { ...PIXEL, pixel: [1, 1, 256, 0] } }), "記録の pixel"], ["elevation", answer("elevation", { evidence: { ...HEIGHT, raw: 3.2 } }), "記録の raw"], ["elevation", answer("elevation", { evidence: { ...HEIGHT, meshMeters: 7 } }), "記録の meshMeters"], ["walks", answer("walks", { evidence: { status: "200" } }), "記録の status"],
  ]) assert.match(findShapeFault(given, source) ?? "（見つからない）", new RegExp(why), JSON.stringify(given));
});
