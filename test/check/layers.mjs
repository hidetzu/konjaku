// 静的検査 — 置き場ごとの、コードの中身。使ってはいけない物と、同じ資料を 2 か所に書くこと
//
// 決まりの正本は、同じ名の JSON の 1 か所（使ってはいけない物、名指しで許す物）。ここには写さない。
//   使ってはいけない物（kinds）は、ESLint が入って同じ物を見るようになったら、こちらから消す。
// 誰が誰を読んでよいかは、読む向きの検査が見る。
// 見えない所: 計算の関数へ、読む口を渡していること（中で待てば「待つこと」で落ちる）。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, ok, bad, head, readCode, readRepoCode, compareWithKnown, finishAlone } from "./lib.mjs";

const { layers: LAYERS, kinds: KINDS, permits: PERMITS, allowedStrings: ALLOWED_STRINGS } = JSON.parse(readFileSync(join(ROOT, "test/check/layers.json"), "utf8"));

const layerOf = (file) => LAYERS.find((l) => new RegExp(l.files).test(file));

const uniq = (list) => [...new Set(list)].sort();
const inspect = (files) => {
  const names = Object.keys(files), homeless = names.filter((f) => f.startsWith("public/") && !layerOf(f)), housed = names.filter((f) => layerOf(f));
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
  return { homeless, broken: [...uses, ...shared].sort() };
};

const say = (x) => {
  const [from, what] = x.split(" ⇒ "), layer = layerOf(from);
  if (what.startsWith("同じ資料")) return `${from}: ${what} を、ほかのファイルも書いている。移す先: infra/ の 1 つに寄せる`;
  return `${from}: ${layer.name} は 「${what}」を使わない。移す先: ${layer.move}`;
};

head("置き場ごとの、コードの中身");
{ // 決まりごとに悪い例を置き、その決まりで落ちることを見る
  const samplesOf = (kind) => [KINDS[kind].sample].flat();
  const silent = [], flags = (files) => inspect(Object.fromEntries(Object.entries(files).map(([f, s]) => [f, readCode(s, f)])));
  for (const l of LAYERS) {
    if (layerOf(l.sample) !== l) silent.push(`${l.name} の例の置き場が違う`);
    for (const kind of l.never) for (const sample of samplesOf(kind)) if (!flags({ [l.sample]: sample }).broken.some((x) => x.startsWith(`${l.sample} ⇒ ${kind}: `))) silent.push(`${l.name} の「${kind}」: ${sample}`);
  }
  for (const a of ALLOWED_STRINGS) {   // 許した形だけを通し、同じ字でも、ほかの形なら落ちる
    const file = ["public/domain/x.js", "public/domain/land/landform.js", "public/domain/place/address-candidates.js", "public/domain/usage/usage-lists.js"].find((f) => new RegExp(a.files).test(f));
    if (!a.why || flags({ [file]: a.sample }).broken.length || !flags({ [file]: `${a.sample} f(${a.sample.match(/"[^"]+"/)[0]});` }).broken.length) silent.push(`名指しで許した字「${a.why}」`);
  }
  const twice = flags({ "public/infra/b.js": 'f("./data/x.json");', "public/infra/c.js": 'f("./data/x.json")', "public/new/d.js": "" });
  if (twice.broken.filter((x) => x.includes("同じ資料")).length !== 2) silent.push("同じ資料");
  if (twice.homeless.join() !== "public/new/d.js") silent.push("表に無い置き場");
  const count = LAYERS.reduce((n, l) => n + l.never.flatMap(samplesOf).length, 2 + ALLOWED_STRINGS.length);
  silent.length ? bad(`悪い例を置いても落ちない決まりが在る: ${silent.join("、")}`) : ok(`どの決まりも、悪い例で落ちる（${count} 例）`);
}
const files = readRepoCode(), { homeless, broken } = inspect(files);
{
  const { rest, problems } = compareWithKnown("⇒", broken, { command: "node test/check/layers.mjs", say });
  problems.unshift(...homeless.map((f) => `${f}: 決まりの表に無い置き場に在る。移す先: ${LAYERS.map((l) => l.name).join("・")} のどれか`));
  if (Object.keys(files).length < 20) problems.push(`コードを ${Object.keys(files).length} 本しか集められない（この検査が何も見ていない）`);
  for (const p of problems) bad(p);
  if (!problems.length) ok(`${Object.keys(files).length} 本のコードに、置き場で使わない物が増えていない（残り ${rest}）`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) finishAlone("⇒", broken, process.argv.slice(2));
