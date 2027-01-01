// 静的検査 — どの置き場が、どの置き場を読んでよいか。見るのは置いた場所だけで、コードの中身は見ない
//
// 決まりの正本は、同じ名の JSON の「置き場 → 読んでよい置き場（reads）」の 1 か所。ここには写さない。
//   終わりが / なら、その下の全部。* は、/ をまたがない名。{領域} は 1 つのフォルダの名で、読む側と同じ領域だけを指す。
//   上から見て、最初に当たった行がその置き場になる。
// 見る物は 3 つ: 表に無い向き、互いに読み合う輪、表に無い置き場。
//
// 誰が誰を読むかの集め方は、下の COLLECTORS の 2 つ。globalThis の名で受け渡す所が無くなったら、そちらを消すだけでよい。表は変えない。
// 見えない所: 住所の字だけで持つ、あとから読む部品の一覧。

import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, ok, bad, head, readCode, readRepoCode, compareWithKnown, finishAlone } from "./lib.mjs";

const { places, exceptions: EXCEPTIONS } = JSON.parse(readFileSync(join(ROOT, "test/check/dependencies.json"), "utf8"));
const patternOf = (place, area = "([^/]+)") => new RegExp(`^${place.replace(/[.]/g, "\\.").replace("*", "[^/]+").replace("{領域}", area)}${place.endsWith("/") ? "" : "$"}`);
const PLACES = Object.entries(places).map(([name, rule]) => ({ name, ...rule, pattern: patternOf(name) }));

const placeOf = (file) => PLACES.find((p) => p.pattern.test(file));
const mayRead = (from, to) => {
  const place = placeOf(from), area = place.pattern.exec(from)[1];
  return place.reads.some((r) => patternOf(r, area).test(to));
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
  // 輪。たどって自分へ戻るファイルを 1 つにまとめて言う
  const next = Object.groupBy(edges, ([a]) => a), reach = (from) => { const seen = new Set(), todo = [from]; while (todo.length) for (const [, b] of next[todo.pop()] ?? []) if (!seen.has(b)) { seen.add(b); todo.push(b); } return seen; };
  const all = new Map(names.map((f) => [f, reach(f)]));
  const cycles = uniq(names.filter((f) => all.get(f).has(f)).map((f) => names.filter((x) => all.get(f).has(x) && all.get(x).has(f)).sort().join(" と ")));
  return {
    edges, cycles,
    homeless: names.filter((f) => f.startsWith("public/") && !placeOf(f)),
    unknown: uniq(found.flatMap((x) => x.unknown)),
    broken: edges.filter(([a, b]) => placeOf(a) && !mayRead(a, b)).map((e) => e.join(" → ")),
  };
};

const say = (x) => {
  const [from, to] = x.split(" → "), place = placeOf(from);
  return `${from}: ${place.name} は ${to} を読まない。読んでよいのは ${place.reads.join("・")}。移す先: ${place.move}`;
};

head("置き場の、読む向き");
{ // 置き場 1 つに、読んではいけない相手（bad。1 つか、並び）。その決まりで落ちることを見る
  const silent = [], flags = (files) => inspect(Object.fromEntries(Object.entries(files).map(([f, s]) => [f, readCode(s, f)])));
  const callsOf = (place) => place.name.startsWith("public/") ? 2 : 1;   // globalThis の名で受け渡すのは画面だけ
  for (const place of PLACES) for (const wrong of [place.bad].flat()) {
    const file = place.name.replace("*", "x").replace("{領域}", "past").replace(/\/$/, "/x.js");
    if (placeOf(file) !== place || !placeOf(wrong)) silent.push(`${place.name} の例の置き場が違う`);
    const up = posix.relative(posix.dirname(file), wrong);
    for (const code of [`import "${up.startsWith(".") ? up : `./${up}`}";`, "g.KonjakuX.y;"].slice(0, callsOf(place)))
      if (!flags({ [file]: code, [wrong]: "g.KonjakuX = {};" }).broken.includes(`${file} → ${wrong}`)) silent.push(`${place.name} が ${wrong} を読む`);
  }
  const loop = flags({ "public/infra/a.js": 'import "./b.js";', "public/infra/b.js": 'import "./a.js";', "public/new/d.js": "" });
  if (loop.cycles.join() !== "public/infra/a.js と public/infra/b.js") silent.push("輪");
  if (loop.homeless.join() !== "public/new/d.js") silent.push("表に無い置き場");
  silent.length ? bad(`悪い例を置いても落ちない決まりが在る: ${silent.join("、")}`) : ok(`どの決まりも、悪い例で落ちる（${PLACES.reduce((n, p) => n + callsOf(p) * [p.bad].flat().length, 2)} 例）`);
}
const files = readRepoCode(), names = Object.keys(files), result = inspect(files);
// 例外を除いた、いま反している所
const broken = result.broken.filter((x) => !EXCEPTIONS.some((e) => x === `${e.file} → ${e.to}`));
{
  const { rest, problems } = compareWithKnown("→", broken, { command: "node test/check/dependencies.mjs", say });
  problems.unshift(
    ...result.homeless.map((f) => `${f}: 決まりの表に無い置き場に在る。移す先: ${PLACES.map((p) => p.name).join("・")} のどれか`),
    ...result.unknown.map((x) => `${x}: どのファイルの物か分からない（向きを見ていない所になる）`),
    ...result.cycles.map((x) => `${x}: 互いに読み合っている。両方が使う物を、読まれる側へ出す`),
  );
  for (const e of EXCEPTIONS) if (!e.file || !e.to || !e.why || !e.until || !result.broken.includes(`${e.file} → ${e.to}`)) problems.push(`例外 ${e.file} → ${e.to}: もう要らないか、わけ・いつ消すかが無い`);
  for (const p of PLACES) if (!names.some((f) => placeOf(f) === p)) problems.push(`${p.name}: 1 本も見ていない（空の置き場なら、表から消す）`);
  if (result.edges.length < 20) problems.push(`読む・読まれるを ${result.edges.length} 組しか集められない（この検査が何も見ていない）`);
  for (const p of problems) bad(p);
  if (!problems.length) ok(`${result.edges.length} 組の読む・読まれるに、新しい違反も輪も無い（残り ${rest}、例外 ${EXCEPTIONS.length}）`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) finishAlone("→", broken, process.argv.slice(2));
