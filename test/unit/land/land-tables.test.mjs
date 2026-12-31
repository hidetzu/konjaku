// 地形と明治期の区分の表（public/domain/land/）。資料の番号と色 → 資料キー → 今昔キー → 色の種類。
//   答えは、ここに字で持つ。表のほうから作り直さない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHeadlineAnswers, loadScript, scriptsOf } from "../lib.mjs";
import * as KonjakuSwale from "../../../public/domain/land/land-cover-classes.js";
import * as KonjakuLandCover from "../../../public/domain/land/land-cover.js";
import * as KonjakuLandform from "../../../public/domain/land/landform.js";

const LANDFORM_FILE = "domain/land/landform.js";
const readPublic = (file) => readFileSync(new URL(`../../../public/${file}`, import.meta.url), "utf8");
const LANDFORM_JSON = JSON.parse(readPublic("data/landform.json"));
const { LANDFORMS: ROWS, createLandformFinder, findLandform, findLandDisplay } = KonjakuLandform, { findLandCover } = KonjakuLandCover;
const findByCode = KonjakuLandform.createLandformTable(LANDFORM_JSON.codes);
const createRowsWith = (key, change) => ROWS.map((row) => row.key === key ? { ...row, ...change } : row);   // 1 行だけ替えた、作り物の表

// 区分名、資料キー、色の種類、名が昔の姿を名指すか、国土地理院の番号
const LANDFORMS = [
  ["山地斜面等", "mountainSlope", "mountain", false, "10101 11201 11202 11203 11204 1010101"],
  ["崖･段丘崖", "escarpment", "mountain", false, "10202 10204 2010201"],
  ["地すべり地形", "landslide", "mountain", false, "10205 10206"],
  ["台地･段丘", "terrace", "terrace", false, "10301 10302 10303 10304 10305 10306 10307 10308 10310 10312 10314 10508 2010101"],
  ["山麓堆積地形", "footslopeDeposit", "fan", false, "10401 10402 10403 10404 10406 10407 3010101"],
  ["扇状地", "alluvialFan", "fan", false, "10501 10502 3020101"],
  ["自然堤防", "naturalLevee", "sand", false, "10503 3040101"],
  ["天井川等", "raisedBedRiver", "sand", false, "10506 10507 10801"],
  ["砂州・砂丘", "sandBarAndDune", "sand", false, "10504 10505 10512 3050101"],
  ["凹地・浅い谷", "shallowDepression", "low", false, "10601 2010301"],
  ["氾濫平野・海岸平野", "floodAndCoastalPlain", "low", false, "10701 10702 10705 3030101"],
  ["後背低地･湿地", "backswamp", "low", false, "10703 10804 3030201"],
  ["旧河道", "formerRiverChannel", "past-water", true, "10704 3040201 3040202"],
  ["落堀", "scourHole", "past-water", false, "3040301"],
  ["河川敷･浜", "riverbedAndBeach", "water", false, "10802 10803 10807 10808"],
  ["水部", "waterBody", "water", false, "10805 10806 10901 10903 5010201"],
  ["旧水部", "formerWater", "past-water", true, "10904 5010301"],
  ["切土地", "cutLand", "low", false, "11001 11003 11009 11011 4010301"],
  ["農耕平坦化地", "leveledFarmland", "low", false, "11002"],
  ["干拓地", "polder", "past-water", true, "11008 4010101"],
  ["盛土地･埋立地", "filledLand", "low", false, "11004 11005 11006 11007 11014 4010201"],
  ["改変工事中", "underConstruction", "low", false, "11010"],
  ["山地", "mountain", "mountain", false, "11"],
  ["残丘状地形", "residualHill", "mountain", false, "12"],
  ["カルスト地形", "karst", "mountain", false, "13"],
  ["丘陵・小起伏地", "lowReliefHill", "mountain", false, "21"],
  ["火山地形（明瞭）", "distinctVolcanicLandform", "mountain", false, "31"],
  ["火山地形（やや不明瞭）", "indistinctVolcanicLandform", "mountain", false, "32"],
  ["火山性丘陵", "volcanicHill", "mountain", false, "33"],
  ["火山麓地形", "volcanicFootslope", "fan", false, "34"],
  ["台地・段丘", "coarseMapTerrace", "terrace", false, "4 41"],
  ["低地", "lowland", "low", false, "5 51"],
  ["砂丘", "sandDune", "sand", false, "6 61"],
  ["湖", "lake", "water", false, "7 71"],
  ["山地・丘陵", "mountainAndHill", "mountain", false, "1"],
  ["火山地形", "volcanicLandform", "mountain", false, "3"],
];
// 区分名、資料キー、凡例の色、線で描かれた物か
const LAND_COVERS = [
  ["砂礫地", "sandAndGravel", [254, 227, 200], false],
  ["泥地", "muddyGround", [254, 200, 200], false],
  ["泥炭地", "peatland", [228, 172, 123], false],
  ["湿地", "wetland", [200, 200, 228], false],
  ["干潟・砂浜", "tidalFlatAndBeach", [209, 234, 255], false],
  ["河川・湖沼・海面", "openWater", [147, 200, 254], false],
  ["田", "paddy", [251, 247, 176], false],
  ["深田", "deepPaddy", [225, 227, 118], false],
  ["塩田", "saltField", [227, 227, 200], false],
  ["草地", "grassland", [162, 222, 162], false],
  ["荒地", "uncultivatedLand", [173, 200, 147], false],
  ["ヨシ", "reedBed", [119, 227, 201], false],
  ["茅", "thatchGrass", [173, 255, 173], false],
  ["堤防", "levee", [144, 73, 11], true],
];
const SOURCE_KEYS = [...LANDFORMS, ...LAND_COVERS].map(([, key]) => key);
const NOT_LISTED = ["知らない区分", "", null, undefined, "constructor", "台地"];

