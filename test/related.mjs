// 触ったファイルから、流す検査を選び、小さい順に流す。落ちたら、そこで止まる。
//
//   node test/related.mjs                 origin/main と分かれた所からの直し（commit していない物も）で選び、流す
//   node test/related.mjs --plan          選んだ物を出すだけ。流さない（--json を付けると、機械が読める形）
//   node test/related.mjs --files=a,b     ファイルを直に渡す
//   node test/related.mjs --base=枝       比べる相手を替える
//   node test/related.mjs --audit=記録    選び漏れを探す。記録は、画面の検査を --reads=記録 で流すと出来る、検査ごとの「本当に読んだ物」。
//                                         読んだのに選ばれない組が在れば、落ちる。選び方を直したときと、検査の書き方が替わったときに流す
//
// 流す順: 計算 → 部品だけのページ → 触った画面（選んだ件の少ない画面から）→ 画面から画面へ移る検査。
// 選べない物、知らないファイルは、少なく流さず、全部流す。CI は、これを使わず、いつも全件を流す。
//
// 選び方:
//   画面の検査 … 検査が開く画面（始まりの道と、中で移る先）が読むファイルに、触った物が在れば選ぶ。
//                読むファイルは、画面の HTML から、字に出てくる名と import をたどる。fetch で借りる画面も、その先までたどる。
//   計算の検査 … 検査が import する物と、字で名指しする物に、触った物が在れば選ぶ。フォルダごと読む検査は、いつも流す。
// 見えない所: 組み立てた名で読むファイル、押した先で移る画面のうち、道が字に出ない物。移ることは分かるのに先が読めない検査は、どの画面でも選ぶ。

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { commentsOf, tokensOf } from "../scripts/code-text.mjs";
import { CASE_FOLDER, listFiles, gatherCases } from "./render-cases.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ANY = "any";   // 移る先を字で読めない

// ---- 選ぶ（ファイルも画面も読まない） ----
// changed: 触ったファイル（リポジトリからの道）
// screens: 画面の道 → その画面が読む public/ のファイル（Set）
// cases:   { name, file, start, opens, reads, tools, readsAny }  start は始まりの画面の道（部品だけのページは null）、opens は開きうる画面の道の並びか ANY、
//          reads は検査が自分で読ませる public/ のファイル、tools は検査のファイルが import する検査の道具、
//          readsAny は、読ませるファイルの名を組み立てている検査の、その拡張子の並び（"" は何でも）。public/ のその拡張子のどれを触っても選ぶ
// units:   { file, reads, prefixes, isAlways }  reads は読むファイル。prefixes は、名を組み立てて読む先の、道の頭。isAlways は、フォルダごと読む検査
// isOffScreen(file): 画面に届かないファイルなら true
// runners: 走者と、集める所。触ったら全部
export function chooseChecks({ changed, screens, cases, units, isOffScreen, runners = [] }) {
  const everyScreenFile = new Set([...screens.values()].flatMap((set) => [...set]));
  const caseFiles = new Set(cases.map((one) => one.file));
  const filesOf = (one) => (one.opens === ANY ? [everyScreenFile] : one.opens.map((route) => screens.get(route) ?? new Set())).concat(one.reads);
  const picked = new Set(), unitPicked = new Set(), reasons = [];
  let isEveryCase = false, isEveryUnit = false;
  const everyCase = (file, why) => { isEveryCase = true; reasons.push(`${file}: ${why}。画面の検査を全部`); };

  for (const file of changed) {
    // 計算の検査
    const readers = units.filter((unit) => unit.file === file || unit.reads.has(file) || (unit.prefixes ?? []).some((head) => file.startsWith(head)));
    for (const unit of readers) unitPicked.add(unit.file);
    const isKnownPlace = /^(public|test|scripts|server|migrations|docs|\.claude|\.github)\/|^[^/]+\.md$/.test(file);
    if (!isKnownPlace || /^test\/unit\/(run|lib)\.mjs$/.test(file)) { isEveryUnit = true; reasons.push(`${file}: 計算の検査を全部`); }

    // 画面の検査
    if (file.startsWith("public/")) {
      const inPublic = file.slice("public/".length);
      const isComposed = (one) => (one.readsAny ?? []).some((end) => end === "" || inPublic.endsWith(`.${end}`));
      const hits = cases.filter((one) => isComposed(one) || filesOf(one).some((set) => set.has(inPublic)));
      if (hits.length) for (const one of hits) picked.add(one.name);
      else everyCase(file, "どの画面から読むか分からない");
    } else if (runners.includes(file)) everyCase(file, "検査の走者");
    else if (file.startsWith(`${CASE_FOLDER}/`)) {
      const users = cases.filter((one) => one.file === file || one.tools.has(file));
      if (users.length) for (const one of users) picked.add(one.name);
      else if (!caseFiles.has(file)) everyCase(file, "どの検査が使うか分からない");
    } else if (!isOffScreen(file)) everyCase(file, "画面に届くかもしれない");
  }

  const chosen = cases.filter((one) => isEveryCase || picked.has(one.name));
  const isAcross = (one) => one.opens === ANY || one.opens.length > 1;
  const parts = chosen.filter((one) => one.start === null && !isAcross(one));
  const across = chosen.filter(isAcross);
  const byScreen = new Map();
  for (const one of chosen) if (one.start !== null && !isAcross(one)) byScreen.set(one.start, [...(byScreen.get(one.start) ?? []), one]);
  // 件の少ない画面から。同じ数なら、道の名の順
  const screenStages = [...byScreen].sort(([a, listA], [b, listB]) => listA.length - listB.length || (a < b ? -1 : 1))
    .map(([route, list]) => ({ title: `画面 ${route}`, names: list.map((one) => one.name) }));
  const stages = [{ title: "部品だけのページ", names: parts.map((one) => one.name) }, ...screenStages,
    { title: "画面から画面へ移る検査", names: across.map((one) => one.name) }].filter((stage) => stage.names.length);

  const unitFiles = units.filter((unit) => changed.length && (isEveryUnit || unit.isAlways || unitPicked.has(unit.file))).map((unit) => unit.file);
  return { unitFiles, isEveryUnit, stages, isEveryCase, caseCount: chosen.length, reasons };
}

