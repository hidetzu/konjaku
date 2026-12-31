// 試しの版（konjaku-dev）で配る物を、選んだ枝のフォルダから .dev-site/ に作る。
//
//   node scripts/build-dev.mjs --from=<枝を取ったフォルダ> --sha=<その commit>
//
// 枝から取るのは、public/ と、worker.js と、worker.js が読むファイルだけ。枝の設定や道具は使わない。
// 枝のコードは実行しない。字として読み、写すだけ。
// 足すのは 2 つ。検索に載せないためのヘッダーと、画面の「試しの版」の印。
// 設定（wrangler.dev.jsonc）が決めた形と違えば、何も作らずに止まる。本番の名、D1、cron が入らないようにするため。
import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// 日付（compatibility_date）だけは、本番と同じかを検査が見る
const EXPECTED = {
  $schema: "node_modules/wrangler/config-schema.json",
  name: "konjaku-dev",
  main: "./.dev-site/worker.js",
  workers_dev: true,
  preview_urls: false,
  assets: { directory: "./.dev-site/public", not_found_handling: "404-page" },
  observability: { enabled: true, logs: { enabled: true, invocation_logs: false } },
};

export const readConfig = (text) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

// 決めた形と違う項目の名を返す。知らない項目（d1_databases、triggers、env、routes、build など）も違う物に入る
export function configProblems(config) {
  const { compatibility_date: date, ...rest } = config;
  const keys = new Set([...Object.keys(EXPECTED), ...Object.keys(rest)]);
  return [...(typeof date === "string" ? [] : ["compatibility_date"]),
    ...[...keys].filter((k) => !isDeepStrictEqual(rest[k], EXPECTED[k]))];
}

// 枝の中の、ふつうのファイルか。リンクは、枝の外（道具の置き場や鍵）を指せるので通さない
function requirePlainFile(root, rel) {
  const path = join(root, rel);
  if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw new Error(`ふつうのファイルでない: ${rel}`);
  return path;
}

// worker.js から import をたどり、要るファイルを並べる
export function workerFiles(root) {
  const found = new Set(), queue = ["worker.js"];
  while (queue.length) {
    const rel = queue.pop();
    if (found.has(rel)) continue;
    const code = readFileSync(requirePlainFile(root, rel), "utf8").replace(/^\s*\/\/.*$/gm, "");
    if (/\b(?:import|require)\s*\(/.test(code)) throw new Error(`あとから読む import は、たどれない: ${rel}`);
    found.add(rel);
    for (const [, a, b] of code.matchAll(/^\s*(?:(?:import|export)\b[^"';]*\bfrom\s*["']([^"']+)["']|import\s*["']([^"']+)["'])/gm)) {
      const name = a ?? b, next = posix.join(posix.dirname(rel), name);
      if (!/^\.\.?\//.test(name) || next.startsWith("..") || !/\.m?js$/.test(next))
        throw new Error(`枝の中の JS でない物を読んでいる: ${rel} → ${name}`);
      queue.push(next);
    }
  }
  return [...found].sort();
}

function publicFiles(root, dir = "public") {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? publicFiles(root, `${dir}/${e.name}`) : [`${dir}/${e.name}`]);
}

const badge = (sha) => `<span data-dev-badge style="flex:none;margin:0 .4em;padding:0 .4em;border:1px solid;border-radius:4px;`
  + `font-size:12px;line-height:1.6;white-space:nowrap">試しの版 ${sha.slice(0, 7)}</span>`;

// 印は「今昔」の横。スマホで「今昔」を隠す画面でも残るよう、リンクの外に置く。帯の無い画面は、いちばん上に置く
export function markPage(html, sha) {
  const titled = html.replace("<title>", "<title>【試しの版】");
  const inBar = titled.replace(/<a class="brand__name"[\s\S]*?<\/a>/, (link) => link + badge(sha));
  if (inBar !== titled) return inBar;
  return titled.replace(/<main\b/, `<div style="padding:.4em">${badge(sha)}</div>\n<main`);
}

export function buildDev({ from, sha, out }) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("commit が 40 字の sha でない");
  const root = realpathSync(from);
  rmSync(out, { recursive: true, force: true });
  // 写す前に、全部がふつうのファイルかを見る。途中で止まると、写しかけが残る
  const files = [...publicFiles(root), ...workerFiles(root)];
  const sources = new Map(files.map((rel) => [rel, requirePlainFile(root, rel)]));
  for (const [rel, path] of sources) {
    const to = join(out, rel);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(path, to);
  }
  const headers = join(out, "public/_headers");
  writeFileSync(headers, `${readFileSync(headers, "utf8")}
https://:version.:subdomain.workers.dev/*
  X-Robots-Tag: noindex, nofollow
`);
  const pages = files.filter((f) => f.endsWith(".html"));
  for (const f of pages) {
    const html = markPage(readFileSync(join(out, f), "utf8"), sha);
    if (!html.includes("data-dev-badge")) throw new Error(`「試しの版」の印を付けられない: ${f}`);
    writeFileSync(join(out, f), html);
  }
  return { files: files.length, pages: pages.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const wrong = configProblems(readConfig(readFileSync(join(ROOT, "wrangler.dev.jsonc"), "utf8")));
  if (wrong.length) throw new Error(`wrangler.dev.jsonc が、試しの版の形と違う: ${wrong.join(" ")}`);
  const from = option("from");
  if (!from) throw new Error("--from が要る");
  const { files, pages } = buildDev({ from, sha: option("sha"), out: join(ROOT, ".dev-site") });
  console.log(`.dev-site に ${files} ファイルを作った（印を付けた画面 ${pages}）`);
}
