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
import { ROOT, ok, bad, warn, head } from "./lib.mjs";

const KNOWN = "test/check/comment-files-known.json";
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

// ---- コメントを取り出す。返すのは [始まり, 終わり] の並び ----
// 引用符の中を飛ばしながら、始まりの印を探す。marks は [始まり, 終わり] の組。終わりが改行なら行コメント
const scanPlain = (text, quotes, marks) => {
  const out = [];
  for (let i = 0; i < text.length;) {
    if (quotes.includes(text[i])) {
      const quote = text[i++];
      while (i < text.length && text[i] !== quote) i += text[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    const mark = marks.find(([open]) => text.startsWith(open, i));
    if (!mark) { i++; continue; }
    const at = text.indexOf(mark[1], i + mark[0].length), end = at < 0 ? text.length : at + (mark[1] === "\n" ? 0 : mark[1].length);
    out.push([i, end]);
    i = end;
  }
  return out;
};
// `/` が割り算でなく正規表現の始まりになる、1 つ前の字と語
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield))$/;
const scanJs = (text) => {
  const out = [], holes = [];   // holes: テンプレートの ${ } の中の、開いた波かっこの数
  let i = 0, before = "";       // before: コメントと空白を除いた、直前の字
  const add = (end) => { before = (before + text.slice(i, end)).slice(-12); i = end; };
  const template = () => {      // ` か } のあとから、閉じる ` か ${ まで
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === "`") { i++; before = "`"; return; }
      else if (text.startsWith("${", i)) { i += 2; before = "{"; holes.push(0); return; }
      else i++;
    }
  };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { before += /\w$/.test(before) ? " " : ""; i++; continue; }
    if (text.startsWith("//", i) || text.startsWith("/*", i)) {
      const close = text[i + 1] === "/" ? "\n" : "*/", at = text.indexOf(close, i + 2);
      const end = at < 0 ? text.length : at + (close === "\n" ? 0 : 2);
      out.push([i, end]);
      i = end;
    } else if (c === '"' || c === "'") {
      let end = i + 1;
      while (end < text.length && text[end] !== c) end += text[end] === "\\" ? 2 : 1;
      add(end + 1);
    } else if (c === "`") { i++; template(); }
    else if (c === "}" && holes.length && holes.at(-1) === 0) { holes.pop(); i++; template(); }
    else if (c === "/" && BEFORE_REGEX.test(before.trimEnd())) {
      let end = i + 1;
      for (let inClass = false; end < text.length && (inClass || text[end] !== "/"); end++) {
        if (text[end] === "\\") end++;
        else if (text[end] === "[") inClass = true;
        else if (text[end] === "]") inClass = false;
      }
      add(end + 1);
    } else {
      if (holes.length && c === "{") holes[holes.length - 1]++;
      if (holes.length && c === "}") holes[holes.length - 1]--;
      add(i + 1);
    }
  }
  return out;
};
const scanCss = (text) => scanPlain(text, `"'`, [["/*", "*/"]]);
// <script> と <style> の中は、それぞれの読み方で見る
const scanHtml = (text) => {
  const out = [], block = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of text.matchAll(block)) {
    if (!m[1]) { out.push([m.index, m.index + m[0].length]); continue; }
    const from = m.index + m[0].indexOf(">") + 1, scan = m[1].toLowerCase() === "script" ? scanJs : scanCss;
    out.push(...scan(m[2]).map(([a, b]) => [from + a, from + b]));
  }
  return out;
};
const SCANNERS = {
  js: scanJs, mjs: scanJs, css: scanCss, html: scanHtml,
  jsonc: (text) => scanPlain(text, '"', [["//", "\n"], ["/*", "*/"]]),
  sql: (text) => scanPlain(text, `'"`, [["--", "\n"], ["/*", "*/"]]),
};
export const commentsOf = (file, text) => SCANNERS[file.split(".").at(-1)](text);

// ---- コメントの中の、ファイル名 ----
// *.js や <名>.css のような名の決まっていない書き方、/take.html のような画面の番地、--out=a.json のような引数の例、response.json() のような呼び出しは数えない
const FILE_NAME = /(?<![\w./@*>}=-])(?!\/)[\w./@-]*[\w-]\.(?:mjs|js|css|html|jsonc|json|sql)(?![\w(-]|\.\w)/g;
const NOT_FILES = /https?:\/\/[^\s）)」`"']+|import\("[^"]*"\)|\bNode\.js\b/g;
export const namesIn = (file, text) => commentsOf(file, text).flatMap(([a, b]) =>
  [...text.slice(a, b).replace(NOT_FILES, (s) => " ".repeat(s.length)).matchAll(FILE_NAME)]
    .filter((m) => !`/${file}`.endsWith(`/${m[0].replace(/^\.\//, "")}`))   // 自分の名（動かし方など）は、ほかの相手ではない
    .map((m) => ({ name: m[0], line: text.slice(0, a + m.index).split("\n").length })));

const readRepo = () => git("ls-files", "-z").split("\0")
  .filter((f) => Object.hasOwn(SCANNERS, f.split(".").at(-1)) && !f.startsWith("public/vendor/") && existsSync(join(ROOT, f)))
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
