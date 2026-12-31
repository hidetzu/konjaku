// 色の説明の字。小さい一覧、押して開く一覧、続きのボタン。
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeLegend } from "../../../public/text/legend-words.js";
import { groupLegendRows } from "../../../public/domain/land/legend-rows.js";
import { LANDFORMS, findLandType, findLandformColor } from "../../../public/domain/land/landform.js";
import { LAND_COVERS, findLandCoverColor } from "../../../public/domain/land/land-cover.js";
import { findLandCoverName } from "../../../public/text/land-names.js";

const row = (keys, isCurrent = false) => ({ color: `色 ${keys[0]}`, keys, isCurrent });
const read = (rows, options) => {
  const { shown, all, moreText } = composeLegend(rows, options), labels = (list) => list.map(({ label }) => label);
  return [labels(shown), labels(all), moreText];
};
const LOW = ["backswamp", "floodAndCoastalPlain", "shallowDepression"], FULL_LOW = "後背低地･湿地、氾濫平野・海岸平野、凹地・浅い谷";

test("小さい一覧は、いちばん広い区分の名だけ。まとめた行には「など」を付け、開いた一覧では全部の名を並べる", () => {
  assert.deepEqual(read([row(["terrace"], true), row(LOW), row(["waterBody"])], { limit: 3 }),
    [["台地･段丘（ここ）", "後背低地･湿地など", "水部"], ["台地･段丘（ここ）", FULL_LOW, "水部"], "すべて見る"]);
});

test("「ここ」の行は、いまいる所の名だけに（ここ）を付け、「など」は付けない", () => {
  assert.deepEqual(read([row(LOW, true)], { limit: 3 }), [["後背低地･湿地（ここ）"], ["後背低地･湿地（ここ）、氾濫平野・海岸平野、凹地・浅い谷"], "すべて見る"]);
});

test("色と、強めるかは、渡された行のまま。渡された行は変えない", () => {
  const rows = [row(["terrace"], true), row(LOW)], before = JSON.stringify(rows), { shown, all } = composeLegend(rows, { limit: 1 });
  assert.deepEqual([shown, all].map((list) => list.map(({ color, isCurrent }) => [color, isCurrent])), [[["色 terrace", true]], [["色 terrace", true], ["色 backswamp", false]]]);
  assert.equal(JSON.stringify(rows), before);
});

test("続きのボタン: 隠れた色が在れば数を言い、名だけ省いたなら「すべて見る」、何も省いていなければ出さない", () => {
  const single = row(["terrace"]), merged = row(LOW), here = row(LOW, true), ended = row(["mountainSlope", "escarpment"]);
  for (const [label, rows, limit, shouldListNames, expected] of [
    ["何も省いていない", [single, row(["waterBody"])], 3, false, null], ["1 つも無い", [], 3, false, null], ["ちょうど上限", [single, row(["waterBody"])], 2, false, null],
    ["名だけ", [single, merged], 3, false, "すべて見る"], ["「ここ」の行の名だけ", [here, single], 3, false, "すべて見る"], ["「等」で終わる名の行だけ", [ended], 3, false, "すべて見る"],
    ["色だけ", [single, row(["waterBody"])], 1, false, "ほか 1 色を見る"], ["色も名も", [here, merged, single], 1, false, "ほか 2 色を見る"], ["省いた名は、隠れた行にだけ在る", [single, merged], 1, false, "ほか 1 色を見る"],
    ["広い画面で、名が 2 つ以上", [here, ended], 6, true, null], ["広い画面で、色が隠れる", [here, ended], 1, true, "ほか 1 色を見る"],
  ]) assert.equal(composeLegend(rows, { limit, shouldListNames }).moreText, expected, label);
});

test("広い画面では、上限で切った行にも、名を全部並べる", () => {
  assert.deepEqual(read([row(LOW), row(["terrace"])], { limit: 1, shouldListNames: true }).slice(0, 2), [[FULL_LOW], [FULL_LOW, "台地･段丘"]]);
});

test("地形の 36 区分: まとめた行の先頭に来たとき、「など」が付かないのは「等」で終わる 2 つだけ", () => {
  const unmarked = [];
  for (const { key, name, landType } of LANDFORMS) {
    const other = LANDFORMS.find((one) => one.landType === landType && one.key !== key), areas = [[key, 2], [other.key, 1]];
    const shortOf = (given, currentKey) => composeLegend(groupLegendRows(given, { currentKey, findGroup: findLandType, findColor: findLandformColor }), { limit: 3 }).shown.map(({ label }) => label);
    assert.deepEqual(shortOf([[key, 2]], null), [name], "1 つだけの行には付けない");
    assert.deepEqual(shortOf(areas, key), [`${name}（ここ）`]);
    const [label] = shortOf(areas, null);
    if (label === name) unmarked.push(name); else assert.equal(label, `${name}など`);
  }
  assert.deepEqual(unmarked, ["山地斜面等", "天井川等"]);
  // 「など」や「ほか」で終わる名が足されたら、重なって読める
  assert.deepEqual(LANDFORMS.filter(({ name }) => /(など|ほか|他)$/.test(name)), []);
});

test("明治期の 14 区分: まとめないので「など」は付かず、名はそのまま。隠れるのは色だけ", () => {
  const keys = LAND_COVERS.map(({ landCover }) => landCover.key), rows = groupLegendRows(keys.map((key, i) => [key, 14 - i]), { currentKey: keys[0], findColor: findLandCoverColor });
  const names = keys.map(findLandCoverName).map((name, i) => i ? name : `${name}（ここ）`);
  assert.deepEqual(read(rows, { limit: 14 }), [names, names, null]);
  assert.deepEqual(read(rows, { limit: 3 }), [names.slice(0, 3), names, "ほか 11 色を見る"]);
});
