// import で引く名が、相手の export に在ること。無ければ、画面は動き出さない（相手の名を 1 つ替えただけで、画面ごと止まる）。
//   ほかの検査は、import と export の行を外して動かすので（test/unit/lib.mjs の asScript）、ここが合っていなくても緑になる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { stripJs } from "../check/lib.mjs";

const PUBLIC = new URL("../../public/", import.meta.url);
const NAME = "[\\p{L}\\p{N}_$]+", listOf = (text) => text.split(",").map((x) => x.trim()).filter(Boolean);
const findProblems = (files) => {
  const out = [], exported = {};
  for (const [f, code] of Object.entries(files)) {
    const listed = [...code.matchAll(/^export \{([\s\S]*?)\};$/gm)].flatMap((m) => listOf(m[1]));
    for (const x of listed) if (!new RegExp(`^${NAME}(?: as ${NAME})?$`, "u").test(x)) out.push(`${f}: export に書けない形: ${x}`);
    exported[f] = new Set([...listed.map((x) => x.split(" as ").at(-1)), ...[...code.matchAll(new RegExp(`^export (?:const|function|async function|class) (${NAME})`, "gmu"))].map((m) => m[1])]);
  }
  // 橋に載せた名と、export の名がそろうこと。引数で渡した先など、使う所では追いきれない物も在るため
  for (const [f, code] of Object.entries(files)) for (const { index, 0: head } of code.matchAll(/^(?:export const \w+ = )?globalThis\.Konjaku[\p{L}\p{N}_]* = \{/gmu)) {
    if (!exported[f].size) continue;   // まだ import に替えていない
    const start = index + head.length; let end = start;
    for (let depth = 1; depth; end++) depth += "{([".includes(code[end]) ? 1 : "})]".includes(code[end]) ? -1 : 0;
    let depth = 0; const entries = [""];
    for (const c of code.slice(start, end - 1)) { depth += "{([".includes(c) ? 1 : "})]".includes(c) ? -1 : 0; if (c === "," && !depth) entries.push(""); else entries[entries.length - 1] += c; }
    const missing = entries.map((x) => x.trim().split(/\s*:/)[0]).filter((x) => x && !exported[f].has(x));
    if (missing.length) out.push(`${f}: 橋には在るのに、export に無い: ${missing.join("、")}`);
  }
  let count = 0;
  for (const [f, code] of Object.entries(files)) for (const [, what, path] of code.matchAll(/^import (?:(.+?) from )?"(\.[^"]+)";$/gm)) {
    const to = posix.join(posix.dirname(f), path), all = what?.match(/^\* as (\S+)$/)?.[1];
    if (!(to in files)) { out.push(`${f}: ${path} が無い`); continue; }
    if (!what) continue;
    const body = stripJs(code, f).replace(/^import .*$/gm, "");
    // 別の名に入れた物（const phone = KonjakuSavedPhone;）から引く名も見る
    const names = !all ? [] : [all, ...[...body.matchAll(new RegExp(`(?:const|,) (${NAME}) = ${all}(?=[,;])`, "gu"))].map((m) => m[1])];
    const used = !all ? listOf(what.replace(/[{}]/g, "")) : [
      ...names.flatMap((n) => [...body.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_$.])${n}\\.(${NAME})`, "gu"))].map((m) => m[1])),
      ...[...body.matchAll(new RegExp(`\\{([^{}]*)\\} = ${all}(?![\\p{L}\\p{N}_.])`, "gu"))].flatMap((m) => listOf(m[1]).map((x) => x.split(/[:=\s]/)[0]))];
    for (const name of new Set(used)) { count++; if (!exported[to].has(name)) out.push(`${f}: ${to} は ${name} を外へ出していない`); }
    if (all && new RegExp(`(?<![\\p{L}\\p{N}_$.])${all}\\.${NAME}\\s*=(?![=>])`, "u").test(body)) out.push(`${f}: ${all} の中身を書き替えている（import した物は書き替えられない）`);
  }
  return { out, count };
};

test("import で引く名は、どれも相手が外へ出している", () => {
  const files = readdirSync(PUBLIC, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && !f.startsWith("vendor/"));
  assert.deepEqual(findProblems(Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, PUBLIC), "utf8")]))).out, []);
});

test("合っていなければ、どれも言う", () => {
  const a = "export { one, two as second };\nexport const three = 3;";
  const of = (code, other = a) => findProblems({ "x/a.js": other, "b.js": code }).out;
  assert.deepEqual(findProblems({ "x/a.js": a, "b.js": 'import * as A from "./x/a.js";\nA.one(A.second);\nconst { three: t } = A;' }), { out: [], count: 3 });
  assert.deepEqual(of('import * as A from "./x/a.js";\nA.two();'), ["b.js: x/a.js は two を外へ出していない"]);
  assert.deepEqual(of('import * as A from "./x/a.js";\nconst n = 1, B = A;\nB.one(B.four);'), ["b.js: x/a.js は four を外へ出していない"]);
  assert.deepEqual(of('import { one, four } from "./x/a.js";'), ["b.js: x/a.js は four を外へ出していない"]);
  assert.deepEqual(of('import "./y.js";'), ["b.js: ./y.js が無い"]);
  assert.equal(of('import * as A from "./x/a.js";\nA.one = 1;').length, 1);
  assert.deepEqual(of("", "export const all = globalThis.KonjakuA = 1;\nglobalThis.KonjakuA = { one, two: () => f(1, 2) };"), ["x/a.js: 橋には在るのに、export に無い: one、two"]);
  assert.deepEqual(of("", "export { one, ...make() };"), ["x/a.js: export に書けない形: ...make()"]);
});
