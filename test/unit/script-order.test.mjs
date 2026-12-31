// どのページでも、body の script が HTML に書いた順に走る形で読まれ、import する物は先に読み始めていること。
//
// defer と module は同じ列に並び、HTML の順に走る。どちらも付かない 1 本が混じると、それだけが先に走り、あとの部品を読めずに落ちる。async は、届いた順に走る。
//   地図の画面の先頭の 2 本だけは、何も付けない。地図の目次を早く読み始めるため。先頭なので、書いた順は変わらない。
// import の先は、HTML に書かないと、読み込みが何段もの順番待ちになる（答えが 0.3 秒おそくなった。2026-12-30）。
//   fetchpriority="low" が無いと、絵を描く CSS と回線を取り合う（最初の絵が 0.4 秒おそくなった）。
// 走る順そのものは、ブラウザで test/render/script-order.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

const PUBLIC = new URL("../../public/", import.meta.url);
const read = (f) => (existsSync(new URL(f, PUBLIC)) ? readFileSync(new URL(f, PUBLIC), "utf8") : null);
const pages = readdirSync(PUBLIC).filter((f) => f.endsWith(".html"));
const EARLY = { "index.html": ["vendor/vector-tile-reader.js", "map/basemap-vector.js"] };
const isModule = (code) => /^(?:export|import) /m.test(code);

// 1 ページ分の、合っていない所。readFile は public/ からの道筋で中身を返す（無ければ null）
const findProblems = (html, readFile, early = []) => {
  const text = html.replace(/<!--[\s\S]*?-->/g, ""), out = [];
  const scripts = [...text.matchAll(/<script\b([^>]*)>/g)].map(([, attrs]) => ({ attrs: attrs.trim(), file: attrs.match(/\bsrc="\.?\/([^"]+)"/)?.[1] }));
  scripts.forEach(({ attrs, file }, i) => {
    const code = file && readFile(file);
    if (code == null) { out.push(`${file ?? attrs}: 読めない`); return; }
    const plain = i === 0 || early[i - 1] === file, want = plain ? /^src="[^"]+"$/ : isModule(code) ? /^type="module" src="[^"]+"$/ : /^defer src="[^"]+"$/;
    if (!want.test(attrs)) out.push(`${file}: ${plain ? "何も付けない" : isModule(code) ? 'type="module"' : "defer"} のはず`);
  });
  if (scripts[0]?.file !== "pages/theme.js") out.push("最初の script が theme.js でない");
  early.forEach((f, i) => { if (scripts[i + 1]?.file !== f) out.push(`${f}: 先頭に無い`); });
  // 入口から import をたどる。script に書いた物は、それだけで読み始めるので、先読みは要らない
  const written = new Set(scripts.map((s) => s.file)), needed = new Set(), todo = [...written];
  while (todo.length) {
    const from = todo.pop();
    for (const [, path] of (readFile(from) ?? "").matchAll(/^(?:import|export)\b[^;"']*["'](\.[^"']+)["']/gm)) {
      const to = posix.join(posix.dirname(from), path);
      if (readFile(to) == null) out.push(`${from}: import する ${to} が無い`);
      else if (!written.has(to) && !needed.has(to)) { needed.add(to); todo.push(to); }
    }
  }
  const links = [...text.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*>/g)].map((m) => m[0]);
  const loaded = links.map((l) => l.match(/\bhref="\.?\/([^"]+)"/)?.[1]);
  for (const f of needed) if (!loaded.includes(f)) out.push(`${f}: 先読みが無い`);
  loaded.forEach((f, i) => {
    if (!needed.has(f)) out.push(`${f}: 先読みが余っている`);
    if (!links[i].includes('fetchpriority="low"')) out.push(`${f}: 先読みに fetchpriority="low" が無い`);
  });
  return out;
};

test("どのページも、script の読み方と、先読みの一覧が合っている", () => {
  assert.ok(pages.length >= 8, `ページを読めていない: ${pages}`);
  for (const page of pages) assert.deepEqual(findProblems(read(page), read, EARLY[page]), [], page);
});

test("合っていなければ、どれも言う", () => {
  const files = { "pages/theme.js": "", "a.js": "globalThis.A = 1;", "b.js": "export const b = 1;", "c.js": 'import { b } from "./b.js";\nimport { d } from "./x/d.js";', "x/d.js": "export {\n  d,\n};", "e.js": 'import "./none.js";' };
  const of = (...body) => findProblems(['<script src="./pages/theme.js"></script>', ...body].join("\n"), (f) => files[f] ?? null);
  const C = '<script type="module" src="./c.js"></script>', link = (f, more = ' fetchpriority="low"') => `<link rel="modulepreload"${more} href="./${f}">`;
  assert.deepEqual(of(link("b.js"), link("x/d.js"), C, '<script defer src="./a.js"></script>'), []);
  assert.deepEqual(of('<script src="./a.js"></script>'), ["a.js: defer のはず"]);
  assert.deepEqual(of('<script async src="./a.js"></script>'), ["a.js: defer のはず"]);
  assert.deepEqual(of('<script defer src="./b.js"></script>'), ['b.js: type="module" のはず']);
  assert.deepEqual(of(link("b.js"), C), ["x/d.js: 先読みが無い"]);
  assert.deepEqual(of(link("a.js")), ["a.js: 先読みが余っている"]);
  assert.deepEqual(of(link("b.js", ""), link("x/d.js"), C), ['b.js: 先読みに fetchpriority="low" が無い']);
  assert.deepEqual(of('<script type="module" src="./e.js"></script>'), ["e.js: import する none.js が無い"]);
});

test("near-late.js があとから読む部品に、module は混ざっていない（ふつうの script として読むため）", () => {
  const files = [...read("map/near-late.js").matchAll(/^(?!\s*\/\/).*$/gm)].flatMap(([line]) => [...line.matchAll(/"\.\/([\w/-]+\.js)"/g)].map((m) => m[1]));
  assert.ok(files.length >= 5, `一覧を読めていない: ${files}`);
  assert.deepEqual(files.filter((f) => isModule(read(f))), []);
});
