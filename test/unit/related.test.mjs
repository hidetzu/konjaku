// 触ったファイルから、流す検査を選ぶ所。選び漏らさないことと、小さい順に並ぶことを見る。
import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseChecks, chooseFor, readPublicGraph, readScreens } from "../related.mjs";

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
  const { CASES } = await import("../render/read-wide.mjs");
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
