// 静的検査 — コメントにコードのファイル名を、文書の一覧のほかに文書の道を、書かない
//
// 使う相手は import が示す。名を書くと、移したときや名を替えたときに、コメントだけが古くなる。相手は役で書く（「サーバーの期限と同じ値」）。
// 外のページへのリンクは書いてよい。型の import(…) も数えない。
// 文書も同じで、道でなく呼び名で指す。道を書いてよいのは、検査の中の文書の一覧、案内の表の在る作業の決まり、外の人が押すリンクの在る文書だけ。
// いま在る分は、ファイルごとの数で控えに在る。増えたら落とす。減ったら知らせるだけで、落とさない。
//   減っても落とすと、別々に通った 2 つの変更が続けて入ったとき、main が落ちる。控えを直すまで、減った分までなら、また増えても気づけない
//   直したあとに --write を付けて動かすと、減った数を控えへ書く。増える分は書かない。--list は、見つけた行を全部出す
// 見えない所: 拡張子の無い書き方（フォルダの名、「入口のファイル」の英字の名）。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { READABLE, commentsOf } from "../code-text.mjs";
import { ROOT, ok, bad, warn, head } from "./lib.mjs";
import { ALL, DOC, RETIRED, SKILLS, skillPath } from "../documents.mjs";

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

