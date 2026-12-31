// 場所ごとの答えを、⚠ **静的な HTML として事前に作る**（2026-10-10。hidetzu/konjaku#535）。
//
// ⚠ **なぜ要るか**（⚠ 実測 2026-10-10）:
//   ⚠ **Search Console の検索での表示回数が 0。**
//   ⚠ **索引の下地は生きている**（robots.txt 200 ／ sitemap.xml 200 ／ X-Robots-Tag 無し）。
//   ⚠ **足りないのは「検索される語」**。⚠ **索引にある 4 ページに地名が 1 つも無い。**
//   ⚠ **人が検索するのは地名を含む語**（「東京駅 昔」など）。
//
// ⚠ **判定を 2 つ持たない**（`CLAUDE.md` §3）。
//   ⚠ **ここは判定を書かない。**⚠ **本番の画面をそのまま開き、⚠ 出た答えの字を写すだけ。**
//   ⚠ **字は `public/words.js` / `public/answer.js` が持つ**（`.claude/rules/domain.md`）。
//   ⚠ **だから「生成した答え」と「ブラウザで開いた答え」は、⚠ 同じコードから出る。**
//
// ⚠ **取れなかったら、⚠ ページを作らない**（`CLAUDE.md` §1）。
//   ⚠ **古い答えを配らない。**⚠ **「無い」とも書かない。**⚠ **黙って出さない。**
//
// ⚠ **いつの答えかを、⚠ ページに書く**（`CLAUDE.md` §6）。
//   ⚠ **地理院の資料が変われば答えも変わる。**⚠ **生成物は git に入れるので、⚠ 差分で気づける。**
//
// ## 使い方
//
//   npm run build-place              ⚠ 作る
//   npm run build-place -- --check   ⚠ 作らずに、⚠ いまの生成物と突き合わせるだけ
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { dateString } from "../record-date.js";
import { SITE_ORIGIN } from "./site.mjs";
import "../public/esc.js";

// ⚠ **1 地点だけ**（hidetzu/konjaku#535 の Out of Scope）。
//   ⚠ **2 地点以上・一覧・検索は、⚠ `.claude/rules/domain.md` の MUST が禁じている。**
//   ⚠ **増やすのは、⚠ 1 地点で効いたかを読めてから**（`docs/adr/0112` の線に届くまで言えない）。
const site = [
  { slug: "tokyo-station", name: "東京駅", lat: 35.6812, lon: 139.7671 },
];

const ROOT = join(import.meta.dirname, "..");
const PORT = Number(process.env.BUILD_PLACE_PORT ?? 8124);
const CHECK = process.argv.includes("--check");
// ⚠ **人が読む日付なので JST**（計測の日も日本時間。決めるのは `record-date.js`）。
const today = dateString();

// ⚠ **答えを待つ。**⚠ **器ではなく、⚠ 結果の字を待つ**（`CLAUDE.md` §9）。
//   ⚠ **`#gloss` の初期値は全角空白 1 つ**（`public/index.html`）。⚠ **それを「出た」と読まない。**
const waitForAnswer = (p) => p.waitForFunction(() => {
  const g = document.querySelector("#gloss")?.textContent?.trim() ?? "";
  return g.length > 0 && g !== "　";
}, null, { timeout: 25000 });

// ⚠ **答えが揃っているか。**⚠ **揃っていないものは、⚠ ページを作らない。**
//   ⚠ **`#gloss` の初期値（全角空白）を「答え」と読まない。**
const isAnswerComplete = (answerTexts) => !!(answerTexts && answerTexts.answer && answerTexts.answer !== "\u3000" && answerTexts.secondLine);

