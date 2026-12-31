// 静的検査 — 置き場（層）の形。いくつものファイルを見て分かること
//
// 決まりの正本は layers.json の 1 か所（読んでよい相手、使ってはいけない物、例外）。ここには写さない。
//   使ってはいけない物（kinds）は、ESLint が入って同じ物を見るようになったら、こちらから消す。
// いま反している所は layers-known.json に「どのファイル → 何」で在る。減るだけで、足さない。
//   node test/check/layers.mjs --progress [版]   main（か、渡した版）から減った線を出す。整理の PR の本文に貼る
//   node test/check/layers.mjs --write           直った行を layers-known.json から消す。増える分は書かない
//
// 誰が誰を読むかの集め方は、下の COLLECTORS の 2 つ。全部が import に替わったら、globalThis の 1 つを消すだけでよい。表は変えない。
// 見えない所: near-late.js が字で持つ部品の一覧。計算の関数へ、読む口を渡していること（中で待てば「待つこと」で落ちる）。

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, ok, bad, warn, head, listPublic, PUB, stripJs } from "./lib.mjs";

const KNOWN = "test/check/layers-known.json";
const { layers: LAYERS, kinds: KINDS, permits: PERMITS, allowedStrings: ALLOWED_STRINGS, exceptions: EXCEPTIONS } = JSON.parse(readFileSync(join(ROOT, "test/check/layers.json"), "utf8"));

const layerOf = (file) => LAYERS.find((l) => new RegExp(l.files).test(file));
const mayRead = (from, to) => {
  const layer = layerOf(from), part = new RegExp(layer.files).exec(from)[1] ?? "";
  return layer.reads.some((r) => new RegExp(r.replaceAll("$1", part)).test(to));
};

