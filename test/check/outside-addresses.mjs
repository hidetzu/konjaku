// 静的検査 — 取得先の住所を、外から読む部品のほかに書かない
//
// 層の名（seamlessphoto など）、道の切れ端（/xyz/ など）、1 枚の住所の組み立て（…/${z}/${x}/${y}.png）を、コメントを除いた文字列・テンプレート・正規表現から拾う。
//   製品で書いてよいのは、外から読む部品（infra の下）と、借りた部品だけ。画面も Domain も、住所を知らない。
//   検査で書いてよいのは、外から読む部品の検査、作り物の道具、取得先が生きているかを確かめる検査、プライバシーの検査、静的検査。
//   検査と台本では、頼む相手の名も拾う。製品の相手の名は、ほかの静的検査が見ているので、ここでは見ない（押すリンクも、そちら）。
// いま在る分は、ファイルごとの数で控えに在る。増えたら落とす。減ったら知らせるだけで、落とさない。
//   直したあとに --write を付けて動かすと、減った数を控えへ書く。増える分は書かない。--list は、見つけた行を全部出す
// 見えない所: 字をつなげて作った層の名と、変数に入れてから組み立てた住所。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, ok, bad, warn, head, stripJs } from "./lib.mjs";

const KNOWN = "test/check/outside-addresses-known.json";
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

