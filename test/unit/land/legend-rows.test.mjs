// 色の説明の行。まとめ方と並び。前の、区分ごとに選ぶ計算とも、本物の表で比べる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupLegendRows } from "../../../public/domain/land/legend-rows.js";
import { LANDFORMS, LAND_COLORS, findLandType, findLandformColor } from "../../../public/domain/land/landform.js";
import { LAND_COVERS, findLandCoverColor } from "../../../public/domain/land/land-cover.js";
import { SWALE } from "../../../public/domain/land/land-cover-classes.js";
import { findLandCoverName } from "../../../public/text/land-names.js";
import { select } from "../../../public/domain/land/legend.js";

const groupLandforms = (areas, currentKey) => groupLegendRows(areas, { currentKey, findGroup: findLandType, findColor: findLandformColor });
const groupLandCovers = (areas, currentKey) => groupLegendRows(areas, { currentKey, findColor: findLandCoverColor });
const typeByColor = new Map(Object.entries(LAND_COLORS).map(([landType, color]) => [color, landType]));

test("地形の色は、theme.css の --land- の 7 つと、名も値も同じ。明るい画面と暗い画面で替えていない", () => {
  const css = readFileSync(new URL("../../../public/pages/theme.css", import.meta.url), "utf8");
  assert.deepEqual([...css.matchAll(/--land-([\w-]+):([^;]+);/g)].map(([, landType, color]) => [landType, color]), Object.entries(LAND_COLORS));
  assert.equal(typeByColor.size, 7, "種類が違うのに、同じ色が在る（地図で見分けられない）");
  for (const { key, landType } of LANDFORMS) assert.deepEqual([findLandType(key), findLandformColor(key)], [landType, LAND_COLORS[landType]], key);
});

test("明治期の色は、まだ画面が使う表と同じ。14 とも違う色", () => {
  assert.deepEqual(LAND_COVERS.map(({ landCover: { key } }) => [findLandCoverName(key), findLandCoverColor(key)]), SWALE.map(({ name, rgb }) => [name, `rgb(${rgb.join()})`]));
  assert.equal(new Set(LAND_COVERS.map(({ landCover }) => findLandCoverColor(landCover.key))).size, 14);
});

test("知らないキーの色は、null", () => {
  for (const unknown of ["旧水部", "constructor", "", null, undefined]) assert.deepEqual([findLandType(unknown), findLandformColor(unknown), findLandCoverColor(unknown)], [null, null, null], String(unknown));
  assert.deepEqual([findLandformColor("paddy"), findLandCoverColor("terrace")], [null, null], "地形と明治期を取り違えた");
});

const read = (areas, currentKey = null) => groupLandforms(areas, currentKey).map(({ color, keys, isCurrent }) => `${isCurrent ? "*" : ""}${typeByColor.get(color)} ${keys.join(",")}`);

test("同じ土地の種類を 1 行にまとめ、広さの合計が大きい順に並べる。中の区分は、広い順", () => {
  // low は 1 つずつなら terrace より狭いが、合わせると広い
  assert.deepEqual(read([["shallowDepression", 2], ["terrace", 5], ["floodAndCoastalPlain", 4], ["waterBody", 1]]), ["low floodAndCoastalPlain,shallowDepression", "terrace terrace", "water waterBody"]);
  assert.deepEqual(read(new Map([["waterBody", 3], ["terrace", 5]])), ["terrace terrace", "water waterBody"], "Map でも同じ");
});

test("種類が違えば、同じ色を渡しても、別の行のまま。まとめる物を渡さなければ、1 区分 1 行", () => {
  const areas = [["terrace", 5], ["floodAndCoastalPlain", 4], ["backswamp", 3]], findColor = () => "#000000";
  assert.deepEqual(groupLegendRows(areas, { currentKey: null, findGroup: findLandType, findColor }).map(({ keys }) => keys), [["floodAndCoastalPlain", "backswamp"], ["terrace"]]);
  assert.deepEqual(groupLegendRows(areas, { currentKey: null, findColor }).map(({ keys }) => keys), [["terrace"], ["floodAndCoastalPlain"], ["backswamp"]]);
});

