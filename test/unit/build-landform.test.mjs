// 地形分類の表を、国土地理院の配る字から抜く所。外へは出ない。元の字は、配っている表から組み立てる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLandformFile } from "../../scripts/build-landform.mjs";

const FILE = readFileSync(new URL("../../public/data/landform.json", import.meta.url), "utf8");
const { codes, classes } = JSON.parse(FILE);
// 区分の並びは、元の字に初めて出た順
const ORDER = Object.keys(classes);
const ROWS = Object.entries(codes).sort(([, a], [, b]) => ORDER.indexOf(a) - ORDER.indexOf(b)).map(([code, name]) => `[${code},"${name}","${classes[name].why}","${classes[name].risk}"]`);
const styleOf = (rows, before = `var colors = [[10101,"#fff"]];`) => `${before}\nfunction onEachFeature(f) { var table = [${rows.join(",\n")}]; }`;

test("配っている表から元の字を組み立てて読むと、1 バイトも違わない表に戻る", () => {
  const made = buildLandformFile(styleOf(ROWS));
  assert.equal(made.text, FILE);
  assert.deepEqual([made.codeCount, made.classCount, made.skipped], [Object.keys(codes).length, Object.keys(classes).length, []]);
});

test("説明の無い行と、地図を拡大する案内は、表に入れず、入れなかったと返す", () => {
  const extra = [`[1,"名前だけ","",""]`, `[2,"地図を拡大すると表示されます。","x","y"]`, `[3,"案内","地図を拡大すると表示されます。","y"]`];
  const made = buildLandformFile(styleOf([extra[0], ...ROWS, extra[1], extra[2]]));
  assert.equal(made.text, FILE);
  assert.deepEqual(made.skipped, extra);
});

test("成因か災害リスクの片方だけでも、表に入れる", () => {
  const { classes: made } = JSON.parse(buildLandformFile(styleOf([...ROWS, `[900001,"片方","成因",""]`, `[900002,"もう片方","","危険"]`])).text);
  assert.deepEqual([made["片方"], made["もう片方"]], [{ why: "成因", risk: "" }, { why: "", risk: "危険" }]);
});

test("同じ区分名が 2 つのコードに在れば、説明は先の行の物にする", () => {
  const made = JSON.parse(buildLandformFile(styleOf([`[900001,"同じ名","先","先"]`, `[900002,"同じ名","後","後"]`, ...ROWS])).text);
  assert.deepEqual([made.codes[900001], made.codes[900002], made.classes["同じ名"]], ["同じ名", "同じ名", { why: "先", risk: "先" }]);
});

test("色の表の側に似た行が在っても読まない", () => {
  assert.equal(buildLandformFile(styleOf(ROWS, `var other = [[9,"前の行","成因","危険"]];`)).text, FILE);
});

test("形が変わっていれば投げる", () => {
  assert.throws(() => buildLandformFile("var x = 1;"), /onEachFeature が見つからない/);
});

test("90 番号・33 区分までは作り、どちらかが 1 つでも下回れば、いまの数と線を言って投げる", () => {
  const make = (codeCount, classCount) => buildLandformFile(styleOf(
    Array.from({ length: codeCount }, (_, i) => `[${i + 1},"区分${i % classCount}","成因","危険"]`)));
  const made = make(90, 33);
  assert.deepEqual([made.codeCount, made.classCount], [90, 33]);
  assert.throws(() => make(89, 33), /コード 89 件、線は 90 ／ 区分 33 種、線は 33/);
  assert.throws(() => make(90, 32), /コード 90 件、線は 90 ／ 区分 32 種、線は 33/);
  assert.throws(() => buildLandformFile(styleOf([])), /コード 0 件/);
});
