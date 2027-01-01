// 2 つの版を比べる道具。移しただけを「同じ」、1 字でも違えば「違う」と言う。守る約束の検査が消えたら、見つからないと言う。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../check/lib.mjs";
import { DOC } from "../documents.mjs";
import { compareMoved, comparePromises, findTouches } from "../../scripts/review-diff.mjs";

const files = (o) => new Map(Object.entries(o));
const judge = (before, after) => compareMoved(files(before), files(after));
const isMoved = (before, after) => judge(before, after).every((r) => r.isSame);
const reader = (o) => (file) => o[file] ?? null;

const old = {
  "a.js": "// 前の説明\nimport { half } from \"./half.js\";\nexport const twice = (n) => n * 2;\nexport function sum(a, b) {\n  return half(a + b) * 2;\n}\n",
  "use.js": "import { sum } from \"./a.js\";\nsum(1, 2);\n",
};
const moved = {
  "x/a.js": "import { half } from \"../half.js\";\n\n// 新しい説明\nexport const twice = (n) => n * 2;\nexport function sum(a, b) { return half(a + b) * 2; }\n",
  "use.js": "import { sum } from \"./x/a.js\";\n\nsum(1, 2);   // 足す\n",
};
test("移しただけの道具: ファイルを移し、コメントと空白と import の道だけを替えたら、同じ", () => {
  assert.deepEqual(judge(old, moved).map((r) => [r.from, r.to, r.isSame]), [["a.js", "x/a.js", true], ["use.js", "use.js", true]]);
  // 「同じ」でも、除いた import の道は、前と後を言う
  assert.deepEqual(judge(old, moved).map((r) => r.imports), [[{ line: 1, key: "./half.js → ../half.js", names: ["half"] }], [{ line: 1, key: "./a.js → ./x/a.js", names: ["sum"] }]]);
  assert.deepEqual(judge(old, { ...old, "use.js": `// 説明\n${old["use.js"]}` }).map((r) => r.imports), [[], []]);
});
test("移しただけの道具: 1 字でも替われば、違う（数、字、演算子、名、足した文、消した文、文の順）", () => {
  const changes = [["n * 2", "n * 3"], ["a + b", "a - b"], ["half(a", "Half(a"], ["sum(1, 2)", "sum(1, 2, 3)"], ["export const twice = (n) => n * 2;\n", ""], ["export const twice", "run();\nexport const twice"]];
  for (const [from, to] of changes) {
    const next = Object.fromEntries(Object.entries(moved).map(([f, t]) => [f, t.replace(from, to)]));
    assert.notDeepEqual(next, moved, from);
    assert.equal(isMoved(old, next), false, `${from} → ${to || "無し"}`);
  }
  assert.equal(isMoved({ "a.js": "one();\ntwo();\n" }, { "a.js": "two();\none();\n" }), false);
});
test("移しただけの道具: 空白とコメントを除くだけでは消える違いも、違う（return のあとの改行、字の中の空白と //）", () => {
  assert.equal(isMoved({ "a.js": "const f = () => { return 1; };" }, { "a.js": "const f = () => { return\n1; };" }), false);
  assert.equal(isMoved({ "a.js": "const a = \"x y\";" }, { "a.js": "const a = \"x  y\";" }), false);
  assert.equal(isMoved({ "a.js": "const a = \"x // y\";" }, { "a.js": "const a = \"x // z\";" }), false);
  assert.equal(isMoved({ "a.css": ".a .b{ color:red }" }, { "a.css": ".a.b{ color:red }" }), false);
});
test("移しただけの道具: 2 つのファイルへ分けても文ごとに追い、行き先の違う import は、違う", () => {
  const split = { "twice.js": "export const twice = (n) => n * 2;\n", "a.js": "import { half } from \"./half.js\";\nexport function sum(a, b) {\n  return half(a + b) * 2;\n}\n", "use.js": old["use.js"].replace("sum(1", "sum( 1") };
  const result = judge(old, split);
  assert.ok(result.every((r) => r.isSame));
  assert.deepEqual(result.find((r) => r.to === "a.js").out, [{ from: "a.js:3-3", to: "twice.js:1-1", name: "twice" }]);
  assert.equal(isMoved(old, { ...moved, "use.js": "import { sum } from \"./other.js\";\nsum(1, 2);\n" }), false);
  assert.equal(isMoved(old, { ...moved, "use.js": `import "./start.js";\n${moved["use.js"]}` }), false);
});
test("移しただけの道具: 動いたファイルの道を書いた字は、移った先なら同じ、前のままなら違う", () => {
  const page = (path) => `<p>あ</p>\n<script type="module" src="./${path}"></script>\n`, js = "export const a = 1;\nexport const b = 2;\n";
  const result = judge({ "public/a.js": js, "public/index.html": page("a.js") }, { "public/x/a.js": js, "public/index.html": page("x/a.js") });
  assert.ok(result.every((r) => r.isSame));
  assert.deepEqual(result.find((r) => r.to === "public/index.html").strings, [{ line: 2, key: `${page("a.js").split("\n")[1]} → ${page("x/a.js").split("\n")[1]}` }]);
  assert.equal(isMoved({ "public/a.js": js, "public/index.html": page("a.js") }, { "public/x/a.js": js, "public/index.html": page("y/a.js") }), false);
});

