// 触ったファイルから、流す検査を選ぶ所。選び漏らさないことと、小さい順に並ぶことを見る。
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chooseChecks, chooseFor, findLeaks, readChanged, readPublicGraph, readScreens } from "../related.mjs";

const one = (name, start, opens, more = {}) => ({ name, file: "test/render/a.mjs", start, opens, reads: new Set(), tools: new Set(), ...more });
const base = {
  screens: new Map([["/", new Set(["index.html", "pages/top.js", "text/words.js"])], ["/deep", new Set(["deep.html", "pages/deep.js", "text/words.js"])], ["/take", new Set(["take.html", "pages/take.js"])]]),
  cases: [
    one("地図 1", "/", ["/"]), one("地図 2", "/", ["/"]), one("くわしく 1", "/deep", ["/deep"]), one("受け取り 1", "/take", ["/take"]),
    one("紹介から地図へ", "/take", ["/take", "/"]), one("行き先が読めない", "/take", "any"),
    one("部品 1", null, [], { file: "test/render/part.mjs", reads: new Set(["components/x/x.js"]), tools: new Set(["test/render/lib.mjs"]) }),
  ],
  units: [{ file: "test/unit/words.test.mjs", reads: new Set(["public/text/words.js"]), isAlways: false }, { file: "test/unit/all.test.mjs", reads: new Set(), isAlways: true },
    { file: "test/unit/server.test.mjs", reads: new Set(["server/handoff.js"]), isAlways: false }],
  isOffScreen: (file) => file.startsWith("docs/") || file.startsWith("test/unit/"),
  runners: ["test/render.mjs"],
};
const choose = (...changed) => chooseChecks({ ...base, changed });
const names = (plan) => plan.stages.map((stage) => [stage.title, stage.names]);

test("触った画面の検査と、その画面へ移る検査を選ぶ。部品、件の少ない画面、移る検査の順に並ぶ", () => {
  const plan = choose("public/text/words.js", "public/components/x/x.js");
  assert.deepEqual(names(plan), [["部品だけのページ", ["部品 1"]], ["画面 /deep", ["くわしく 1"]], ["画面 /", ["地図 1", "地図 2"]], ["画面から画面へ移る検査", ["紹介から地図へ", "行き先が読めない"]]]);
  assert.equal(plan.isEveryCase, false);
  assert.deepEqual(plan.unitFiles, ["test/unit/words.test.mjs", "test/unit/all.test.mjs"]);
});

test("別の画面から始めて、触った画面へ移る検査も選ぶ。行き先が読めない検査は、どの画面でも選ぶ", () => {
  assert.deepEqual(names(choose("public/pages/top.js")), [["画面 /", ["地図 1", "地図 2"]], ["画面から画面へ移る検査", ["紹介から地図へ", "行き先が読めない"]]]);
  assert.deepEqual(names(choose("public/pages/deep.js")), [["画面 /deep", ["くわしく 1"]], ["画面から画面へ移る検査", ["行き先が読めない"]]]);
});

test("知らないファイルは、少なく流さず、全部流す", () => {
  for (const file of ["public/sw.js", "server/handoff.js", "scripts/serve.mjs", "test/render.mjs", "test/render/new-tool.mjs", "package.json"]) {
    const plan = choose(file);
    assert.equal(plan.isEveryCase, true, file);
    assert.equal(plan.caseCount, base.cases.length, file);
    assert.equal(plan.reasons.length > 0, true, file);
  }
  // 置き場の分からないファイルは、計算の検査も全部
  assert.equal(choose("package.json").isEveryUnit, true);
  assert.deepEqual(choose("package.json").unitFiles, base.units.map((unit) => unit.file));
  // サーバーを読む計算の検査は、選ばれる
  assert.deepEqual(choose("server/handoff.js").unitFiles, ["test/unit/all.test.mjs", "test/unit/server.test.mjs"]);
});

test("検査のファイルを触ったら、その検査。検査の道具を触ったら、それを使う検査。画面に届かない物では、画面の検査は選ばない", () => {
  assert.deepEqual(names(choose("test/render/part.mjs")), [["部品だけのページ", ["部品 1"]]]);
  assert.deepEqual(names(choose("test/render/lib.mjs")), [["部品だけのページ", ["部品 1"]]]);
  assert.equal(choose("docs/SPEC.md").caseCount, 0);
  assert.deepEqual(choose("docs/SPEC.md").unitFiles, ["test/unit/all.test.mjs"]);
  assert.deepEqual(choose().unitFiles, []);
});

test("保存一覧画面は、fetch で借りるくわしく画面のファイルも読む", () => {
  const screens = readScreens(readPublicGraph());
  assert.equal(screens.get("/saved").has("deep.html"), true);
  assert.equal(screens.get("/saved").has("pages/deep.js"), true);
  assert.equal(screens.get("/take").has("pages/deep.js"), false);
});

