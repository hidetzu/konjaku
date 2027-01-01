// 土地の高さを、段に分ける計算。
import { test } from "node:test";
import assert from "node:assert/strict";
import { combineHeightStates, toHeightLevels } from "../../../public/domain/land/elevation.js";

const BOUNDARIES = [10, 15, 20, 25, 30, 40, 50], levelsOf = (heights, boundaries = BOUNDARIES) => [...toHeightLevels(heights, boundaries)];

test("段: 境ちょうどは上の段。海より低い所はいちばん低い段、値の無い所は 0", () => {
  assert.deepEqual(levelsOf([NaN, -3, -0.01, 0, 9.99, 10, 14.99, 15, 20, 25, 30, 40, 49.99, 50, 3776]), [0, 1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 7, 7, 8, 8]);
});

test("段: 境が無ければ全部 1 段。境の数だけ増え、渡した物は変えない", () => {
  const heights = Object.freeze([NaN, -5, 0, 5]);
  assert.deepEqual([levelsOf(heights, []), levelsOf(heights, Object.freeze([0])), levelsOf([], BOUNDARIES)], [[0, 1, 1, 1], [0, 1, 2, 2], []]);
});

test("見せてよいか: 1 枚でも読めなければ見せない。次に、まだの枚。無い枚が混じるだけなら見せる", () => {
  for (const [states, expected] of [[["ok", "pending", "unreachable"], "unreachable"], [["ok", "pending", "absent"], "pending"], [["absent", "ok"], "ok"], [["absent", "absent"], "absent"], [[], "absent"]])
    assert.equal(combineHeightStates(states), expected, states.join());
});