test("人に聞く物: 文書や設定は道で、画面の字と CSS は値で見つけ、移しただけやコメントだけなら言わない", () => {
  const labels = (a, b) => findTouches(files(a), files(b)).map((t) => t.label);
  const paths = { [DOC.spec.path]: "文書", [DOC.licenses.path]: "ライセンス", "public/privacy.html": "/privacy", "public/terms.html": "/terms", ".claude/rules/a.md": "AI への指示と設定", ".github/workflows/check.yml": "CI",
    "package.json": "部品の一覧", "wrangler.jsonc": "サーバーの設定", "migrations/0001.sql": "データベース", "public/_headers": "配信の設定", "public/data/walk.json": "配るデータ" };
  for (const [f, label] of Object.entries(paths)) assert.ok(labels({ [f]: "1" }, { [f]: "2" }).includes(label), f);
  assert.deepEqual(labels({ "public/a.js": "say(\"読めない\"); // 前" }, { "public/x/a.js": "say(\"読めない\"); // 後" }), []);
  assert.deepEqual(labels({ "public/a.js": "say(\"読めない\");" }, { "public/a.js": "say(\"読めなかった\");" }), ["画面の字"]);
  assert.deepEqual(labels({ "public/a.html": "<p title=\"前\">字</p>" }, { "public/a.html": "<p title=\"後\">字</p>" }), ["画面の字"]);
  assert.deepEqual(labels({ "public/a.css": ".a{ color:red; margin:0 }" }, { "public/b.css": "/* 移した */\n.a{\n  color:red;\n  margin:0;\n}" }), []);
  assert.deepEqual(labels({ "public/a.css": ".a{ margin:0 }" }, { "public/a.css": ".a{ margin:1px }" }), ["CSS の値"]);
  assert.deepEqual(labels({ "server/a.js": "export const LIMIT = 5;" }, { "server/a.js": "export const LIMIT = 6;" }), ["サーバーの動き"]);
  assert.deepEqual(labels({ "test/unit/a.test.mjs": "test(\"守る\", () => {});" }, { "test/unit/a.test.mjs": "" }), ["検査の名"]);
});

