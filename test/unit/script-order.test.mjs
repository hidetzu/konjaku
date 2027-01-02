// どのページでも、body の script が HTML に書いた順に走る形で読まれ、import する物は先に読み始めていること。
//
// defer と module は同じ列に並び、HTML の順に走る。どちらも付かない 1 本が混じると、それだけが先に走り、あとの部品を読めずに落ちる。async は、届いた順に走る。
//   地図の画面の先頭の 2 本だけは、何も付けない。地図の目次を早く読み始めるため。先頭なので、書いた順は変わらない。
// import の先は、HTML に書かないと、読み込みが何段もの順番待ちになる（答えが 0.3 秒おそくなった。2026-12-30）。
//   fetchpriority="low" が無いと、絵を描く CSS と回線を取り合う（最初の絵が 0.4 秒おそくなった）。
// 走る順そのものは、ブラウザで test/render/every/script-order.mjs が見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { runInNewContext } from "node:vm";

const PUBLIC = new URL("../../public/", import.meta.url);
const read = (f) => (existsSync(new URL(f, PUBLIC)) ? readFileSync(new URL(f, PUBLIC), "utf8") : null);
const pages = readdirSync(PUBLIC).filter((f) => f.endsWith(".html"));
const EARLY = { "index.html": ["vendor/vector-tile-reader.js", "map/basemap-vector.js"] };
// 下地の描き方。読み物の入口より後に書く。前に書くと、遅れて届いたときに、読み物の全部が待つ
const DEFERRED = { "deep.html": EARLY["index.html"] };
const isModule = (code) => /^(?:export|import) /m.test(code);