test("名 ⇔ 資料キー（text/land-names.js）: 地形 36 と明治期 14 を、1 つずつ引ける。知らない物は null", () => {
  const { findLandformName, findLandCoverName } = loadScript("text/land-names.js").KonjakuLandNames;
  for (const [name, key] of LANDFORMS) assert.equal(findLandformName(key), name);
  for (const [name, key, , isLine] of LAND_COVERS) {
    assert.equal(findLandCoverName(key), name);
    assert.deepEqual([...KonjakuLandCover.LAND_COVERS].filter(({ landCover }) => findLandCoverName(landCover.key) === name).map(({ landCover }) => ({ ...landCover })), [{ key, displayKey: key, isLine }]);
  }
  for (const unknown of NOT_LISTED) for (const find of [findLandformName, findLandCoverName]) assert.equal(find(unknown), null, String(unknown));
});

test("番号 → 資料キー: 100 の番号が、どれも決まった区分になる", () => {
  const keyByCode = new Map(LANDFORMS.flatMap(([, key, , , codes]) => codes.split(" ").map((code) => [code, key])));
  assert.equal(keyByCode.size, 100);
  assert.deepEqual(Object.keys(LANDFORM_JSON.codes).sort(), [...keyByCode.keys()].sort(), "配っている表の番号と過不足が無い");
  for (const [code, key] of keyByCode) {
    assert.deepEqual({ ...findByCode(code) }, { key, displayKey: key }, code);
    assert.equal(findByCode(Number(code)), findByCode(code), "数で渡しても同じ");
  }
});

test("番号 → 資料キー: 表に無い番号は、区分にしない", () => {
  for (const code of ["0", "2", "10100", "99999999", "旧水部", ...NOT_LISTED]) assert.equal(findByCode(code), null, String(code));
});

test("区分名 → 資料キー: 36 種。点の字だけが違う 2 つの台地も、別のキーになる", () => {
  assert.equal(LANDFORMS.length, 36);
  assert.deepEqual(Object.keys(LANDFORM_JSON.classes).sort(), LANDFORMS.map(([name]) => name).sort(), "配っている表の区分と過不足が無い");
  for (const [name, key] of LANDFORMS) assert.deepEqual({ ...findLandform(name) }, { key, displayKey: key });
  assert.notEqual(findLandform("台地･段丘").key, findLandform("台地・段丘").key);
  for (const name of NOT_LISTED) assert.equal(findLandform(name), null, String(name));
});

test("今昔キー → 色の種類と、昔の姿を名指すか: 36 種とも決まったとおり。昔を名指す物は、昔の水の色", () => {
  for (const [name, , landType, namesPast] of LANDFORMS) assert.deepEqual({ ...findLandDisplay(findLandform(name).displayKey) }, { landType, namesPast }, name);
  for (const { key, landType, namesPast } of ROWS) if (namesPast) assert.equal(landType, "past-water", key);
  for (const [, , rgb] of LAND_COVERS) assert.equal(findLandDisplay(findLandCover(...rgb).displayKey), null, "明治期の色は、資料の絵のまま");
});