test("守る約束の検査: 名が消えたら見つからないと言い、中の行、呼ぶ道具、表の行が替わったら番号と出す", () => {
  const table = [{ id: "1", promise: "送らない", checks: [{ file: "test/render/a.mjs", name: "外へ送らない" }] }];
  const base = { "test/render/lib.mjs": "export const must = (ok) => { if (!ok) throw new Error(); };\n",
    "test/render/a.mjs": "import { must } from \"./lib.mjs\";\nexport const CASES = [\n  { name: \"ほか\", check: () => must(1) },\n  { name: \"外へ送らない\", check: (n) => {\n    must(n === 0);\n  } },\n];\n" };
  const change = (file, from, to, next = table) => comparePromises(table, next, reader(base), reader({ ...base, [file]: base[file].replace(from, to) }));
  const A = "test/render/a.mjs";
  assert.deepEqual(change(A, "x", "x"), { changed: [], missing: [], notices: [] });
  assert.deepEqual(change(A, "must(1)", "must(2)"), { changed: [], missing: [], notices: [] });
  assert.deepEqual(change(A, "\"外へ送らない\"", "\"外へ出ない\"").missing.map((m) => m.id), ["1"]);
  const inside = change(A, "n === 0", "n < 9").changed;
  assert.deepEqual(inside.map((c) => [c.id, c.minus, c.plus]), [["1", [{ line: 5, text: "must(n === 0);" }], [{ line: 5, text: "must(n < 9);" }]]]);
  assert.deepEqual(change("test/render/lib.mjs", "throw new Error()", "return").changed.map((c) => c.helpers), [["test/render/lib.mjs must"]]);
  assert.equal(change(A, "x", "x", []).changed.length, 1);
});
test("守る約束の検査: 1 つの区切りに検査が並んでいても、隣の検査の直しでは言わず、外側の行の直しは道具として言う", () => {
  const table = [{ id: "2", promise: "出典", checks: [{ file: "test/check/a.mjs", name: "出典が在る" }] }];
  const base = "{\n  const page = read(1);\n  {\n    page.a ? ok(\"出典が在る\") : bad(\"x\");\n  }\n  {\n    page.b ? ok(\"隣\") : bad(\"y\");\n  }\n}\n";
  const change = (from, to) => comparePromises(table, table, () => base, () => base.replace(from, to)).changed.map((c) => c.helpers ?? c.plus.map((l) => l.text));
  assert.deepEqual(change("page.b", "page.c"), []);
  assert.deepEqual(change("page.a", "page.c"), [["page.c ? ok(\"出典が在る\") : bad(\"x\");"]]);
  assert.deepEqual(change("read(1)", "read(2)"), [["test/check/a.mjs 外側の行"]]);
});
test("守る約束の検査: 名の形に当たる検査が替わったら、落とさずに知らせる。表に名で書いた検査は、二度言わない", () => {
  const table = [{ id: "8", promise: "言い分ける", checks: [{ file: "test/a.mjs", name: "読めない（元）" }], watch: "読めない" }];
  const base = 'test("読めない（元）", () => one());\ntest("読めない（次）", () => two());\nadd([["読めない（並び）", async () => three()]]);\ntest("別", () => four());\n';
  const notice = (from, to) => { const r = comparePromises(table, table, () => base, () => base.replace(from, to), ["test/a.mjs"], ["test/a.mjs"]); assert.deepEqual(r.missing, []); return [r.notices[0].count, r.notices[0].lines]; };
  assert.deepEqual(notice("four", "five"), [2, []]);
  assert.deepEqual(notice("one", "five"), [2, []]);
  assert.deepEqual(notice("two", "five"), [2, ['中が替わった: "読めない（次）"']]);
  assert.deepEqual(notice("three", "five"), [2, ['中が替わった: "読めない（並び）"']]);
  assert.deepEqual(notice("読めない（次）", "黙る"), [1, ['消えたか、名が替わった: "読めない（次）"']]);
});
test("守る約束の検査: 表に書いた検査は、どれもいまの版に在る", () => {
  const table = JSON.parse(readFileSync(join(ROOT, "test/promises.json"), "utf8"));
  assert.ok(table.length && table.every((p) => p.id && p.promise && p.checks.length));
  const tests = readdirSync(join(ROOT, "test"), { recursive: true }).filter((f) => f.endsWith(".mjs")).map((f) => `test/${f}`);
  const { missing, notices } = comparePromises([], table, () => null, (f) => existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : null, [], tests);
  assert.deepEqual(missing.map((m) => `${m.id} ${m.what}`), []);
  assert.deepEqual(notices.filter((n) => !n.count).map((n) => `${n.id} の名の形に、1 つも当たらない`), []);
});