// ---- コメントの中の、ファイル名 ----
// *.js や <名>.css のような名の決まっていない書き方、/take.html のような画面の番地、--out=a.json のような引数の例、response.json() のような呼び出しは数えない
const FILE_NAME = /(?<![\w./@*>}=-])(?!\/)[\w./@-]*[\w-]\.(?:mjs|js|css|html|jsonc|json|sql)(?![\w(-]|\.\w)/g;
const NOT_FILES = /https?:\/\/[^\s）)」`"']+|import\("[^"]*"\)|\bNode\.js\b/g;
export const namesIn = (file, text) => commentsOf(file, text).flatMap(([a, b]) =>
  [...text.slice(a, b).replace(NOT_FILES, (s) => " ".repeat(s.length)).matchAll(FILE_NAME)]
    .filter((m) => !`/${file}`.endsWith(`/${m[0].replace(/^\.\//, "")}`))   // 自分の名（動かし方など）は、ほかの相手ではない
    .map((m) => ({ name: m[0], line: text.slice(0, a + m.index).split("\n").length })));

const texts = git("ls-files", "-z").split("\0").filter((f) => f && existsSync(join(ROOT, f)))
  .map((f) => [f, readFileSync(join(ROOT, f), "utf8")]).filter(([, text]) => !text.includes("\0"));

// ---- 文書の道と名 ----
// いま在る文書の名（道が付いても、付かなくても）、決まりと手順の道、もう無い文書の道
const DOCUMENT = new RegExp(`(?<![\\w-])(?:${[...ALL.map((d) => d.path.split("/").pop()), ...RETIRED].map((n) => n.replace(".", "\\.")).join("|")}|SKILL\\.md)(?![\\w-])|(?:\\.claude/)?rules/[\\w-]+\\.md|docs[/](?:[\\w-]+\\.md|adr\\b|(?:DOMAIN|DECISIONS)\\b)`, "g");
export const documentsIn = (text) => [...text.matchAll(DOCUMENT)].map((m) => ({ name: m[0], line: text.slice(0, m.index).split("\n").length }));
const MAY_NAME = (f) => f === "test/documents.mjs" || /^\.github\/(?:ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE)/.test(f) || (ALL.some((d) => d.path === f) && !f.includes("/"));

const KINDS = [
  { known: "test/check/comment-files-known.json", what: "コメントのファイル名", how: "相手は役で書く",
    found: texts.filter(([f]) => READABLE.test(f) && !f.startsWith("public/vendor/")).map(([f, text]) => [f, namesIn(f, text)]) },
  { known: "test/check/document-names-known.json", what: "文書の道", how: "呼び名で書く（呼び名は test/documents.mjs）",
    found: texts.filter(([f]) => !MAY_NAME(f) && f !== "test/check/document-names-known.json").map(([f, text]) => [f, documentsIn(text)]) },
];
const readKnown = (k) => JSON.parse(readFileSync(join(ROOT, k.known), "utf8"));
const sum = (table) => Object.values(table).reduce((a, b) => a + b, 0);
// 控えより増えた所と、減った所
const compareCounts = (found, known) => {
  const now = new Map(found.map(([f, list]) => [f, list.length]));
  return { grown: found.filter(([f, list]) => list.length > (known[f] ?? 0)), shrunk: Object.entries(known).filter(([f, n]) => (now.get(f) ?? 0) < n).map(([f, n]) => `${f} ${n} → ${now.get(f) ?? 0}`) };
};

head("コメントにコードのファイル名を、文書の一覧のほかに文書の道を、書かない");
{ // 拾う物と拾わない物を、言語ごとに 1 組ずつ
  const cases = [
    ["a.js", "f(\"// b.js\", 'c.js', `d.js ${ /* e.js */ g({}) } // h.js`, /[/]\\/ \\/\\/ i.js/, 4 / 2); // j.js", "e.js j.js"],
    ["a.mjs", "/** @typedef {import(\"./b.js\").B} B */ // https://example.com/c.html と docs/x/a.md と Node.js と *.js と *.test.mjs と /f.html と --out=g.json と h.json() と d/e.json", "d/e.json"],
    ["x/a.js", "// node x/a.js --all（y/a.js と同じ）", "y/a.js"],
    ["a.css", "a { background: url(\"/* b.css */\"); } /* c.css */", "c.css"],
    ["a.html", "<p>b.js</p><!-- c.js --><script src=\"d.js\"></script><style>/* e.css */</style><script>f(\"// g.js\"); // h.js\n</script>", "c.js e.css h.js"],
    ["a.jsonc", "{ \"b\": \"// c.js\" } // d.jsonc", "d.jsonc"],
    ["a.sql", "SELECT '-- b.sql'; -- c.sql", "c.sql"],
  ];
  const wrong = cases.map(([f, text, want]) => [f, namesIn(f, text).map((x) => x.name).join(" "), want]).filter(([, got, want]) => got !== want);
  wrong.length ? bad(`コメントの取り出し方が違う: ${wrong.map(([f, got, want]) => `${f} で「${got}」（「${want}」のはず）`).join("、")}`)
    : ok(`コメントの中の名だけを拾い、字の中と外のリンクは拾わない（${cases.length} 種類）`);
  // 文書の道は、名だけ、道つき、まだ一覧に無い文書、もう無い文書、もう無い文書の名だけの 5 つの形を拾い、よそのページの名は拾わない
  const text = `${DOC.spec.path.split("/").pop()} ${DOC.workflow.path} ${"docs/"}new.md ${"docs/"}adr/0001 ${RETIRED[0]} https://example.com/page.html SPEC a-readme.md`, got = documentsIn(text).length;
  got === 5 ? ok("文書の道は、5 つの形を拾う") : bad(`文書の道の取り出し方が違う: 5 つのはずが ${got}`);
  // 控えとの比べ方。同じ・増えた・控えに無い・減った・ファイルごと消えた
  const list = (n) => Array(n).fill({}), { grown, shrunk } = compareCounts([["same", list(2)], ["more", list(3)], ["new", list(1)], ["less", list(1)], ["none", []]], { same: 2, more: 2, less: 2, gone: 1 });
  const compared = [grown.map(([f]) => f).join(" "), shrunk.join("、")].join(" ／ ");
  compared === "more new ／ less 2 → 1、gone 1 → 0" ? ok("控えとくらべて、増えた所と減った所を分ける") : bad(`控えとの比べ方が違う: ${compared}`);
}
for (const kind of KINDS) {
  const { found, what, how, known: KNOWN } = kind, known = readKnown(kind);
  const { grown, shrunk } = compareCounts(found, known), problems = [];
  for (const [f, list] of grown)
    problems.push(`${f}: ${what}が ${known[f] ?? 0} から ${list.length} に増えた。${how}（${list.map((x) => `${x.line} 行目 ${x.name}`).join("、")}）`);
  if (shrunk.length) warn(`${what}が減った。控えを直せる（node test/check/comment-files.mjs --write）: ${shrunk.join("、")}`);
  if (found.length < 100) problems.push(`${found.length} ファイルしか見ていない（この検査が何も見ていない）`);
  // 控えの数を増やして通すのを防ぐ。main と分かれた所の合計を、超えられない
  try {
    const at = git("merge-base", "HEAD", "origin/main");
    if (git("ls-tree", "--name-only", at, KNOWN)) {
      const before = sum(JSON.parse(git("show", `${at}:${KNOWN}`)));
      if (sum(known) > before) problems.push(`${KNOWN} の合計が ${before} から ${sum(known)} に増えた。減らすだけにする`);
    }
  } catch { warn(`${KNOWN} を main とくらべていない（origin/main が無い）`); }
  for (const p of problems) bad(p);
  if (!problems.length) ok(`${what}は増えていない（残り ${sum(known)}、${Object.keys(known).length} ファイル。${found.length} ファイルを見た）`);
}

head("文書の呼び名で指した節と、名で呼ぶ手順が、本当に在る");
{
  // 「仕様の「掟」」「進め方の決まり, "Finishing"」の形。見出しは、番号と飾りを外して比べる。（ ）の添え書きは省いてよい
  const headings = (path) => [...readFileSync(join(ROOT, path), "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => m[1].replace(/^\d+\. |[*`⚠] ?/g, "").trim());
  const labels = [...new Set(ALL.map((d) => d.label))], inside = Object.fromEntries(labels.map((l) => [l, ALL.filter((d) => d.label === l).flatMap((d) => headings(d.path))]));
  const SECTION = new RegExp(`(${labels.join("|")})(?:の[「『]|,? \\(?\\\\?")((?:[^「」『』"\\\\\\n]|「[^」\\n]*」)+)[」』"\\\\]`, "g");
  const sectionsIn = (text) => [...text.matchAll(SECTION)].filter(([, label, name]) => !inside[label].some((h) => h === name || h.startsWith(`${name}（`))).map((m) => `${m[1]}の「${m[2]}」`);
  const [here] = inside[DOC.spec.label].slice(-1), cases = [[`仕様の「${here}」`, 0], ["仕様の「無い節」", 1], ["進め方の決まり, \\\"No such part\\\"", 1], ["進め方の決まり (\"Worker contract\")", 0]];
  const problems = cases.filter(([text, n]) => sectionsIn(text).length !== n).map(([text]) => `節の見分け方が違う: ${text}`);
  let count = 0;
  for (const [f, text] of texts) {
    if (f === "test/check/comment-files.mjs") continue;   // 上の作り物の節
    count += [...text.matchAll(SECTION)].length;
    problems.push(...sectionsIn(text).map((s) => `${f}: ${s}が無い`));
  }
  const kept = texts.map(([f]) => /^\.claude\/skills\/([\w-]+)\/SKILL\.md$/.exec(f)?.[1]).filter(Boolean);
  for (const s of SKILLS.filter((x) => !kept.includes(x))) problems.push(`手順 ${s}（${skillPath(s)}）が無い。書いている所: ${texts.filter(([, t]) => t.includes(`\`${s}\``)).map(([f]) => f).join("、") || "無し"}`);
  for (const s of kept.filter((x) => !SKILLS.includes(x))) problems.push(`手順 ${s} が、文書の一覧に無い`);
  if (!count) problems.push("節を 1 つも見ていない（この検査が何も見ていない）");
  for (const p of problems) bad(p);
  if (!problems.length) ok(`呼び名で指した節は、全部在る（${count} か所）。名で呼ぶ手順も在る（${kept.length} つ）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const kind of KINDS) {
    const { found } = kind, known = readKnown(kind);
    if (process.argv.includes("--list")) for (const [f, list] of found) for (const x of list) console.log(`${f}:${x.line} ${x.name}`);
    if (!process.argv.includes("--write")) continue;
    const next = found.map(([f, list]) => [f, Math.min(list.length, known[f] ?? 0)]).filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1));
    writeFileSync(join(ROOT, kind.known), `${JSON.stringify(Object.fromEntries(next), null, 2)}\n`);
  }
}