// ---- 選び漏れを探す（ファイルも画面も読まない） ----
// reads: 検査の名 → その検査が本当に読んだ public/ のファイルの並び。chosenFor(file): そのファイルを触ったときに選ぶ検査の名の Set
// 返すのは、読んだのに選ばれない組 { name, file } の並び
export function findLeaks({ reads, chosenFor }) {
  const leaks = [];
  for (const [name, files] of Object.entries(reads)) for (const file of files) if (!chosenFor(file).has(name)) leaks.push({ name, file });
  return leaks;
}

// ---- 読む ----
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const withoutComments = (file, text) => {
  const out = [];
  let at = 0;
  for (const [a, b] of commentsOf(file, text)) { out.push(text.slice(at, a), text.slice(a, b).replace(/[^\n]/g, " ")); at = b; }   // 場所をずらさない
  return out.join("") + text.slice(at);
};
const walk = (folder) => readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory())
  .map((entry) => join(entry.parentPath, entry.name).slice(ROOT.length).replaceAll("\\", "/")).sort();

const FILE_IN_TEXT = /[\w@.\/-]+\.(?:js|mjs|css|json|html|webp|png|svg|ico|xml|txt|pbf)(?![\w-])/g;
const FOLDER_BEFORE_HOLE = /["'`](\.{0,2}\/?(?:[\w-]+\/)+)[\w.-]*\$\{/g;   // `./data/monument/${名}.json` の、フォルダまで
const FETCHED_SCREEN = /\bfetch\(\s*["'`]\.?\/?([\w-]+)["'`]/g;

// public/ の中の、読む・読まれる。字に出てくる名で読む（多めに拾う）。画面へのリンク（.html）は、読むことにしない
export function readPublicGraph() {
  const files = walk("public").map((file) => file.slice("public/".length));
  const known = new Set(files), edges = new Map();
  const resolve = (name, from) => [posix.join(posix.dirname(from), name), posix.normalize(name.replace(/^\.?\//, ""))].filter((file) => known.has(file));
  for (const file of files) {
    const next = new Set();
    if (/\.(?:js|css|html)$/.test(file) && !file.startsWith("vendor/")) {
      const text = withoutComments(file, read(`public/${file}`));
      for (const [name] of text.matchAll(FILE_IN_TEXT)) if (!name.endsWith(".html")) for (const to of resolve(name, file)) next.add(to);
      for (const [, folder] of text.matchAll(FOLDER_BEFORE_HOLE))
        for (const prefix of [posix.join(posix.dirname(file), folder), posix.normalize(folder.replace(/^\.?\//, ""))]) for (const to of files) if (to.startsWith(prefix)) next.add(to);
      for (const [, name] of text.matchAll(FETCHED_SCREEN)) if (known.has(`${name}.html`)) next.add(`${name}.html`);
    }
    next.delete(file);
    edges.set(file, next);
  }
  const close = (seeds) => {
    const got = new Set(), queue = [...seeds];
    while (queue.length) { const file = queue.pop(); if (got.has(file)) continue; got.add(file); for (const to of edges.get(file) ?? []) queue.push(to); }
    return got;
  };
  return { files, known, close };
}

// 画面の道 → 読むファイル
export const readScreens = (graph) => new Map(graph.files.filter((file) => /^[^/]+\.html$/.test(file))
  .map((file) => [file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`, graph.close([file])]));

// 検査のコードを、いちばん外の文に切る。返すのは { from, to, name }（name は宣言の名。宣言でなければ null）と、字句
const OPEN = "([{", CLOSE = ")]}";
const statementsOf = (text) => {
  const tokens = tokensOf(text), starts = [];
  let depth = 0;
  for (const token of tokens) {
    if (depth === 0 && (token.at === 0 || text[token.at - 1] === "\n") && !(token.kind === "mark" && CLOSE.includes(token.value))) starts.push(token.at);
    if (token.kind === "mark" && OPEN.includes(token.value)) depth++;
    if (token.kind === "mark" && CLOSE.includes(token.value)) depth--;
  }
  const statements = starts.map((from, i) => {
    const to = starts[i + 1] ?? text.length;
    return { from, to, name: /^(?:export )?(?:async )?(?:const|let|function\*?|class) (\w+)/.exec(text.slice(from, to))?.[1] ?? null };
  });
  return { statements, tokens };
};
// 場所 at を含む、かっこの中身の 1 つ分（外から 1 段目の、コンマで区切った 1 つ）。配列や引数に並べた検査を、1 件分に絞る
const elementAround = (text, tokens, statement, at) => {
  let depth = 0, from = statement.from, to = statement.to;
  for (const token of tokens) {
    if (token.at < statement.from) continue;
    if (token.at >= statement.to) break;
    const isMark = token.kind === "mark";
    if (isMark && CLOSE.includes(token.value)) { depth--; if (depth === 0 && token.at >= at) { to = token.at; break; } }
    if (depth === 1 && isMark && token.value === ",") { if (token.at < at) from = token.at + 1; else { to = token.at; break; } }
    if (isMark && OPEN.includes(token.value)) { if (depth === 0 && token.at < at) from = token.at + 1; depth++; }
  }
  return text.slice(from, to);
};
// 名 name の関数を呼んでいる所。返すのは { label, text }（label は、はじめの引数の字。検査の名と突き合わせる）
const callsOf = (text, tokens, name) => {
  const out = [];
  tokens.forEach((token, i) => {
    if (token.kind !== "word" || token.value !== name || tokens[i + 1]?.value !== "(" || tokens[i - 1]?.value === ".") return;
    let depth = 0, end = i + 1;
    for (; end < tokens.length; end++) {
      if (tokens[end].kind === "mark" && OPEN.includes(tokens[end].value)) depth++;
      if (tokens[end].kind === "mark" && CLOSE.includes(tokens[end].value) && --depth === 0) break;
    }
    const first = tokens[i + 2];
    const label = first?.kind === "string" ? first.value.slice(1, -1) : first?.kind === "template" ? first.value.replace(/^[`}]|(?:`|\$\{)$/g, "") : "";
    out.push({ label, text: text.slice(token.at, tokens[end]?.at ?? text.length) });
  });
  return out;
};
const importsOf = (file, text) => [...text.matchAll(/(?:import|export)[^;]{0,400}?from\s+["'](\.[^"']+)["']|\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g)]
  .map((m) => posix.join(posix.dirname(file), m[1] ?? m[2]));

const routeMarks = (screens) => [...screens.keys()].map((route) => [route, route === "/"
  ? /["'`]\.?\/(?:[?#][^"'`]*)?["'`]|[}\w]\/\?|index\.html/
  : new RegExp(`\\/${route.slice(1)}(?:\\.html)?(?=$|[?#"'\`\\/\\s)\\\\\\]$])`)]);
// 行き先を字で書かずに移る呼び出し。在れば、どの画面へも行きうる
const LEAVES_UNNAMED = /waitForURL|waitForNavigation|goBack|goForward|waitForEvent\(["'`]p(?:age|opup)|history\.(?:back|go)\(/;
// 押すと別の画面へ移る物。行き先の道が、検査の字に出ない
const LINKS = [[/#deepLink\b/, "/deep"], [/#recvGo\b/, "/saved"]];
// 読ませるファイルの名を、字と変数で組み立てている（src="./${名}.js" の形）
//   組み立てた名の拡張子を取る。拡張子も読めなければ、何でも読むと見なす
const COMPOSED_SOURCE = /(?:src|href)=\\?["'][^"'`\s>]*\$\{[^}]*\}(?:\.(\w+))?/g;
const LEAVES = /\.goto\(|waitForURL|waitForNavigation|goBack|goForward|newPage\(|waitForEvent\(["'`]p(?:age|opup)|location\.(?:href|pathname)\s*=[^=]|location\.(?:assign|replace)\(|history\.(?:back|go)\(/;

// 画面の検査を 1 件ずつ、開きうる画面と、読ませるファイルに直す
export async function readCases(graph, screens) {
  const loaded = [], facts = new Map();
  // ファイルごとに 1 回: 字（コメント抜き）、いちばん外の文、import する相手
  const factsOf = (file) => {
    if (!facts.has(file)) {
      const original = existsSync(join(ROOT, file)) ? read(file) : "", text = withoutComments(file, original);
      const { statements, tokens } = statementsOf(text);
      const declarations = new Map(statements.filter((one) => one.name && one.name !== "CASES").map((one) => [one.name, text.slice(one.from, one.to)]));
      facts.set(file, { original, text, statements, tokens, declarations, imports: importsOf(file, text) });
    }
    return facts.get(file);
  };
  const reach = (file, got = new Set()) => { if (got.has(file)) return got; got.add(file); for (const to of factsOf(file).imports) reach(to, got); return got; };
  for (const file of listFiles()) loaded.push([file, await import(pathToFileURL(join(ROOT, CASE_FOLDER, file)).href)]);
  const { cases, fileOf, problems } = gatherCases(loaded);
  if (problems.length) throw new Error(`画面の検査を集められない: ${problems.join(" ／ ")}`);
  const marks = routeMarks(screens);
  const sourcesOf = (one) => Object.values(one).filter((value) => typeof value === "function").map(String);
  const shared = new Map();   // 同じ字の関数を、何件が持つか
  for (const one of cases) for (const source of sourcesOf(one)) shared.set(source, (shared.get(source) ?? 0) + 1);
  const wordsOf = (text) => new Set(text.match(/[\w$]+/g) ?? []);
  // ファイルごとに 1 回: 使える宣言（自分と、import する道具の物）と、宣言が名で呼ぶ宣言
  const pools = new Map();
  const poolOf = (file, tools) => {
    if (!pools.has(file)) {
      const sources = new Map([...tools, file].flatMap((from) => [...factsOf(from).declarations]));
      const calls = new Map([...sources].map(([name, source]) => { const words = wordsOf(source); return [name, [...sources.keys()].filter((other) => other !== name && words.has(other))]; }));
      pools.set(file, { sources, calls });
    }
    return pools.get(file);
  };

  // 1 件の検査の字。自分の関数の字と、そこから名で呼ぶ宣言。
  //   同じ字の関数を何件も持つときは、関数の字だけでは中身が分からない（検査を作る関数を通している、くり返しで作っている）。
  //   作る関数なら、呼んでいる所を、はじめの引数の字と検査の名で突き合わせて読む。くり返しなら、その 1 かたまりを読む。決められなければ、ファイルごと読む
  const ownText = (one, file) => {
    const { original, text, statements, tokens } = factsOf(file), pieces = [];
    for (const source of sourcesOf(one)) {
      pieces.push(source);
      if (shared.get(source) < 2) continue;
      const at = original.indexOf(source), statement = statements.find((each) => each.from <= at && at < each.to);
      if (at < 0 || !statement) return text;
      if (statement.name && statement.name !== "CASES") {
        const call = callsOf(text, tokens, statement.name).filter(({ label }) => label && one.name.includes(label)).sort((a, b) => b.label.length - a.label.length)[0];
        if (!call) return text;
        pieces.push(call.text);
      } else pieces.push(/^for\b/.test(text.slice(statement.from, statement.to)) ? text.slice(statement.from, statement.to) : elementAround(text, tokens, statement, at));   // くり返しは、表ごと読む（行ごとの違いは、表の中に在る）
    }
    return pieces.join("\n");
  };

  return cases.map((one) => {
    const file = `${CASE_FOLDER}/${fileOf.get(one.name)}`, tools = reach(file);
    tools.delete(file);
    const { sources, calls } = poolOf(file, tools), base = ownText(one, file);
    const words = wordsOf(base), used = new Set(), queue = [...sources.keys()].filter((name) => words.has(name));
    while (queue.length) { const name = queue.pop(); if (used.has(name)) continue; used.add(name); queue.push(...calls.get(name)); }
    const text = [base, ...[...used].map((name) => sources.get(name))].join("\n");
    const named = [...new Set([...marks, ...LINKS.map(([mark, route]) => [route, mark])].filter(([, mark]) => mark.test(text)).map(([route]) => route))];
    const path = (one.path ?? "/").split(/[?#]/)[0].replace(/\.html$/, "").replace(/^\/index$/, "/");
    const isPartPage = !screens.has(path) && /<!doctype html/i.test(factsOf(file).text);
    const start = isPartPage ? null : screens.has(path) ? path : "/404";
    const others = named.filter((route) => route !== start);
    const opens = !isPartPage && (LEAVES_UNNAMED.test(text) || (!others.length && LEAVES.test(text))) ? ANY : [...(start === null ? [] : [start]), ...others];
    // reads は、自分で読ませるファイル（部品だけのページが、字の中の HTML から読む物）
    const reads = graph.close([...text.matchAll(FILE_IN_TEXT)].flatMap(([name]) => [posix.normalize(name.replace(/^\.?\//, "")), posix.normalize(name.replace(/^(?:\.?\/)?public\//, ""))])
      .filter((name) => graph.known.has(name) && !name.endsWith(".html")));
    // 名を組み立てて読ませる検査は、その拡張子のどれもが読みうる。そこから先（部品が借りるデータなど）も、読む物に入れる
    const readsAny = isPartPage ? [...new Set([...text.matchAll(COMPOSED_SOURCE)].map((m) => m[1] ?? ""))] : [];
    for (const to of graph.close(graph.files.filter((each) => readsAny.some((end) => end === "" || each.endsWith(`.${end}`))))) reads.add(to);
    return { name: one.name, file, start, opens, reads, tools, readsAny };
  });
}

// 計算の検査を 1 ファイルずつ、読むファイルに直す
export function readUnits(graph) {
  const texts = new Map();
  const textOf = (file) => { if (!texts.has(file)) texts.set(file, existsSync(join(ROOT, file)) ? withoutComments(file, read(file)) : ""); return texts.get(file); };
  const inPublic = (file) => (file.startsWith("public/") ? [...graph.close([file.slice("public/".length)])].map((to) => `public/${to}`) : [file]);
  return walk("test/unit").filter((file) => file.endsWith(".test.mjs")).map((file) => {
    const reads = new Set(), queue = [file], seen = new Set();
    while (queue.length) {
      const from = queue.pop();
      if (seen.has(from)) continue;
      seen.add(from);
      if (from !== file) for (const to of inPublic(from)) reads.add(to);
      if (/\.m?js$/.test(from) && !from.startsWith("public/")) queue.push(...importsOf(from, textOf(from)));
    }
    const text = textOf(file), folder = posix.dirname(file);
    for (const [name] of text.matchAll(/[\w@.\/-]+\.(?:js|mjs|css|json|jsonc|html|sql|yml|md)(?![\w-])/g))
      for (const to of [posix.join(folder, name), posix.normalize(name.replace(/^\.?\//, "")), posix.join("public", name)]) if (existsSync(join(ROOT, to))) for (const each of inPublic(to)) reads.add(each);
    // `../../migrations/${名}` のように組み立てて読む先は、穴の前までを道の頭として持つ
    const prefixes = [...text.matchAll(/`(\.{1,2}\/[^`$\s]*)\$\{/g)].map((m) => posix.join(folder, m[1]));
    return { file, reads, prefixes, isAlways: /readdirSync|\brecursive\b|ls-files|listPublic|walkFiles/.test(text) };
  });
}

const RUNNERS = ["test/render.mjs", "test/render-cases.mjs"];
// 画面に届くかは、CI が流す先を決める口に聞く。答えが空なら、届かない
const isOffScreen = (file) => execFileSync(process.execPath, [join(ROOT, "test/render-scope.mjs"), `--files=${file}`], { encoding: "utf8" }).trim() === "";

export async function chooseFor(changed) {
  const graph = readPublicGraph(), screens = readScreens(graph);
  return chooseChecks({ changed, screens, cases: await readCases(graph, screens), units: readUnits(graph), isOffScreen, runners: RUNNERS });
}

// 土台から替わったファイルと、まだ git に入れていないファイル。
//   名を替えたファイルは、前の名も返す（前の名を読んでいた相手の検査を選ぶため）
export function readChanged(from, folder = ROOT) {
  const git = (...list) => execFileSync("git", list, { cwd: folder, encoding: "utf8" });
  return [...new Set((git("diff", "--name-only", "--no-renames", "-z", from) + git("ls-files", "-z", "-o", "--exclude-standard")).split("\0").filter(Boolean))];
}

// ---- 動かす ----
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !/^--(plan|json)$|^--(files|base|audit)=./.test(a));
  if (unknown.length) { console.error(`知らない引数: ${unknown.join(" ")}（使えるのは --plan ／ --json ／ --files=a,b ／ --base=枝 ／ --audit=走者が書き出した、読んだ物のファイル）`); process.exit(1); }
  const valueOf = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  // 走者の --reads= で書き出した「本当に読んだ道」を、選ぶ所の答えと突き合わせる
  if (valueOf("audit") !== undefined) {
    const graph = readPublicGraph(), screens = readScreens(graph), cases = await readCases(graph, screens), units = readUnits(graph);
    const inPublic = (path) => [path.slice(1), `${path.slice(1) || "index"}.html`].find((file) => graph.known.has(file));
    const recorded = JSON.parse(readFileSync(valueOf("audit"), "utf8"));
    const reads = Object.fromEntries(Object.entries(recorded).map(([name, paths]) => [name, [...new Set(paths.map(inPublic).filter(Boolean))]]));
    const answers = new Map();
    const chosenFor = (file) => {
      if (!answers.has(file)) answers.set(file, new Set(chooseChecks({ changed: [`public/${file}`], screens, cases, units, isOffScreen, runners: RUNNERS }).stages.flatMap((stage) => stage.names)));
      return answers.get(file);
    };
    const leaks = findLeaks({ reads, chosenFor }), missing = cases.filter((one) => !(one.name in recorded)).length;
    console.log(`${Object.keys(reads).length} 件の検査が読んだ ${answers.size} ファイルと突き合わせた。読んだのに選ばれない組は ${leaks.length} 個${missing ? `。記録に無い検査が ${missing} 件（その分は見ていない）` : ""}`);
    for (const { name, file } of leaks.slice(0, 40)) console.log(`  ${file} を触っても選ばれない: ${name}`);
    process.exit(leaks.length ? 1 : 0);
  }
  const git = (...list) => execFileSync("git", list, { cwd: ROOT, encoding: "utf8" });
  let changed;
  if (valueOf("files") !== undefined) changed = valueOf("files").split(",").filter(Boolean);
  else {
    const from = git("merge-base", valueOf("base") ?? "origin/main", "HEAD").trim();
    changed = readChanged(from);
  }
  const plan = await chooseFor(changed);
  if (args.includes("--json")) { console.log(JSON.stringify(plan)); process.exit(0); }
  console.log(`触ったファイル ${changed.length} 個`);
  for (const reason of plan.reasons) console.log(`  全部に倒す: ${reason}`);
  console.log(`計算の検査 ${plan.unitFiles.length} ファイル${plan.isEveryUnit ? "（全部）" : ""}`);
  console.log(`画面の検査 ${plan.caseCount} 件${plan.isEveryCase ? "（全部）" : ""}`);
  for (const stage of plan.stages) console.log(`  ${stage.title}: ${stage.names.length} 件`);
  if (args.includes("--plan")) process.exit(0);

  if (plan.unitFiles.length) {
    console.log("\n── 計算の検査");
    const unit = spawnSync(process.execPath, ["--test", "--test-reporter=dot", ...plan.unitFiles], { cwd: ROOT, stdio: "inherit" });
    if (unit.status !== 0) { console.log("計算の検査が落ちた。画面の検査は流していない"); process.exit(1); }
  }
  if (plan.caseCount) {
    console.log("\n── 画面の検査（落ちたら止まる）");
    const folder = mkdtempSync(join(tmpdir(), "konjaku-related-")), list = join(folder, "names.json");
    writeFileSync(list, JSON.stringify(plan.stages.flatMap((stage) => stage.names)));
    const render = spawnSync(process.execPath, ["test/render.mjs", `--names=${list}`, "--stop"], { cwd: ROOT, stdio: "inherit" });
    rmSync(folder, { recursive: true, force: true });
    if (render.status !== 0) process.exit(1);
  }
  if (!plan.unitFiles.length && !plan.caseCount) console.log("流す検査は無い");
}
