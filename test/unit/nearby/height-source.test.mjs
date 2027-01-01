// 散歩道の近くで重ねる、土地の高さ。どの散歩道で出すか、1 枚を読んで段に分けるところ、読めないとき。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHeightSource } from "../../../public/application/nearby/height-source.js";
import { createAnswer } from "../../../public/domain/answer.js";

const CELL = { bounds: { northWest: { lon: 136.66, lat: 36.57 }, southEast: { lon: 136.68, lat: 36.55 } }, zoom: 14 }, BOUNDARIES = [10, 15];
const readWith = (map, asked = []) => createHeightSource({ readWithin: async (bounds, { zoom, onMap }) => { asked.push({ bounds, zoom }); onMap(map); return { state: "ok", errorCode: null }; } }).readLevels(CELL, BOUNDARIES);

test("段の境が在るのは、決めてある散歩道だけ", () => {
  const { findBoundaries } = createHeightSource(null);
  assert.deepEqual(findBoundaries("kanazawa"), [10, 15, 20, 25, 30, 40, 50]);
  for (const walkId of ["fukagawa", undefined]) assert.equal(findBoundaries(walkId), null, String(walkId));
});

test("1 枚を、渡した範囲と段で 1 回だけ読み、段に分ける", async () => {
  const asked = [], found = await readWith(createAnswer({ value: { bounds: CELL.bounds, heights: Float32Array.of(-1, 10, 20, NaN) } }), asked);
  assert.deepEqual([found.state, [...found.levels]], ["ok", [1, 2, 3, 0]]);
  assert.deepEqual(asked, [CELL]);
});

test("1 枚でも読めなければ、まとめて「読めない」。無い枚が混じるだけなら、見せてよい", () => {
  const { combineStates } = createHeightSource(null);
  assert.deepEqual([["ok", "unreachable"], ["ok", "absent"], ["ok", "pending"]].map(combineStates), ["unreachable", "ok", "pending"]);
});

test("無い枚と読めない枚は、状態だけを渡す", async () => {
  assert.deepEqual(await readWith(createAnswer({ errorCode: "notFound" })), { state: "absent", levels: null });
  assert.deepEqual(await readWith(createAnswer({ errorCode: "serverError" })), { state: "unreachable", levels: null });
});
