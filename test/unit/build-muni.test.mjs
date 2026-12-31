// 市区町村の表を、国土地理院の配る字から作る所。外へは出ない。元の字は、配っている表から組み立てる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildMuniFile } from "../../scripts/build-muni.mjs";

const FILE = readFileSync(new URL("../../public/data/muni.json", import.meta.url), "utf8");
const { muni, unresolved, source } = JSON.parse(FILE);
const lineOf = (code, pref, name) => `GSI.MUNI_ARRAY["${code}"] = '1,${pref},${code},${name}';`;
// 都道府県が付いている名は、元の字では分かれている。付いていない名の都道府県は、表に残っていないので「某県」
const PREFIXED = /^(北海道|東京都|京都府|大阪府|.{2,3}県)(.+)$/;
const LINES = Object.entries(muni).map(([code, name]) => lineOf(code, ...(PREFIXED.exec(name)?.slice(1) ?? ["某県", name])));
const build = (lines) => buildMuniFile(lines.join("\n"), source.retrieved_at);

test("配っている表から元の字を組み立てて読むと、1 バイトも違わない表に戻る", () => {
  const made = build(LINES);
  assert.equal(made.text, FILE);
  assert.deepEqual(made.skipped, []);
  assert.deepEqual(made.unresolved, unresolved);
  assert.equal(made.prefixed, Object.values(muni).filter((name) => PREFIXED.test(name)).length);
});

test("1 行に続けて書かれていても、同じに読む", () => {
  assert.equal(buildMuniFile(LINES.join(""), source.retrieved_at).text, FILE);
});

test("都道府県は、名が重なる所にだけ付ける。同じ県の中で重なれば、残ったと書く", () => {
  const made = build([...LINES, lineOf(90001, "甲県", "重なる市"), lineOf(90002, "乙県", "重なる市"),
    lineOf(90003, "丙県", "同じ県の町"), lineOf(90004, "丙県", "同じ県の町"), lineOf(90005, "丁県", "ひとつの市　北区")]);
  assert.deepEqual([90001, 90002, 90003, 90004, 90005].map((code) => made.muni[code]),
    ["甲県重なる市", "乙県重なる市", "丙県同じ県の町", "丙県同じ県の町", "ひとつの市北区"]);
  assert.deepEqual(made.unresolved, [...unresolved, "丙県同じ県の町"].sort());
});

test("形の合わない行は、表に入れず、入れなかったと返す", () => {
  const odd = [`GSI.MUNI_ARRAY["90001"] = '1,甲県,90001'`, `GSI.MUNI_ARRAY["90002"] = "1,甲県,90002,乙市"`];
  const made = build([...LINES, ...odd.map((line) => `${line};`)]);
  assert.equal(made.text, FILE);
  assert.deepEqual(made.skipped, odd);
});

test("半分しか読めなければ投げる。1 件も読めないときも", () => {
  assert.throws(() => build(LINES.slice(0, LINES.length / 2)), /959 件しか読めなかった/);
  assert.throws(() => build(LINES.slice(0, 1799)), /1799 件しか読めなかった/);
  assert.equal(Object.keys(build(LINES.slice(0, 1800)).muni).length, 1800);
  assert.throws(() => build([]), /0 件しか読めなかった/);
});