// 取得先ごとの、住所に出てくる字
// 頼む相手の名は、プライバシーの検査と同じ 1 枚から読む。名の終わりの 3 つ（gsi.go.jp など）だけの書き方と、正規表現の中の「\\.」も拾う
const HOSTS = Object.keys(JSON.parse(readFileSync(join(ROOT, "test/check/outside-hosts.json"), "utf8")).asked);
const HOST = new RegExp([...new Set(HOSTS.map((host) => host.split(".").slice(-3).join(".")))].map((host) => host.replaceAll(".", "\\\\?\\.")).join("|"));
const WORDS = {
  "住所の道": /\/xyz\b|\bxyz\\?\//,
  "空中写真": /seamlessphoto|\bort_|\bort\[|gazo\d|\bgazo\b/,
  "明治期": /\bswale\b(?!-legend)/,
  "標高": /dem_png|dem5[ab]|\/dem\b|\bdem\[/,
  "地形": /landformclassification|\.geojson|geojson\$/,
  "下地": /optimal_bvmap|pmtiles|\/pale\b|^pale$/,
  "住所検索": /AddressSearch|address-search|msearch/,
  "町名": /LonLatToAddress|mreversegeocoder|reverse-geocoder/,
  "地盤": /j-shis|jshis|bosai|meshinfo/,
};
const ALLOWED = [/^public\/infra\//, /^public\/vendor\//, /^test\/unit\/infra\//, /^test\/render\/fake\//, /^test\/render\/basemap-fake\.mjs$/, /^test\/render\/privacy\.mjs$/, /^test\/check\//,
  /^test\/(?:source|vector)-live-check\.mjs$/, /^test\/unit\/(?:source|vector)-live-check\.test\.mjs$/];
const REGEX = /(?<=(?:^|[(,=:[!&|?{};+\-*%~^<>])\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\n\\])*\]|[^/\n\\[])+\/[dgimsuvy]*/gm;
const TILE_PATH = /`[^`\n]*\$\{[^}]*\}\/\$\{[^}]*\}\/\$\{[^}]*\}\.[^`\n]*`/g;

/** 1 つのファイルから拾う。返りは { line, kind, text } の並び。 */
export const addressesIn = (file, source) => {
  const picked = [], found = [], isShipped = file.startsWith("public/");
  const body = stripJs(source.replace(/^#!.*/, ""), file, (text, start, end) => picked.push({ text, start, end }));
  const lineAt = (at) => body.slice(0, at).split("\n").length;
  // import と export … from の行の字は、住所ではない
  const isImport = (at) => /^\s*(?:import\b|export\b[^\n]*\bfrom\b|\}\s*from\b)/.test(body.slice(body.lastIndexOf("\n", at) + 1).split("\n")[0]);
  let blank = body;
  for (const { start, end } of picked) blank = blank.slice(0, start) + " ".repeat(end - start) + blank.slice(end);
  for (const hit of blank.matchAll(REGEX)) picked.push({ text: hit[0], start: hit.index });
  for (const hit of body.matchAll(TILE_PATH)) found.push({ line: lineAt(hit.index), kind: "1 枚の住所の組み立て", text: hit[0] });
  for (const { text, start } of picked) {
    if (isImport(start)) continue;
    const kinds = Object.keys(WORDS).filter((kind) => WORDS[kind].test(text)), own = kinds.filter((kind) => kind !== "住所の道");
    if (kinds.length || (!isShipped && HOST.test(text))) found.push({ line: lineAt(start), kind: (own.length ? own : kinds.length ? kinds : ["相手の名"]).join("・"), text: text.replace(/\s+/g, " ").slice(0, 100) });
  }
  return found.sort((a, b) => a.line - b.line);
};

const files = git("ls-files", "-z", "public", "server", "scripts", "test").split("\0").filter((f) => /\.(?:mjs|cjs|js)$/.test(f) && existsSync(join(ROOT, f)));
const found = files.filter((f) => !ALLOWED.some((where) => where.test(f))).map((f) => [f, addressesIn(f, readFileSync(join(ROOT, f), "utf8"))]);
const readKnown = () => JSON.parse(readFileSync(join(ROOT, KNOWN), "utf8"));
const sum = (table) => Object.values(table).reduce((a, b) => a + b, 0);

head("取得先の住所を、外から読む部品のほかに書かない");
{ // 拾う物と、拾わない物
  const cases = [
    ["public/pages/a.js", "const a = `${base}/pale/${z}/${x}/${y}.png`; // /xyz/seamlessphoto/", "1 枚の住所の組み立て 下地"],
    ["public/pages/a.js", "import { TILES } from \"../infra/gsi-tiles.js\"; const link = \"https://maps.gsi.go.jp/development/ichiran.html\";", ""],
    ["test/render/a.mjs", "page.route(/\\/xyz\\/(ort_|gazo)/, stop); const at = \"https://cyberjapandata.gsi.go.jp\"; const own = \"https://konjaku.example/\";", "相手の名 空中写真"],
    ["test/unit/a.test.mjs", "const era = \"gazo1\", rest = 4 / 2 / 1;", "空中写真"],
  ];
  const wrong = cases.map(([f, text, want]) => [f, addressesIn(f, text).map((x) => x.kind).join(" "), want]).filter(([, got, want]) => got !== want);
  wrong.length ? bad(`住所の拾い方が違う: ${wrong.map(([f, got, want]) => `${f} で「${got}」（「${want}」のはず）`).join("、")}`)
    : ok(`層の名・道の切れ端・1 枚の住所の組み立てを拾い、コメントと import は拾わない（${cases.length} 種類）`);
}
{
  const known = readKnown(), now = new Map(found.map(([f, list]) => [f, list.length])), problems = [];
  for (const [f, list] of found) if (list.length > (known[f] ?? 0))
    problems.push(`${f}: 取得先の住所が ${known[f] ?? 0} から ${list.length} に増えた。住所は、外から読む部品に置く。検査は、作り物の土地と、その返事の届き方で書く（${list.map((x) => `${x.line} 行目 ${x.kind}`).join("、")}）`);
  const shrunk = Object.entries(known).filter(([f, n]) => (now.get(f) ?? 0) < n).map(([f, n]) => `${f} ${n} → ${now.get(f) ?? 0}`);
  if (shrunk.length) warn(`取得先の住所が減った。控えを直せる（node test/check/outside-addresses.mjs --write）: ${shrunk.join("、")}`);
  if (files.length < 300) problems.push(`${files.length} ファイルしか見ていない（この検査が何も見ていない）`);
  // 控えの数を増やして通すのを防ぐ。main と分かれた所の合計を、超えられない
  try {
    const at = git("merge-base", "HEAD", "origin/main");
    if (git("ls-tree", "--name-only", at, KNOWN)) {
      const before = sum(JSON.parse(git("show", `${at}:${KNOWN}`)));
      if (sum(known) > before) problems.push(`${KNOWN} の合計が ${before} から ${sum(known)} に増えた。減らすだけにする`);
    }
  } catch { warn(`${KNOWN} を main とくらべていない（origin/main が無い）`); }
  for (const p of problems) bad(p);
  if (!problems.length) ok(`取得先の住所は増えていない（残り ${sum(known)}、${Object.keys(known).length} ファイル。${files.length} ファイルを見た）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--list")) for (const [f, list] of found) for (const x of list) console.log(`${f}:${x.line}\t${x.kind}\t${x.text}`);
  if (process.argv.includes("--write")) {
    const known = readKnown(), next = found.map(([f, list]) => [f, Math.min(list.length, known[f] ?? 0)]).filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1));
    writeFileSync(join(ROOT, KNOWN), `${JSON.stringify(Object.fromEntries(next), null, 2)}\n`);
  }
}