test("外から読む口か、碑を読む所を触ったら、広い幅の保存一覧の検査が全部選ばれる。計算の検査も選ばれる", async () => {
  const { CASES } = await import("../render/saved/read-wide.mjs");
  assert.equal(CASES.length > 0, true);
  // 1 つずつ見る。まとめると、片方が効いているだけで通る
  for (const file of ["public/infra/outside-reader.js", "public/infra/nearby/monuments.js"]) {
    const plan = await chooseFor([file]), chosen = new Set(plan.stages.flatMap((stage) => stage.names));
    assert.deepEqual(CASES.map((each) => each.name).filter((name) => !chosen.has(name)), [], file);
    assert.equal(plan.isEveryCase, false, file);
  }
  assert.equal((await chooseFor(["public/infra/outside-reader.js"])).unitFiles.includes("test/unit/infra/outside-reader.test.mjs"), true);
});

test("サーバーと、手元で配るサーバーを触ったら、画面の検査を全部流す", async () => {
  for (const file of ["server/handoff.js", "scripts/serve.mjs", "test/handoff-fake-d1.mjs"]) assert.equal((await chooseFor([file])).isEveryCase, true, file);
});

test("名を替えたファイルは、前の名と新しい名の両方が、選ぶ所に渡る", () => {
  const folder = mkdtempSync(join(tmpdir(), "related-"));
  try {
    const git = (...list) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...list], { cwd: folder, encoding: "utf8" });
    git("init", "-q");
    writeFileSync(join(folder, "old.js"), "const a = 1;\nconst b = 2;\nconst c = 3;\n");
    writeFileSync(join(folder, "stay.js"), "const d = 4;\n");
    git("add", "."); git("commit", "-q", "-m", "test: first");
    const from = git("rev-parse", "HEAD").trim();
    git("mv", "old.js", "new.js"); git("commit", "-q", "-m", "test: second");
    writeFileSync(join(folder, "fresh.js"), "const e = 5;\n");
    assert.deepEqual(readChanged(from, folder).sort(), ["fresh.js", "new.js", "old.js"]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("読ませるファイルの名を組み立てている部品のページは、その拡張子のどれを触っても選ぶ", () => {
  const composed = one("組み立てる部品", null, [], { file: "test/render/part2.mjs", readsAny: ["js"] });
  const pick = (file) => chooseChecks({ ...base, cases: [...base.cases, composed], changed: [file] });
  assert.equal(pick("public/pages/deep.js").stages[0].names.includes("組み立てる部品"), true);
  assert.equal(pick("public/index.html").stages.flatMap((stage) => stage.names).includes("組み立てる部品"), false);
});

test("名を組み立てて読む計算の検査は、その道の頭で始まるファイルを触ったら選ぶ", () => {
  const units = [...base.units, { file: "test/unit/sql.test.mjs", reads: new Set(), prefixes: ["migrations/"], isAlways: false }];
  const pick = (file) => chooseChecks({ ...base, units, changed: [file], isOffScreen: () => true }).unitFiles;
  assert.equal(pick("migrations/0001_first.sql").includes("test/unit/sql.test.mjs"), true);
  assert.equal(pick("docs/SPEC.md").includes("test/unit/sql.test.mjs"), false);
});

test("読んだのに選ばれない組を、漏れとして返す", () => {
  const chosenFor = (file) => new Set(file === "a.js" ? ["検査 1", "検査 2"] : ["検査 1"]);
  assert.deepEqual(findLeaks({ reads: { "検査 1": ["a.js", "b.js"], "検査 2": ["a.js", "b.js"] }, chosenFor }), [{ name: "検査 2", file: "b.js" }]);
  assert.deepEqual(findLeaks({ reads: { "検査 1": ["a.js", "b.js"] }, chosenFor }), []);
});

test("見つかった選び漏れが、いまは選ばれる", async () => {
  const namesFor = async (file) => (await chooseFor([file])).stages.flatMap((stage) => stage.names);
  const count = (names, part) => names.filter((name) => name.includes(part)).length;
  // 部品だけのページが、名を組み立てて読むファイル
  const answer = await namesFor("public/text/answer.js");
  assert.equal(count(answer, "「近く」の地図の印") > 0 && count(answer, "「近く」の部品") > 0, true);
  // 押した先で移る画面
  assert.equal(count(await namesFor("public/pages/top.js"), "スマホで、保存した 1 件を開く"), 1);
  assert.equal(count(await namesFor("public/pages/deep.css"), "散歩中の画面から、深掘り画面へ行ける"), 1);
  // 組み立てた名で読む部品が、さらに借りるデータ
  assert.equal(count(await namesFor("public/data/monument/all.json"), "「近く」の部品") > 0, true);
  // 押すと、保存一覧画面へ移る
  assert.equal(count(await namesFor("public/pages/saved.css"), "受け取ったあと、地図へまとめて飛ばさない"), 1);
  // 名を組み立てて読む、計算の検査
  const unitsFor = async (file) => (await chooseFor([file])).unitFiles;
  assert.equal((await unitsFor("migrations/0002_handoff.sql")).filter((file) => /events-expiry|handoff-cleanup/.test(file)).length, 2);
  assert.equal((await unitsFor("public/components/notice/notice.css")).includes("test/unit/components/notice.test.mjs"), true);
  assert.equal((await unitsFor("public/components/search-box/search-box.css")).includes("test/unit/components/search-box.test.mjs"), true);
});