// 部品の名（Konjaku…・create…）と、外から来た部品が置く名
const namePattern = (names) => new RegExp(`(?<![\\p{L}\\p{N}_$])(Konjaku[\\p{L}\\p{N}_]*|create[A-Z]\\w*${names.filter((n) => !/^(?:Konjaku|create)/.test(n)).map((n) => `|${n}`).join("")})(?![\\p{L}\\p{N}_])`, "gu");
const byGlobal = (files) => {
  const owners = new Map(), edges = [], unknown = [];
  for (const [f, { code }] of Object.entries(files)) for (const [, name] of code.matchAll(/[\w$]\.(Konjaku[\p{L}\p{N}_]*|create[A-Z]\w*)\s*=(?!=)/gu)) owners.set(name, [...(owners.get(name) ?? []), f]);
  for (const [f, { provides = [] }] of Object.entries(files)) for (const name of provides) owners.set(name, [f]);
  for (const [f, { code }] of Object.entries(files)) if (f.startsWith("public/")) for (const [, name] of code.matchAll(namePattern([...owners.keys()]))) {
    if (!owners.has(name)) { if (name.startsWith("Konjaku")) unknown.push(`${f} の ${name}`); }
    else if (!owners.get(name).includes(f)) for (const o of owners.get(name)) edges.push([f, o]);
  }
  return { edges, unknown };
};
const byImport = (files) => {
  const edges = [], unknown = [];
  for (const [f, { code }] of Object.entries(files))
    for (const [, path] of code.matchAll(/(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*["'`](\.[^"'`]+)["'`]/g)) {
      const to = posix.join(posix.dirname(f), path);
      if (to in files) edges.push([f, to]); else unknown.push(`${f} の ${path}`);
    }
  return { edges, unknown };
};
const COLLECTORS = [byGlobal, byImport];

const uniq = (list) => [...new Set(list)].sort();
const inspect = (files) => {
  const found = COLLECTORS.map((c) => c(files)), names = Object.keys(files);
  const edges = uniq(found.flatMap((x) => x.edges.map((e) => e.join(" → ")))).map((e) => e.split(" → "));
  const homeless = names.filter((f) => f.startsWith("public/") && !layerOf(f)), housed = names.filter((f) => layerOf(f));
  const reads = edges.filter(([a, b]) => layerOf(a) && !mayRead(a, b)).map((e) => e.join(" → "));
  const uses = housed.flatMap((f) => layerOf(f).never.filter((kind) => !PERMITS.some((p) => p.file === f && p.kinds.includes(kind))).flatMap((kind) => {
    const { pattern, in: where, each } = KINDS[kind], re = new RegExp(pattern, "gu");
    const inStrings = () => {   // 字の中を見る物。名指しで許した字は、その形で書いてある分だけ外す
      const rest = [...files[f].strings];
      for (const a of ALLOWED_STRINGS) if (a.kind === kind && new RegExp(a.files).test(f))
        for (const [, s] of files[f].code.matchAll(new RegExp(a.around, "g"))) if (rest.includes(s)) rest.splice(rest.indexOf(s), 1);
      const hits = rest.filter((s) => s.search(re) >= 0).map((s) => s.replace(/\s+/g, " "));
      return each ? hits : hits.length ? ["在る"] : [];
    };
    const hits = where === "strings" ? inStrings() : files[f].code.match(re) ?? [];
    return uniq(hits).map((hit) => `${f} ⇒ ${kind}: ${hit}`);
  }));
  // 同じ資料（配るデータの名と、外の住所の頭）を書いているファイルは 1 つだけ
  const places = new Map();
  for (const f of names.filter((x) => x.startsWith("public/"))) for (const [, at] of files[f].code.matchAll(/["'`](\.\/data\/[\w./-]+|https:\/\/[\w.-]+(?:\/[\w.-]+)*)/g)) places.set(at, uniq([...(places.get(at) ?? []), f]));
  const shared = [...places].filter(([, at]) => at.length > 1).flatMap(([what, at]) => at.map((f) => `${f} ⇒ 同じ資料: ${what}`));
  // 輪。たどって自分へ戻るファイルを 1 つにまとめて言う
  const next = Object.groupBy(edges, ([a]) => a), reach = (from) => { const seen = new Set(), todo = [from]; while (todo.length) for (const [, b] of next[todo.pop()] ?? []) if (!seen.has(b)) { seen.add(b); todo.push(b); } return seen; };
  const all = new Map(names.map((f) => [f, reach(f)]));
  const cycles = uniq(names.filter((f) => all.get(f).has(f)).map((f) => names.filter((x) => all.get(f).has(x) && all.get(x).has(f)).sort().join(" と ")));
  return { edges, homeless, unknown: uniq(found.flatMap((x) => x.unknown)), broken: [...reads, ...uses, ...shared].sort(), cycles };
};
const read = (code, file) => { const strings = []; return { code: stripJs(code, file, (s) => strings.push(s)), strings }; };

const readRepo = () => Object.fromEntries([
  ...listPublic(/\.js$/, ["sw.js"]).map((f) => `public/${f}`),
  ...readdirSync(ROOT).filter((f) => f.endsWith(".js")),
  ...["scripts", "server"].filter((d) => existsSync(join(ROOT, d))).flatMap((d) => readdirSync(join(ROOT, d), { recursive: true }).map(String).filter((f) => /\.m?js$/.test(f)).map((f) => `${d}/${f}`)),
].map((f) => [f, read(readFileSync(join(ROOT, f), "utf8"), f)])
  .concat(readdirSync(join(PUB, "vendor")).filter((f) => f.endsWith(".js")).map((f) => [`public/vendor/${f}`, { code: "", strings: [], provides: [...readFileSync(join(PUB, "vendor", f), "utf8").matchAll(/^var (\w+)=/gm)].map((m) => m[1]) }])));
// 例外を除いた、いま反している所
const brokenNow = (result) => result.broken.filter((x) => !EXCEPTIONS.some((e) => x === `${e.file} → ${e.to}`));

// 控えの形は { ファイル: [読んでいる相手か、「使っている物: 字」] }。中では 1 行ずつの字で持つ
const flat = (known) => Object.entries(known).flatMap(([f, list]) => list.map((x) => `${f} ${x.includes(": ") ? "⇒" : "→"} ${x}`)).sort();
const fold = (lines) => { const out = {}; for (const [f, x] of lines.map((l) => l.split(/ → | ⇒ /))) (out[f] ??= []).push(x); return `{\n${Object.entries(out).map(([f, l]) => `  ${JSON.stringify(f)}: ${JSON.stringify(l)}`).join(",\n")}\n}\n`; };

const say = (x) => {
  const [from, to] = x.split(/ → | ⇒ /), layer = layerOf(from);
  if (x.includes("⇒ 同じ資料")) return `${from}: ${to} を、ほかのファイルも書いている。移す先: source/ の 1 つに寄せる`;
  return `${from}: ${layer.name} は ${x.includes(" → ") ? `${to} を読まない` : `「${to}」を使わない`}。移す先: ${layer.move}`;
};

head("置き場（層）の形");
{ // 決まり 1 つに悪い例 1 つ。その決まりで落ちることを見る
  const silent = [], flags = (files) => inspect(Object.fromEntries(Object.entries(files).map(([f, s]) => [f, read(s, f)])));
  for (const l of LAYERS) {
    if (layerOf(l.sample) !== l || layerOf(l.badRead) === undefined) silent.push(`${l.name} の例の置き場が違う`);
    const up = posix.relative(posix.dirname(l.sample), l.badRead);
    for (const code of [`import "${up.startsWith(".") ? up : `./${up}`}";`, "g.KonjakuX.y;"].slice(0, l.sample.startsWith("public/") ? 2 : 1))
      if (!flags({ [l.sample]: code, [l.badRead]: "g.KonjakuX = {};" }).broken.includes(`${l.sample} → ${l.badRead}`)) silent.push(`${l.name} が ${l.badRead} を読む`);
    for (const kind of l.never) if (!flags({ [l.sample]: KINDS[kind].sample }).broken.some((x) => x.startsWith(`${l.sample} ⇒ ${kind}: `))) silent.push(`${l.name} の「${kind}」`);
  }
  for (const a of ALLOWED_STRINGS) {   // 許した形だけを通し、同じ字でも、ほかの形なら落ちる
    const file = ["public/domain/x.js", "public/domain/land/landform.js", "public/domain/place/address-candidates.js"].find((f) => new RegExp(a.files).test(f));
    if (!a.why || flags({ [file]: a.sample }).broken.length || !flags({ [file]: `${a.sample} f(${a.sample.match(/"[^"]+"/)[0]});` }).broken.length) silent.push(`名指しで許した字「${a.why}」`);
  }
  const loop = flags({ "public/source/a.js": 'import "./b.js";', "public/source/b.js": 'import "./a.js"; f("./data/x.json");', "public/source/c.js": 'f("./data/x.json")', "public/new/d.js": "" });
  if (loop.cycles.join() !== "public/source/a.js と public/source/b.js") silent.push("輪");
  if (loop.broken.filter((x) => x.includes("同じ資料")).length !== 2) silent.push("同じ資料");
  if (loop.homeless.join() !== "public/new/d.js") silent.push("表に無い置き場");
  const count = LAYERS.reduce((n, l) => n + (l.sample.startsWith("public/") ? 2 : 1) + l.never.length, 3 + ALLOWED_STRINGS.length);
  silent.length ? bad(`悪い例を置いても落ちない決まりが在る: ${silent.join("、")}`) : ok(`どの決まりも、悪い例で落ちる（${count} 例）`);
}
{
  const result = inspect(readRepo()), now = brokenNow(result), rest = flat(JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8")));
  const added = now.filter((x) => !rest.includes(x)), fixed = rest.filter((x) => !now.includes(x));
  const badExceptions = EXCEPTIONS.filter((e) => !e.file || !e.to || !e.why || !e.until || !result.broken.includes(`${e.file} → ${e.to}`));
  const problems = [
    ...result.homeless.map((f) => `${f}: 決まりの表に無い置き場に在る。移す先: ${LAYERS.map((l) => l.name).join("・")} のどれか`),
    ...result.unknown.map((x) => `${x}: どのファイルの物か分からない（向きを見ていない所になる）`),
    ...result.cycles.map((x) => `${x}: 互いに読み合っている。両方が使う物を、読まれる側へ出す`),
    ...added.map(say),
    ...fixed.map((x) => `${x}: もう反していない。${KNOWN} から消す（node test/check/layers.mjs --write）`),
    ...badExceptions.map((e) => `例外 ${e.file} → ${e.to}: もう要らないか、わけ・いつ消すかが無い`),
  ];
  if (result.edges.length < 20) problems.push(`読む・読まれるを ${result.edges.length} 組しか集められない（この検査が何も見ていない）`);
  // 「残り」へ足して通すのを防ぐ。main と分かれた所の行の数を、超えられない
  try {
    const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const at = git("merge-base", "HEAD", "origin/main");
    if (git("ls-tree", "--name-only", at, KNOWN)) {
      const before = flat(JSON.parse(git("show", `${at}:${KNOWN}`)));
      if (rest.length > before.length) problems.push(`${KNOWN} が ${before.length} 行から ${rest.length} 行に増えた。減らすだけにする`);
    }
  } catch { warn(`${KNOWN} を main とくらべていない（origin/main が無い）`); }
  for (const p of problems) bad(p);
  if (!problems.length) ok(`${result.edges.length} 組の読む・読まれるに、新しい違反も輪も無い（残り ${rest.length}、例外 ${EXCEPTIONS.length}）`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = brokenNow(inspect(readRepo())), git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
  const [mode, version] = process.argv.slice(2), lines = (list) => list.map((x) => `- ${x}`).join("\n") || "- 無し";
  if (mode === "--write") writeFileSync(join(ROOT, KNOWN), fold(flat(JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8"))).filter((x) => now.includes(x))));
  if (mode === "--progress") {
    const at = version ?? git("merge-base", "HEAD", "origin/main");
    if (!git("ls-tree", "--name-only", at, KNOWN)) { console.log(`\n${at} には、まだ ${KNOWN} が無い。くらべられない`); process.exit(1); }
    const before = flat(JSON.parse(git("show", `${at}:${KNOWN}`)));
    const gone = before.filter((x) => !now.includes(x)), come = now.filter((x) => !before.includes(x));
    console.log(`\n残り ${before.length} → ${now.length}\n\n減った線（${gone.length}）\n${lines(gone)}\n\n増えた線（${come.length}）\n${lines(come)}`);
  }
}
