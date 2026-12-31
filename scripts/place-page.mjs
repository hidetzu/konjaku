// 場所のページの HTML を組む。計算だけ。画面、通信、ファイルには触らない（答えを読むのと、書くのは build-place.mjs）。
import { SITE_ORIGIN } from "./site.mjs";
import "../public/text/escape-html.js";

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

const buildPage = ({ name, slug, lat, lon }, answerTexts, measuredOn) => `<!doctype html>
<!-- ⚠ これは生成物。手で直さない。
     ⚠ 作るのは scripts/build-place.mjs（npm run build-place）。
     ⚠ 答えの字は public/text/words.js / public/text/answer.js が持つ。ここでは作らない。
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
<link rel="stylesheet" href="/pages/brand.css">
<link rel="stylesheet" href="/pages/theme.css">
<link rel="stylesheet" href="/pages/about.css">
<main class="about page">
  <h1 class="entry__q">${esc(name)}は昔なんだったのか？</h1>
  <p class="about__p" data-ans="head"><strong>${esc(answerTexts.answer)}</strong></p>
  <p class="about__p" data-ans="sub">${esc(answerTexts.secondLine)}</p>${listSourceNames(answerTexts) ? `
  <p class="about__note">出典: 国土地理院${esc(listSourceNames(answerTexts))}（<a href="https://maps.gsi.go.jp/development/ichiran.html"
    target="_blank" rel="noopener">地理院タイル一覧</a>）</p>` : ""}${answerTexts.supplement ? `
  <p class="about__note">${esc(answerTexts.supplement)}</p>` : ""}
  <p class="about__p"><a class="entry__cta" href="/?ll=${lat},${lon}">地図で見る →</a></p>
  <p class="about__p"><a href="/deep?ll=${lat},${lon}">この場所をくわしく見る →</a></p>
  <p class="about__note">${esc(measuredOn)} に、国土地理院の資料を読んで出した答えです。
    資料が変われば答えも変わります。いまの答えは、地図で確かめられます。</p>
  <p class="about__note"><a href="/">ほかの場所を調べる</a> ／ <a href="/about">このサイトについて</a></p>
</main>
`;

// 前に作った 1 枚が、いまの答えと合うか。前の 1 枚の日付で組み直して、全部の字をくらべる。
//   日付の字を探して外すと、ページの言い方を替えたときに外れなくなる（実際に、別の日には必ず「食い違う」になっていた）。
const isSamePage = (place, answer, oldPage) => {
  const oldDate = oldPage?.match(/測った日: (\d{4}-\d{2}-\d{2})/)?.[1];
  return !!oldDate && buildPage(place, answer, oldDate) === oldPage;
};

export { buildPage, hasSourceName, isSamePage };