// 1 ページ分の、合っていない所。readFile は public/ からの道筋で中身を返す（無ければ null）
const findProblems = (html, readFile, early = []) => {
  const text = html.replace(/<!--[\s\S]*?-->/g, ""), out = [];
  // 直に書いた script（読み込めなかったときの知らせ）は、並びに入れない。何が在るかは、下で別に見る
  const scripts = [...text.matchAll(/<script\b([^>]*)>/g)].filter(([tag]) => tag !== "<script>").map(([, attrs]) => ({ attrs: attrs.trim(), file: attrs.match(/\bsrc="\.?\/([^"]+)"/)?.[1] }));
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

test("near-late.js があとから読む部品は、どれも module（ふつうの script では、読めずに落ちる）", () => {
  const files = [...read("map/near-late.js").match(/const components = \[([\s\S]*?)\];/)[1].matchAll(/"\.\/([\w/-]+\.js)"/g)].map((m) => m[1]);
  assert.ok(files.length >= 5, `一覧を読めていない: ${files}`);
  assert.deepEqual(files.filter((f) => !isModule(read(f))), []);
});

// 抜けると、その部品が届かなかったときに、「もう一度」で戻れない（infra/static-json.js の loadModule）
test("near-late.js の一覧に、あとから読む部品が import する物が、全部在る", () => {
  const importsOf = (file) => [...read(file).matchAll(/^(?:import|export)\b[^;"']*["'](\.[^"']+)["']/gm)].map((m) => posix.join(posix.dirname(file), m[1]));
  const reach = (from) => { const seen = new Set(from), todo = [...from]; while (todo.length) for (const to of importsOf(todo.pop())) if (!seen.has(to)) { seen.add(to); todo.push(to); } return seen; };
  const early = reach(["entries/index-entry.js"]);
  const late = [...read("map/near-late.js").match(/const components = \[([\s\S]*?)\];/)[1].matchAll(/"\.\/([^"]+\.js)"/g)].map((m) => m[1]);
  assert.ok(late.includes("map/near-mode.js") && early.has("map/near-late.js"), "一覧を読めていない（この検査は何も見ていない）");
  assert.deepEqual([...reach(late)].filter((f) => !early.has(f) && !late.includes(f)), [], "一覧に足す");
  // 入口が住所を書いて渡す 2 本は、1 本ずつ届いたのを確かめて読む。だから、まだ読んでいない物を import しない
  const readers = [...read("entries/index-entry.js").matchAll(/createLateSource\("\.\/([^"]+\.js)"/g)].map((m) => m[1]);
  assert.deepEqual(readers, ["infra/nearby/monuments.js", "infra/nearby/walks.js", "infra/land/gsi-elevation.js"]);
  for (const file of readers) assert.deepEqual([early.has(file), [...reach([file])].filter((f) => f !== file && !early.has(f))], [false, []], `${file} を先に読んでいるか、まだ読んでいない物を import している`);
  for (const file of late.filter((f) => f.startsWith("components/")))
    assert.deepEqual([...reach([file])].filter((f) => f !== file && !early.has(f)), [], `${file} が、ほかの部品を import している（near-late.js の needsOf を直す）`);
});

// 1 つでも届かなければ、画面を動かさず「画面を読み込めませんでした。読み直す」と言う。形はここで、出て押せることは test/render/every/load-failed.mjs が見る
const STARTS = { "index.html": "index", "deep.html": "deep", "saved.html": "saved", "take.html": "take" };

// 入口に書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。部品を作る行に start の名が在ると、返りを受けたり取り出したりして、何度でも呼べる。try と await は書かない。途中の失敗を黙って越えると、動いた印だけが付く
const WIRING = [/^import (?:(?:\* as \w+|\{ \w+(?:, \w+)* \}) from )?"\.[^"]+\.js";$/, /^const (?!.*\bstart\b)[^;]+;$/, /^\w+\.start\(\{[^;]*\}\);$/, /^export \{ \w+(?:, \w+)* \};(?: *\/\/.*)?$/];
const notWiring = (lines) => {
  const starts = lines.filter((line) => WIRING[2].test(line));
  return [...lines.filter((line) => !WIRING.some((form) => form.test(line)) || /\b(?:try|catch|await|then)\b/.test(line)), ...starts.slice(1)];
};

test("入口に書いてよい物を、見分ける", () => {
  assert.deepEqual(notWiring(['import "./a.js";', 'import * as KonjakuA from "../infra/a.js";', 'import { write } from "../infra/b.js";', "const read = KonjakuA.create({ fetch });", "KonjakuTop.start({ read });", "export { read };   // わけ"]), []);
  for (const line of ["try { KonjakuTop.start({}); } catch {}", "const a = await read();", "const a = read().catch(() => null);", "if (a) b();", "document.title = 1;", "KonjakuTop.start({}).catch(() => {});", "const page = KonjakuTop.start({ a });", "const { start } = KonjakuTop;", "const begin = KonjakuTop.start;"])
    assert.deepEqual(notWiring([line]), [line]);
  assert.deepEqual(notWiring(["KonjakuTop.start({ a });", "KonjakuTop.start({ b });"]), ["KonjakuTop.start({ b });"], "start を 2 回呼ぶ");
});

// 渡し忘れは、その部品を呼んだ時まで分からない。余った名は、もう使わない部品を読み続ける
const namesIn = (list) => list.split(",").map((name) => name.trim()).filter(Boolean).sort();
const usedIn = (code) => [...new Set([...code.matchAll(/\bparts\.(\w+)/g)].map((m) => m[1]))].sort();
test("入口が渡す部品の名と、画面が使う名が、過不足なく同じ", () => {
  const given = (entry, call) => namesIn(read(`entries/${entry}`).match(new RegExp(`\\b${call}\\(\\{([^}]*)\\}\\);`))[1]);
  // 入口 → つなぐ所 → 画面。つなぐ所は、自分が使う物を抜き、ほか（parts）に、作った物を足して渡す
  for (const [entry, wiring, page, name] of [["index-entry.js", "map-wiring.js", "top.js", "地図画面"], ["deep-entry.js", "deep-wiring.js", "deep.js", "くわしく画面"]]) {
    const code = read(`pages/${wiring}`), used = namesIn(code.match(/^const \w+ = \(\{([^}]*), \.\.\.parts \}\)/m)[1]), passed = given(entry, "Konjaku\\w+Wiring\\.\\w+");
    const added = [...code.match(/\(\{\n\s*\.\.\.parts,\n([\s\S]*?)\n {2}\}\);/)[1].matchAll(/^ {4}(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(used.filter((one) => !passed.includes(one)), [], `${name}: 入口が、つなぐ所へ渡し忘れている`);
    assert.deepEqual(used.filter((one) => !new RegExp(`\\b${one}\\b`).test(code.split("...parts })")[1])), [], `${name}: つなぐ所が、受け取って使わない`);
    assert.deepEqual([...passed.filter((one) => !used.includes(one)), ...added].sort(), usedIn(read(`pages/${page}`)), name);
  }
  assert.deepEqual(given("deep-entry.js", "KonjakuDeep\\.start"), namesIn(read("pages/deep.js").match(/^const start = \(\{([^}]*)\}\)/m)[1]), "くわしく画面の始まり");
  assert.deepEqual(given("saved-entry.js", "KonjakuSavedPage\\.start"), usedIn(read("pages/saved-page.js")), "保存一覧画面");
  assert.deepEqual(given("take-entry.js", "KonjakuTake\\.start"), usedIn(read("pages/take.js")), "受け取り画面");
  for (const page of ["top", "deep", "saved-page", "take"]) assert.doesNotMatch(read(`pages/${page}.js`), /\bparts\b(?!\.\w|\) =>)/, `${page}.js: parts.名 のほかの使い方は、名を比べられない`);
});

test("始まりのファイルは 1 つで、部品を全部読んだあとに、動いた印を付ける", () => {
  for (const [page, name] of Object.entries(STARTS)) {
    const scripts = [...read(page).replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="\.\/([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, ["pages/theme.js", ...(EARLY[page] ?? []), `entries/${name}-entry.js`, ...(DEFERRED[page] ?? [])], `${page}: 始まりのほかに、欠けても黙っている script が在る`);
    const lines = read(`entries/${name}-entry.js`).trimEnd().split("\n").filter((l) => l && !l.startsWith("//"));
    assert.match(lines.at(-1), /^document\.documentElement\.dataset\.started = "";/, `${name}-entry.js が、動いた印を付けない（いつも知らせが出る）`);
    assert.ok(lines.length > 2, `${name}-entry.js に、読む部品が無い`);
    assert.deepEqual(notWiring(lines.slice(0, -1)), [], `${name}-entry.js に、書いてよい物のほかが在る`);
  }
  const marking = readdirSync(PUBLIC, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && read(f).includes("dataset.started"));
  assert.deepEqual(marking.sort(), Object.values(STARTS).map((n) => `entries/${n}-entry.js`).sort(), "動いた印を、ほかのファイルも付けている（途中で止まっても、知らせが出ない）");
});

test("知らせは 4 つの画面で同じ字で、出す script は HTML の中、CSS より前に在る", () => {
  const all = Object.keys(STARTS).map((page) => {
    const html = read(page).replace(/<!--[\s\S]*?-->/g, ""), inline = [...html.matchAll(/<script>[\s\S]*?<\/script>/g)];
    assert.equal(inline.length, 1, `${page}: 直に書いた script は 1 つ`);
    assert.ok(inline[0].index < html.indexOf('<link rel="stylesheet"'), `${page}: CSS のあとに在る（CSS が届くまで、HTML を読むのが止まる）`);
    const said = html.match(/<p [^>]*id="loadFailed"[^>]* hidden>[\s\S]*?<\/p>/)?.[0];
    assert.equal(said?.replace(/<[^>]+>/g, ""), "画面を読み込めませんでした。読み直す", page);
    return inline[0][0] + said;
  });
  assert.equal(new Set(all).size, 1, "画面ごとに違う");
});

// WebKit は、先読みに失敗した部品を覚える。頼み直しが終わってから読み込み直さないと、戻らない（画面の検査は Chromium だけなので、ここで見る）
test("知らせの script は、動かなかったときだけ、はじめに読む部品を全部頼み直し、押すと、その終わりを待って読み込み直す", async () => {
  const script = read("saved.html").match(/<script>([\s\S]*?)<\/script>/)[1];
  const open = (dataset, reply) => {
    const steps = [], timers = [], said = { hidden: true }, state = {};
    const button = { textContent: "読み直す", hasAttribute: (name) => name in state, setAttribute: (name, value) => { state[name] = value; }, removeAttribute: (name) => { delete state[name]; } };
    let ready;
    runInNewContext(script, {
      document: {
        documentElement: { dataset }, addEventListener: (_, act) => { ready = act; }, getElementById: (id) => (id === "loadAgain" ? button : said),
        querySelectorAll: () => [{ rel: "stylesheet", href: "./a.css" }, { type: "", src: "./theme.js" }, { rel: "modulepreload", href: "./b.js" }, { type: "module", src: "./start.js" }],
        head: { insertAdjacentHTML: (_, html) => steps.push(html) },
      },
      fetch: (file, { cache }) => { steps.push(`${cache} ${file}`); return reply(); }, setTimeout: (act) => { timers.push(act); }, location: { reload: () => steps.push("読み込み直す") },
    });
    ready();
    return { steps, timers, said, button, state };
  };
  const settle = () => new Promise((done) => { setImmediate(done); });
  const asks = ["reload ./b.js", "reload ./start.js"], referrer = '<meta name="referrer" content="no-referrer">';   // 無いと、来た元が自分のサイトになり、戻る道が替わる
  const started = open({ started: "" });
  assert.deepEqual([started.steps, started.said.hidden], [[], true], "動いているのに、頼み直すか、知らせを出している");

  const failed = open({}, () => Promise.reject(new Error("届かない")));
  assert.deepEqual([failed.steps, failed.said.hidden], [asks, false]);
  await settle(); failed.button.onclick(); await settle();
  assert.deepEqual(failed.steps, [...asks, referrer, "読み込み直す"], "頼み直しが済んでいれば、だめでも、待たずに読み込み直す");
  failed.timers.at(-1)();
  assert.deepEqual([failed.button.textContent, failed.state], ["読み直す", {}], "画面が残ったとき、もう 1 度押せない");

  const silent = open({}, () => new Promise(() => {}));
  silent.button.onclick(); silent.button.onclick(); await settle();
  assert.deepEqual([silent.steps, silent.button.textContent, silent.state], [[...asks, referrer], "読み直しています", { "aria-disabled": "true" }], "終わる前に読み込み直したか、2 度めを無視していない");
  silent.timers[0](); await settle();
  assert.equal(silent.steps.at(-1), "読み込み直す", "返事が来ないと、読み込み直さない");
});