test("いまいる所の行が必ず先頭で、その中でも先頭。同じ行のほかの区分は、広い順のまま", () => {
  assert.deepEqual(read([["terrace", 9], ["floodAndCoastalPlain", 4], ["backswamp", 3], ["shallowDepression", 1], ["waterBody", 99]], "shallowDepression"),
    ["*low shallowDepression,floodAndCoastalPlain,backswamp", "water waterBody", "terrace terrace"]);
});

test("いまいる所が分からないか、映っていなければ、足さない", () => {
  for (const currentKey of [null, undefined, "sandDune", "lake"]) assert.deepEqual(read([["terrace", 1], ["waterBody", 2]], currentKey), ["water waterBody", "terrace terrace"]);
  assert.deepEqual(groupLandCovers([["paddy", 1], ["wetland", 2]], "levee").map(({ keys, isCurrent }) => [...keys, isCurrent]), [["wetland", false], ["paddy", false]]);
});

test("合計が同じなら、いちばん広い区分を比べる。それも同じなら、渡された順。1 つも無ければ、空", () => {
  assert.deepEqual(read([["floodAndCoastalPlain", 2], ["shallowDepression", 2], ["waterBody", 4]]), ["water waterBody", "low floodAndCoastalPlain,shallowDepression"]);
  assert.deepEqual(read([["waterBody", 3], ["terrace", 3], ["sandDune", 3]]), ["water waterBody", "terrace terrace", "sand sandDune"]);
  assert.deepEqual(read([]), []);
});

test("色の無いキーは、行にしない。いまいる所として渡されても", () => {
  for (const unknown of ["旧水部", "constructor", "", null]) {
    assert.deepEqual(read([[unknown, 9], ["terrace", 1]], unknown), ["terrace terrace"]);
    assert.deepEqual(groupLandCovers([[unknown, 9], ["paddy", 1]], unknown).map(({ keys }) => keys), [["paddy"]]);
  }
});

// 決まった並びの乱数。毎回同じ場面になる
const createRandom = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const createScenes = (allKeys) => {
  const random = createRandom(7);
  return Array.from({ length: 3000 }, (_, i) => {
    const areas = allKeys.filter(() => random() < 0.3).map((key) => [key, Math.ceil(random() * 40)]);
    return { areas, currentKey: i % 3 ? areas[Math.floor(random() * areas.length)]?.[0] ?? null : null };
  });
};

test("地形の 36 区分で、前の選び方と比べる: 区分は抜けず、先頭の行も、行の中の順も同じ。替わるのは、行の順だけ", () => {
  const landTypeOf = new Map(LANDFORMS.map(({ key, landType }) => [key, landType]));
  let reordered = 0;
  for (const { areas, currentKey } of createScenes([...landTypeOf.keys()])) {
    const scene = JSON.stringify({ areas, currentKey }), old = select(areas, currentKey).show, rows = groupLandforms(areas, currentKey).map((row) => ({ ...row, landType: typeByColor.get(row.color) })), oldTypes = [...new Set(old.map((key) => landTypeOf.get(key)))];
    assert.equal(JSON.stringify({ areas, currentKey }), scene, "渡した並びを変えた");
    assert.deepEqual(rows.map(({ landType }) => landType).sort(), [...oldTypes].sort(), scene);
    for (const { landType, keys } of rows) assert.deepEqual(keys, old.filter((key) => landTypeOf.get(key) === landType), scene);
    assert.deepEqual(rows.filter(({ isCurrent }) => isCurrent).map(({ keys }) => keys[0]), currentKey ? [currentKey] : [], scene);
    if (currentKey) assert.equal(rows[0].landType, oldTypes[0], scene);
    const totals = rows.slice(currentKey ? 1 : 0).map(({ keys }) => keys.reduce((sum, key) => sum + areas.find(([one]) => one === key)[1], 0));
    assert.deepEqual(totals, [...totals].sort((a, b) => b - a), scene);
    if (rows.some(({ landType }, i) => landType !== oldTypes[i])) reordered++;
  }
  assert.ok(reordered > 0, "合計で並べ替わる場面を見ていない");
});

test("明治期の 14 区分は、1 区分 1 行のままで、前の選び方と同じ並び", () => {
  for (const { areas, currentKey } of createScenes(LAND_COVERS.map(({ landCover }) => landCover.key)))
    assert.deepEqual(groupLandCovers(areas, currentKey), select(areas, currentKey).show.map((key) => ({ color: findLandCoverColor(key), keys: [key], isCurrent: key === currentKey })), JSON.stringify({ areas, currentKey }));
});
