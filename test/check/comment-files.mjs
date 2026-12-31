// 静的検査 — コメントに、コードのファイル名を書かない
//
// 使う相手は import が示す。名を書くと、移したときや名を替えたときに、コメントだけが古くなる。相手は役で書く（「サーバーの期限と同じ値」）。
// 文書（.md）と、外のページへのリンクは書いてよい。型の import(…) も数えない。
// いま在る分は、ファイルごとの数で控えに在る。減るだけで、足さない。
//   直したあとに --write を付けて動かすと、減った数を控えへ書く。増える分は書かない。--list は、見つけた行を全部出す
// 見えない所: 拡張子の無い書き方（フォルダの名、「入口のファイル」の英字の名）。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { READABLE, commentsOf } from "../../scripts/code-text.mjs";
import { ROOT, ok, bad, warn, head } from "./lib.mjs";

const KNOWN = "test/check/comment-files-known.json";
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

// ---- コメントの中の、ファイル名 ----
// *.js や <名>.css のような名の決まっていない書き方、/take.html のような画面の番地、--out=a.json のような引数の例、response.json() のような呼び出しは数えない
const FILE_NAME = /(?<![\w./@*>}=-])(?!\/)[\w./@-]*[\w-]\.(?:mjs|js|css|html|jsonc|json|sql)(?![\w(-]|\.\w)/g;
const NOT_FILES = /https?:\/\/[^\s）)」`"']+|import\("[^"]*"\)|\bNode\.js\b/g;
export const namesIn = (file, text) => commentsOf(file, text).flatMap(([a, b]) =>
  [...text.slice(a, b).replace(NOT_FILES, (s) => " ".repeat(s.length)).matchAll(FILE_NAME)]
    .filter((m) => !`/${file}`.endsWith(`/${m[0].replace(/^\.\//, "")}`))   // 自分の名（動かし方など）は、ほかの相手ではない
    .map((m) => ({ name: m[0], line: text.slice(0, a + m.index).split("\n").length })));

const readRepo = () => git("ls-files", "-z").split("\0")
  .filter((f) => READABLE.test(f) && !f.startsWith("public/vendor/") && existsSync(join(ROOT, f)))
  .map((f) => [f, namesIn(f, readFileSync(join(ROOT, f), "utf8"))]);
const sum = (table) => Object.values(table).reduce((a, b) => a + b, 0);

head("コメントに、コードのファイル名を書かない");
{ // 拾う物と拾わない物を、言語ごとに 1 組ずつ
  const cases = [
    ["a.js", "f(\"// b.js\", 'c.js', `d.js ${ /* e.js */ g({}) } // h.js`, /[/]\\/ \\/\\/ i.js/, 4 / 2); // j.js", "e.js j.js"],
    ["a.mjs", "/** @typedef {import(\"./b.js\").B} B */ // https://example.com/c.html と docs/SPEC.md と Node.js と *.js と *.test.mjs と /f.html と --out=g.json と h.json() と d/e.json", "d/e.json"],
    ["x/a.js", "// node x/a.js --all（y/a.js と同じ）", "y/a.js"],
    ["a.css", "a { background: url(\"/* b.css */\"); } /* c.css */", "c.css"],
    ["a.html", "<p>b.js</p><!-- c.js --><script src=\"d.js\"></script><style>/* e.css */</style><script>f(\"// g.js\"); // h.js\n</script>", "c.js e.css h.js"],
    ["a.jsonc", "{ \"b\": \"// c.js\" } // d.jsonc", "d.jsonc"],
    ["a.sql", "SELECT '-- b.sql'; -- c.sql", "c.sql"],
  ];
  const wrong = cases.map(([f, text, want]) => [f, namesIn(f, text).map((x) => x.name).join(" "), want]).filter(([, got, want]) => got !== want);
  wrong.length ? bad(`コメントの取り出し方が違う: ${wrong.map(([f, got, want]) => `${f} で「${got}」（「${want}」のはず）`).join("、")}`)
    : ok(`コメントの中の名だけを拾い、字の中と外のリンクは拾わない（${cases.length} 種類）`);
}
{
  const found = readRepo(), known = JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8"));
  const now = Object.fromEntries(found.map(([f, list]) => [f, list.length]).filter(([, n]) => n));
  const problems = [];
  for (const [f, list] of found) if (list.length > (known[f] ?? 0))
    problems.push(`${f}: コメントのファイル名が ${known[f] ?? 0} から ${list.length} に増えた。相手は役で書く（${list.map((x) => `${x.line} 行目 ${x.name}`).join("、")}）`);
  for (const [f, n] of Object.entries(known)) if ((now[f] ?? 0) < n) problems.push(`${f}: ${n} から ${now[f] ?? 0} に減った。控えも減らす（node ${KNOWN.replace("-known.json", ".mjs")} --write）`);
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
  if (!problems.length) ok(`コメントのファイル名は増えていない（残り ${sum(known)}、${Object.keys(known).length} ファイル。${found.length} ファイルを見た）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = readRepo(), known = JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8"));
  if (process.argv.includes("--list")) for (const [f, list] of found) for (const x of list) console.log(`${f}:${x.line} ${x.name}`);
  if (process.argv.includes("--write")) {
    const next = found.map(([f, list]) => [f, Math.min(list.length, known[f] ?? 0)]).filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1));
    writeFileSync(join(ROOT, KNOWN), `${JSON.stringify(Object.fromEntries(next), null, 2)}\n`);
  }
}