test("色 → 資料キー: 14 色が決まった区分になり、land-cover-classes.js と同じ答え", () => {
  assert.equal(LAND_COVERS.length, 14);
  assert.deepEqual(LAND_COVERS.map(([name]) => name), [...KonjakuSwale.SWALE].map((c) => c.name));
  for (const [name, key, rgb, isLine] of LAND_COVERS) {
    assert.deepEqual({ ...findLandCover(...rgb) }, { key, displayKey: key, isLine }, name);
    assert.equal(KonjakuSwale.isLine(name), isLine, name);
  }
  // 色を 9 刻みで全部。凡例からずれた色も、当てはまらない色も入る
  const nameByKey = new Map(LAND_COVERS.map(([name, key]) => [key, name]));
  let matched = 0, unmatched = 0;
  for (let r = 0; r < 256; r += 9) for (let g = 0; g < 256; g += 9) for (let b = 0; b < 256; b += 9) {
    const landCover = findLandCover(r, g, b);
    landCover ? matched++ : unmatched++;
    if ((nameByKey.get(landCover?.key) ?? null) !== (KonjakuSwale.classify(r, g, b)?.name ?? null)) assert.fail(`${r},${g},${b} の答えが land-cover-classes.js と違う`);
  }
  assert.ok(matched > 1000 && unmatched > 1000);
});

test("資料キー → 今昔キー: 50 が全部どれかに行き、地形と明治期は 1 つにまとめない", () => {
  assert.equal(new Set(SOURCE_KEYS).size, 50);
  assert.deepEqual([...ROWS].map(({ key }) => key), LANDFORMS.map(([, key]) => key), "表の行に過不足が無い");
  const used = new Set(LANDFORMS.map(([name]) => findLandform(name).displayKey));
  for (const displayKey of used) assert.ok(findLandDisplay(displayKey), displayKey);
  for (const [, , rgb] of LAND_COVERS) assert.ok(!used.has(findLandCover(...rgb).displayKey));
  for (const key of NOT_LISTED) assert.equal(findLandDisplay(key), null, String(key));
});

test("今昔キーを書くのは資料キーと違う行だけで、まとめた行どうしは、色の種類と昔を名指すかが同じ", () => {
  const findBrokenRows = (rows) => {
    const displayOf = ({ landType, namesPast }) => `${landType} ${namesPast}`, firstByKey = new Map();
    for (const row of rows) if (!firstByKey.has(row.displayKey ?? row.key)) firstByKey.set(row.displayKey ?? row.key, row);
    return [...rows].filter((row) => row.displayKey === row.key || displayOf(row) !== displayOf(firstByKey.get(row.displayKey ?? row.key))).map(({ key }) => key);
  };
  assert.deepEqual(findBrokenRows(ROWS), []);
  assert.deepEqual(findBrokenRows(createRowsWith("lake", { displayKey: "waterBody" })), [], "そろえてまとめた表は通る");
  assert.deepEqual(findBrokenRows(createRowsWith("lake", { displayKey: "lowland" })), ["lake"], "色の種類が違う");
  assert.deepEqual(findBrokenRows(createRowsWith("scourHole", { displayKey: "formerRiverChannel" })), ["scourHole"], "昔を名指すかが違う");
  assert.deepEqual(findBrokenRows(createRowsWith("lake", { displayKey: "lake" })), ["lake"], "同じなら書かない");
});