const readAnswer = (p) => p.evaluate(() => {
  const t = (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
  const isShown = (s) => { const e = document.querySelector(s); return e ? !e.hidden : false; };
  return {
    credit: isShown("#glossSrc") ? t("#glossSrc") : null,
    answer: t("#gloss"),
    secondLine: t("#sub"),
    supplement: isShown("#glossNote") ? t("#glossNote") : null,
  };
});

// ⚠ **HTML の中の字は、⚠ ここで作らない。**⚠ **画面から写したものだけを入れる。**
//   ⚠ **例外は、⚠ この画面そのものの説明と導線**（⚠ 新しい語を作らない形で書く）。
const { esc } = globalThis.KonjakuEsc;

// 出典は、だれの何という資料かまで書く。画面の名乗り（answer.js の SOURCE）だけでは、国土地理院の名がそばに無い。
//   ここに無い名乗りが来たら、出典を書けないので、ページを作らない。
const SOURCE_NAMES = { "明治期の地図": "「明治期の低湿地」" };
// 2 行目が「いまの地形は」と言うときの資料。名は、くわしく画面の「読んだ資料」と同じ。
const LANDFORM_SOURCE_NAME = "「地形分類（自然地形）」";
const listSourceNames = (answerTexts) =>
  [answerTexts.credit && SOURCE_NAMES[answerTexts.credit], answerTexts.secondLine.startsWith("いまの地形は") && LANDFORM_SOURCE_NAME].filter(Boolean).join("");
const hasSourceName = (answerTexts) => !answerTexts.credit || Object.hasOwn(SOURCE_NAMES, answerTexts.credit);

// ⚠ **題と説明は 1 か所で作る**（⚠ `title` と `og:title` を別に書くと、⚠ 片方だけ古くなる）。
const title = (name) => `${name}は昔なんだったのか？ — 今昔`;
const description = (name, answerTexts) =>
  `${name}の土地が昔なんだったかを、国土地理院の資料を読んで答えます。${answerTexts.answer}。${answerTexts.secondLine}`;

const build = ({ name, slug, lat, lon }, answerTexts, measuredOn) => `<!doctype html>
<!-- ⚠ これは生成物。手で直さない。
     ⚠ 作るのは scripts/build-place.mjs（npm run build-place）。
     ⚠ 答えの字は public/words.js / public/answer.js が持つ。ここでは作らない。
     ⚠ 測った日: ${measuredOn} -->
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- ⚠ 外へは 1 本も送らない（docs/SPEC.md 掟 5） -->
<meta name="referrer" content="same-origin">
<title>${esc(title(name))}</title>
<meta name="description" content="${esc(description(name, answerTexts))}">
<!-- ⚠ 共有されたときの見た目。⚠ 絵は既存の 1 枚を使う（⚠ 場所ごとの絵は作らない） -->
<meta property="og:type" content="website">
<meta property="og:site_name" content="今昔">
<meta property="og:title" content="${esc(title(name))}">
<meta property="og:description" content="${esc(description(name, answerTexts))}">
<meta property="og:url" content="${SITE_ORIGIN}/place/${esc(slug)}">
<meta property="og:image" content="${SITE_ORIGIN}/ogp.png">
<meta property="og:image:alt" content="この土地は、昔なんだったのか？ — 土地の成り立ちを、根拠とともに見る">
<meta property="og:locale" content="ja_JP">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title(name))}">
<meta name="twitter:description" content="${esc(description(name, answerTexts))}">
<link rel="canonical" href="${SITE_ORIGIN}/place/${esc(slug)}">
<link rel="icon" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/brand.css">
<link rel="stylesheet" href="/theme.css">
<link rel="stylesheet" href="/about.css">
<main class="about">
  <h1 class="entry__q">${esc(name)}は昔なんだったのか？</h1>
  <p class="about__p" data-ans="head"><strong>${esc(answerTexts.answer)}</strong></p>
  <p class="about__p" data-ans="sub">${esc(answerTexts.secondLine)}</p>${listSourceNames(answerTexts) ? `
  <p class="about__note">出典: 国土地理院${esc(listSourceNames(answerTexts))}（<a href="https://maps.gsi.go.jp/development/ichiran.html"
    target="_blank" rel="noopener">地理院タイル一覧</a>）</p>` : ""}${answerTexts.supplement ? `
  <p class="about__note">${esc(answerTexts.supplement)}</p>` : ""}
  <p class="about__p"><a class="entry__cta" href="/?ll=${lat},${lon}">地図で見る →</a></p>
  <p class="about__p"><a href="/deep?ll=${lat},${lon}">この場所を深掘り →</a></p>
  <p class="about__note">${esc(measuredOn)} に、国土地理院の資料を読んで出した答えです。
    資料が変われば答えも変わります。いまの答えは、地図で確かめられます。</p>
  <p class="about__note"><a href="/">ほかの場所を調べる</a> ／ <a href="/about">このサイトについて</a></p>
</main>
`;

const server = spawn(process.execPath, ["scripts/serve.mjs"],
  { cwd: ROOT, env: { ...process.env, PORT: String(PORT), SERVE_ROOT: "public" }, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 700));

const b = await chromium.launch();
const result = [];
try {
  for (const ground of site) {
    const p = await b.newPage();
    let answerTexts = null, reason = null;
    try {
      await p.goto(`http://127.0.0.1:${PORT}/?ll=${ground.lat},${ground.lon}`, { waitUntil: "domcontentloaded" });
      await waitForAnswer(p);
      answerTexts = await readAnswer(p);
    } catch (e) { reason = String(e.message).split("\n")[0].slice(0, 120); }
    await p.close();

    // ⚠ **取れなかったら作らない**（⚠ 古い答えを配らない。⚠ 「無い」とも書かない）
    if (!isAnswerComplete(answerTexts)) { result.push({ ...ground, isCreated: false, reason: reason ?? "答えが出なかった" }); continue; }
    if (!hasSourceName(answerTexts)) { result.push({ ...ground, isCreated: false, reason: `出典「${answerTexts.credit}」の資料の名が決まっていない` }); continue; }

    const outputPath = join(ROOT, "public", "place", `${ground.slug}.html`);
    const body = build(ground, answerTexts, today);
    if (CHECK) {
      const before = await readFile(outputPath, "utf8").catch(() => null);
      // ⚠ **測った日の行だけは、⚠ 毎回変わる。**⚠ **答えの字で突き合わせる。**
      const textOnly = (s) => (s ?? "").replace(/測った日: \d{4}-\d{2}-\d{2}/g, "")
        .replace(/⚠ \d{4}-\d{2}-\d{2} に、/g, "");
      result.push({ ...ground, isCreated: false, isSame: textOnly(before) === textOnly(body), answerTexts: answerTexts.answer });
    } else {
      await mkdir(join(ROOT, "public", "place"), { recursive: true });
      await writeFile(outputPath, body);
      result.push({ ...ground, isCreated: true, answerTexts: answerTexts.answer, secondLine: answerTexts.secondLine });
    }
  }
} finally { await b.close(); server.kill(); }

// ⚠ **走った群と件数を、⚠ 自分で名乗る**（`CLAUDE.md` §9。⚠ SPEC に数を書かない）
console.log(CHECK ? `突き合わせ（${site.length} 地点）` : `作った（${site.length} 地点 ／ ${today}）`);
let dropouts = 0;
for (const r of result) {
  if (r.reason) { console.log(`  ✗ ${r.name}: ${r.reason}（⚠ ページは作っていない）`); dropouts++; continue; }
  if (CHECK) {
    console.log(`  ${r.isSame ? "✓" : "✗"} ${r.name}: ${r.answerTexts}${r.isSame ? "" : "  ⚠ いまの生成物と食い違う"}`);
    if (!r.isSame) dropouts++;
  } else console.log(`  ✓ ${r.name}: ${r.answerTexts} ／ ${r.secondLine}`);
}
if (dropouts) process.exitCode = 1;
