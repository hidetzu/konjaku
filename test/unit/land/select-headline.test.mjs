// 見出しに使う資料の選び方（public/domain/land/select-headline.js）。地形 7 × 明治期 6 の 42 通りと、まだ届かない 14 通り。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuSelectHeadline, KonjakuAnswerType } = loadScript(["domain/answer.js", "domain/land/select-headline.js"]);
const { selectHeadline } = KonjakuSelectHeadline, { createAnswer } = KonjakuAnswerType;
const natural = { key: "terrace", displayKey: "terrace" }, artificial = createAnswer({ state: "absent" });
const paddy = { key: "paddy", displayKey: "paddy", isLine: false }, levee = { key: "levee", displayKey: "levee", isLine: true };
const LANDFORMS = {
  detailed: createAnswer({ state: "ok", value: { natural, artificial, isCoarse: false } }),
  isWide: createAnswer({ state: "ok", value: { natural, artificial, isCoarse: true } }),
  "詳しい・人工を読めない": createAnswer({ state: "partial", reason: "artificialUnread", value: { natural, artificial, isCoarse: false } }),
  "広い・人工を読めない": createAnswer({ state: "partial", reason: "artificialUnread", value: { natural, artificial, isCoarse: true } }),
  noClass: createAnswer({ state: "empty", reason: "noClass" }),
  noMap: createAnswer({ state: "absent" }),
  failed: createAnswer({ state: "unreachable", reason: "tileUnread" }),
};
const LAND_COVERS = {
  surface: createAnswer({ state: "ok", value: paddy }),
  line: createAnswer({ state: "ok", value: levee }),
  colorless: createAnswer({ state: "empty", reason: "noClass" }),
  noMap: createAnswer({ state: "absent" }),
  failed: createAnswer({ state: "unreachable", reason: "tileUnread" }),
  unknownColor: createAnswer({ state: "empty", reason: "unknownColor" }),
};
const COLUMNS = Object.keys(LAND_COVERS);
// 1 列が、明治期の 面・線・色なし・地図なし・読めない・読み取れない色。「資料: 下で言うこと」
const DETAILED = ["landCover:", "landform: line", "landform: noClass", "landform: absent", "landform: unread", "landform: unknownColor"];
const COARSE = ["landCover: coarse", "landform: line coarse", "landform: noClass coarse", "landform: absent coarse", "landform: unread coarse", "landform: unknownColor coarse"];
const MISSING = ["landCover: noLandform", "null: noLandform", "null: noLandform", "null: noLandform", "null: noLandform unread", "null: noLandform"];
const EXPECTED = {
  detailed: DETAILED, isWide: COARSE, "詳しい・人工を読めない": DETAILED, "広い・人工を読めない": COARSE, noClass: MISSING, noMap: MISSING,
  failed: ["landCover: landformUnread", "null: landformUnread", "null: landformUnread", "null: landformUnread", "null: bothUnread", "null: landformUnread"],
};

test("42 通りで、見出しに使う資料と、下で言うことが決まったとおり", () => {
  let count = 0;
  for (const [row, landform] of Object.entries(LANDFORMS)) COLUMNS.forEach((column, i) => {
    const { from, value, other, gaps } = selectHeadline(landform, LAND_COVERS[column]), label = `${row}・${column}`;
    assert.equal(`${from}: ${gaps.join(" ")}`.trimEnd(), EXPECTED[row][i], label);
    const { value: reading } = landform, { value: drawn } = LAND_COVERS[column];
    assert.equal(value, from === "landCover" ? drawn : from === "landform" ? natural : null, label);
    assert.equal(other, from === "landCover" ? reading?.natural ?? null : drawn, `${label}: 使わなかったほう`);
    count++;
  });
  assert.equal(count, 42);
});

test("どちらかがまだ届いていなければ、14 通りとも決めない", () => {
  const waiting = [...Object.values(LANDFORMS).map((landform) => [landform, null]), ...Object.values(LAND_COVERS).map((landCover) => [null, landCover]), [null, null]];
  assert.equal(waiting.length, 14);
  for (const [landform, landCover] of waiting) assert.equal(selectHeadline(landform, landCover), null);
});

test("凡例に無い色は、読めなかった答えとして届いても「どちらも読めない」にしない", () => {
  const unknown = createAnswer({ state: "unreachable", reason: "unknownColor" });
  assert.deepEqual([...selectHeadline(LANDFORMS.detailed, unknown).gaps], ["unknownColor"]);
  assert.deepEqual([...selectHeadline(LANDFORMS.failed, unknown).gaps], ["landformUnread"]);
});
