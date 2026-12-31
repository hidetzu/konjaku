// 画面の検査を集める所。置いただけで流れることと、流れないまま緑にならないことを見る。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gatherCases, listFiles, listOthers, readCases } from "../render-cases.mjs";

const one = (name) => ({ name });
const rules = { tools: ["lib.mjs"], earlierOrder: ["old.mjs"] };
const names = (result) => result.cases.map((c) => c.name);

test("前からの順のファイルが先、ほかは名の順で続く。下のフォルダの物も入る", () => {
  const result = gatherCases([
    ["b.mjs", { CASES: [one("b1"), one("b2")] }],
    ["lib.mjs", {}],
    ["map/a.mjs", { CASES: [one("m1")] }],
    ["a.mjs", { CASES: [one("a1")] }],
    ["old.mjs", { CASES: [one("o1")] }],
  ], rules);
  assert.deepEqual(names(result), ["o1", "a1", "b1", "b2", "m1"]);
  assert.deepEqual(result.problems, []);
});

test("検査を出さないファイルは、道具の一覧に無ければ落ちる", () => {
  const { problems } = gatherCases([["old.mjs", { CASES: [one("o1")] }], ["lib.mjs", {}], ["map/helper.mjs", { helper: 1 }]], rules);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /map\/helper\.mjs は検査（CASES）を出していない/);
});

test("0 件のファイルは落ちる", () => {
  const { problems } = gatherCases([["old.mjs", { CASES: [one("o1")] }], ["lib.mjs", {}], ["empty.mjs", { CASES: [] }]], rules);
  assert.deepEqual(problems, ["empty.mjs の検査が 0 件"]);
});

test("同じ名の検査が 2 つ在れば落ちる。別のファイルでも、同じファイルでも", () => {
  const apart = gatherCases([["old.mjs", { CASES: [one("同じ")] }], ["lib.mjs", {}], ["map/a.mjs", { CASES: [one("同じ")] }]], rules);
  assert.match(apart.problems.join(), /同じ名の検査が 2 つ在る: 「同じ」（old\.mjs と map\/a\.mjs）/);
  const together = gatherCases([["old.mjs", { CASES: [one("同じ"), one("同じ")] }], ["lib.mjs", {}]], rules);
  assert.equal(together.problems.length, 1);
});

test("一覧に在るファイルが無ければ落ちる。道具が検査を出していても落ちる", () => {
  const { problems } = gatherCases([["a.mjs", { CASES: [one("a1")] }]], rules);
  assert.deepEqual(problems, ["道具の一覧に在る lib.mjs が無い", "前からの順に在る old.mjs が無い"]);
  const tool = gatherCases([["old.mjs", { CASES: [one("o1")] }], ["lib.mjs", { CASES: [one("x")] }]], rules);
  assert.match(tool.problems.join(), /lib\.mjs は道具の一覧に在るのに、検査を出している/);
});

test("フォルダは、下のフォルダまで読む。.mjs だけを、名の順で", () => {
  const folder = mkdtempSync(join(tmpdir(), "konjaku-cases-"));
  try {
    mkdirSync(join(folder, "map/deep"), { recursive: true });
    for (const f of ["z.mjs", "map/a.mjs", "map/deep/b.mjs", "map/note.txt", "a.mjs"]) writeFileSync(join(folder, f), "");
    assert.deepEqual(listFiles(folder), ["a.mjs", "map/a.mjs", "map/deep/b.mjs", "z.mjs"]);
    assert.deepEqual(listOthers(folder), ["map/note.txt"]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test(".mjs でないファイルが在れば落ちる。.js や .MJS に検査を書いても、読まれないため", () => {
  const folder = mkdtempSync(join(tmpdir(), "konjaku-cases-"));
  try {
    mkdirSync(join(folder, "map"));
    for (const f of ["a.mjs", "b.js", "map/c.MJS"]) writeFileSync(join(folder, f), "");
    const { problems } = gatherCases([["old.mjs", { CASES: [one("o1")] }], ["lib.mjs", {}]], { ...rules, others: listOthers(folder) });
    assert.deepEqual(problems, ["b.js は .mjs でないので、読まれない。検査も道具も .mjs で置く", "map/c.MJS は .mjs でないので、読まれない。検査も道具も .mjs で置く"]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("名の無い検査は、1 件でも落ちる。空の名も、字でない名も", () => {
  const { problems, cases } = gatherCases([["old.mjs", { CASES: [one("o1"), {}, one(""), one("  "), one(3)] }], ["lib.mjs", {}]], rules);
  assert.deepEqual(problems, [2, 3, 4, 5].map((at) => `old.mjs の ${at} 番目の検査に、名が無い`));
  assert.equal(cases.length, 5);
});

test("いまの検査は、全部集まる", async () => {
  const { cases, problems } = await readCases();
  assert.deepEqual(problems, []);
  assert.ok(cases.length > 100);
});