test("domain/land/ のコードに在る日本語は、地形の行の name だけ", () => {
  const folder = new URL("../../../public/domain/land/", import.meta.url), japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
  const readCode = (file) => readFileSync(new URL(file, folder), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const lines = readdirSync(folder).filter((file) => file.endsWith(".js") && file !== "land-cover-classes.js").flatMap((file) => readCode(file).split("\n")).filter((line) => japanese.test(line));
  assert.deepEqual(lines.map((line) => line.match(/^ *\{ name: "([^"]+)", key: /)?.[1]), LANDFORMS.map(([name]) => name));
  for (const line of lines) assert.doesNotMatch(line.replace(/name: "[^"]+"/, ""), japanese);
});

test("どの色の種類も、theme.css に色が在る", () => {
  const css = readPublic("pages/theme.css");
  for (const { landType } of ROWS) assert.match(css, new RegExp(`--land-${landType}:#[0-9a-f]{6};`));
});

test("返る物に、日本語が無い", () => {
  const returned = JSON.stringify([
    Object.keys(LANDFORM_JSON.codes).map(findByCode), LANDFORMS.map(([name]) => findLandform(name)),
    LAND_COVERS.map(([, , rgb]) => findLandCover(...rgb)), SOURCE_KEYS.map((key) => [key, findLandDisplay(key)]),
  ]);
  assert.ok(returned.length > 3000);
  assert.match(returned, /^[\x20-\x7e]+$/);
});

// ---- 画面につないだ所 ----

test("地図画面は、使う表を、凡例と見出しの部品より先に読む", () => {
  const order = scriptsOf(readPublic("index.html"));
  for (const user of ["domain/land/legend.js", "text/headline.js", "pages/top.js"])
    assert.ok(order.includes(LANDFORM_FILE) && order.indexOf(LANDFORM_FILE) < order.indexOf(user), user);
});

const loadScreen = (...files) => loadScript([...files, "text/words.js", "domain/answer.js", "domain/land/land-cover.js", "text/headline.js", "domain/land/legend.js"]);
const headOf = (screen, landform) => screen.KonjakuHeadline.composeHeadline(createHeadlineAnswers(screen)({ landform, meiji: { kind: "none", reason: "absent" } }), { shouldIncludeClassName: true }).head;
// 作り物の表の 1 行を、そのまま渡す
const headOfRow = ({ KonjakuHeadline, KonjakuAnswerType: { createAnswer } }, finder, name) => KonjakuHeadline.composeHeadline(
  { landform: createAnswer({ value: { natural: finder.findLandform(name), artificial: null, isCoarse: false } }), landCover: createAnswer({ errorCode: "notFound" }) }, { shouldIncludeClassName: true }).head;

test("作り物の表で 2 つをまとめると、色だけがまとまり、国土地理院の名は元のまま", () => {
  const screen = loadScreen(LANDFORM_FILE), { KonjakuLegend } = screen;
  assert.deepEqual([KonjakuLegend.kind("湖"), KonjakuLegend.kind("低地")], ["water", "low"]);
  assert.equal(headOf(screen, "湖"), "ここは 湖（自然のはたらきでできた湖）");
  screen.KonjakuLandform = createLandformFinder(createRowsWith("lake", { displayKey: "lowland", landType: "low" }));
  assert.deepEqual([KonjakuLegend.kind("湖"), KonjakuLegend.kind("低地")], ["low", "low"]);
  assert.equal(KonjakuLegend.kind("水部"), "water", "まとめていない区分は、そのまま");
  assert.equal(headOfRow(screen, screen.KonjakuLandform, "湖"), "ここは 湖（水の流れがつくった、平らな低い土地）", "説明はまとめた先、名は元のまま");
  assert.deepEqual({ ...screen.KonjakuLandform.findLandform("湖") }, { key: "lake", displayKey: "lowland" }, "資料キーは変わらない");
  screen.KonjakuLandform = createLandformFinder(createRowsWith("lake", { displayKey: "stillWater" }));
  assert.equal(KonjakuLegend.kind("湖"), "water", "どの資料キーとも違う今昔キーにしても、その行の色を引ける");
});

test("作り物の表で、見出しの順も今昔キーから引く: 昔を名指す物にまとめると、名を添えない見出しになる", () => {
  const screen = loadScreen(LANDFORM_FILE);
  assert.match(headOf(screen, "砂丘"), /^ここは 砂丘（/);
  const finder = createLandformFinder(createRowsWith("sandDune", { displayKey: "formerWater", landType: "past-water", namesPast: true }));
  assert.equal(headOfRow(screen, finder, "砂丘"), `ここは、${screen.KonjakuWords.groundGloss("旧水部")}`);
});

test("資料キーで場合分けをするのは、domain/land/ の中だけ", () => {
  const quoted = new RegExp(`["'\`](${SOURCE_KEYS.join("|")})["'\`]`), root = new URL("../../../public/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".js") && !/^(vendor|domain\/land)\//.test(f));
  assert.ok(files.length > 40);
  assert.deepEqual(files.filter((f) => quoted.test(readPublic(f))), []);
  assert.match(readPublic(LANDFORM_FILE), quoted);
});

test("見出し: 昔の姿を名指す区分だけ、区分名を添えない。添えない画面は、表を引かずに同じ答え", () => {
  const screen = loadScreen(LANDFORM_FILE), { KonjakuWords } = screen, refuse = () => { throw new Error("区分の表を引いた"); };
  const withoutTable = loadScript(["domain/answer.js", "text/headline.js"], { KonjakuLandform: { LANDFORMS: [], findLandform: refuse, findLandDisplay: refuse } });
  // 区分名からキーにするのは表の役なので、キーで渡す
  const compose = ({ KonjakuHeadline: { composeHeadline }, KonjakuAnswerType: { createAnswer } }, key, options) => JSON.stringify(composeHeadline(
    { landform: createAnswer({ value: { natural: { key, displayKey: key }, artificial: null, isCoarse: false } }), landCover: createAnswer({ errorCode: "notFound" }) }, options));
  for (const [landform, key, , namesPast] of LANDFORMS) {
    const gloss = KonjakuWords.groundGloss(landform);
    assert.equal(headOf(screen, landform), namesPast ? `ここは、${gloss}` : `ここは ${landform}（${gloss}）`);
    assert.equal(compose(withoutTable, key), compose(screen, key), landform);
    assert.equal(JSON.parse(compose(withoutTable, key)).head, `ここは、${gloss}`);
    assert.throws(() => compose(withoutTable, key, { shouldIncludeClassName: true }), /区分の表を引いた/, "表を外せていない（この検査が何も見ていない）");
  }
});
