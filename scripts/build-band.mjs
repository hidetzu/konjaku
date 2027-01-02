// <head> の共通の行、上の帯とメニュー、先読みの行を、1 か所（ここ）から全部の画面へ書き込む。
//
//   node scripts/build-band.mjs           書き込む
//   node scripts/build-band.mjs --check   書き込まずに、ずれている画面を言う（検査が使う）
//
// JS で差し込まない。差し込むと、JS が落ちたときに、規約やプライバシーポリシーへの道が消える。
// 画面の HTML は、頭から最後の CSS の行まで、<header class="brand"> から </header> まで、modulepreload の行を丸ごと置き換える。手で直さない。
// 件名の付いたメールのリンクは、本文の中（about の連絡先）のものも、ここの字にそろえる。
import { readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { SITE_ORIGIN } from "./site.mjs";

const PUBLIC = join(import.meta.dirname, "..", "public");

// 根: 404.html は、どの深さの URL でも出る。行き先と絵を / から書く（./ だと、深い URL で切れる）。
// 戻る: 狭い幅で、「今昔」の代わりに出す戻る道（行き先と字）。
// css: 色と字の共通の CSS のあとに読む順。空白のあとは、効く幅。
// canonical: 場所が無いと成り立たない画面（くわしく・保存した場所・受け取り）には置かない。素の URL を正本と名乗れないため。
// title の無い画面（404）は、<head> を書き込まない。
export const screen = [
  { file: "index.html", here: "./", canonical: true, hasEntry: true,
    title: "この土地は、昔なんだったのか？", description: "その土地が昔なんだったかを、国土地理院の資料を実際に読んで答えます。読んだ資料まで根拠として出します。保存して、あとでくわしく見られます。",
    css: ["components/button/button.css", "components/card/card.css", "components/search-box/search-box.css", "pages/brand.css", "pages/top.css", "pages/top-card.css", "map/tabs.css", "pages/top-wide.css (min-width:700px)"] },
  { file: "saved.html", here: "./saved", back: ["./", "地図"], hasEntry: true,
    title: "保存した場所", description: "気になった場所を保存して、あとでゆっくり読めます。保存した場所は、使っているスマホやパソコンに残ります。",
    css: ["components/button/button.css", "components/card/card.css", "pages/brand.css", "pages/saved.css", "pages/read-wide.css", "pages/saved-phone.css (max-width:699.98px)"] },
  { file: "deep.html", back: ["./", "地図"], hasEntry: true,
    title: "この場所をくわしく見る", description: "選んだ場所をくわしく見られます。空中写真の年代差、成り立ちと起こりうること、この一帯はどうだったか、近くに残る災害の記録。",
    css: ["components/button/button.css", "components/line-graph/line-graph.css", "components/town-view/town-view.css", "pages/brand.css", "pages/deep.css"] },
  { file: "take.html", back: ["./saved", "保存した場所"], hasEntry: true,
    title: "合言葉で受け取る", ogTitle: "保存した場所を受け取る", description: "別の端末で保存した場所を、合言葉で受け取ります。",
    css: ["components/button/button.css", "components/card/card.css", "pages/brand.css", "pages/take.css"] },
  { file: "about.html", here: "./about", canonical: true,
    title: "ここは、昔なんだった？", description: "昔の地図や空中写真から、その土地が昔なんだったかを知る道具です。読んだ資料も根拠として出します。",
    css: ["pages/brand.css", "pages/about.css"] },
  { file: "privacy.html", here: "./privacy", canonical: true,
    title: "プライバシーポリシー", description: "調べた場所と保存した場所を、どう扱っているかを書いています。ここに書いていないことは、していません。",
    css: ["pages/brand.css", "pages/about.css"] },
  { file: "terms.html", here: "./terms", canonical: true,
    title: "利用規約", description: "今昔の利用規約です。",
    css: ["pages/brand.css", "pages/about.css"] },
  { file: "404.html", root: true },
];

// 始まりのファイルが最後まで動かなかったら、そう言う。ほかのファイルが何も届かなくても出るように、HTML に直に書く。
//   CSP を足すときは、この script を許す（hash か nonce）。止めると、読み込めなかったことを誰も言わなくなる。
const loadFailedScript = `<script>
document.addEventListener("DOMContentLoaded", function () {
  if ("started" in document.documentElement.dataset) return;
  // WebKit は、先読みに失敗した部品を覚え、読み込み直しても頼み直さない。ここで 1 度頼み直すと、忘れる
  var parts = Array.from(document.querySelectorAll("link,script")).filter(function (e) { return e.rel === "modulepreload" || e.type === "module"; });
  var asked = Promise.all(parts.map(function (e) { return fetch(e.href || e.src, { cache: "reload" }).catch(function () {}); }));
  var button = document.getElementById("loadAgain"), label = button.textContent;
  button.onclick = function () {
    if (button.hasAttribute("aria-disabled")) return;   // disabled にすると、焦点が消える
    button.setAttribute("aria-disabled", "true"); button.textContent = "読み直しています";
    document.head.insertAdjacentHTML("beforeend", '<meta name="referrer" content="no-referrer">');   // 付けないと、今昔から来たことになり、戻る道を押すと今昔の外へ出る（Chromium・WebKit。history.go(0) でも同じ）
    // 頼み直しが終わる前に読み込み直すと、WebKit は忘れない。返事が来なくても、3 秒で読み込み直す
    Promise.race([asked, new Promise(function (done) { setTimeout(done, 3000); })]).then(function () {
      location.reload();   // リンクにすると、URL の # から後ろ（受け取る荷物）が消える
      setTimeout(function () { button.removeAttribute("aria-disabled"); button.textContent = label; }, 3000);   // 電波が無く、この画面が残ったとき
    });
  };
  document.getElementById("loadFailed").hidden = false;
});
</script>`;

// lang="ja" が無いと、読み上げが日本語として読まない。
// referrer: URL に地名と座標が載るので、外へ渡さない（_headers と二重）。no-referrer にすると、「← ひとつ前へ」が、同じサイトから来たことを知れない。
// canonical: 場所はクエリで変わるが、場所ごとのページは配っていないので、素の URL を正本にする。
const head = ({ file, title, ogTitle = title, description, css, canonical, hasEntry }) => {
  const url = `${SITE_ORIGIN}/${file.replace(/(index)?\.html$/, "")}`;
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="same-origin">
<title>${title} — 今昔</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="今昔">
<meta property="og:title" content="${ogTitle} — 今昔">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">${canonical ? `
<link rel="canonical" href="${url}">` : ""}
<meta property="og:image" content="${SITE_ORIGIN}/ogp.png">
<meta property="og:image:alt" content="この土地は、昔なんだったのか？ — 土地の成り立ちを、根拠とともに見る">
<meta property="og:locale" content="ja_JP">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${ogTitle} — 今昔">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${SITE_ORIGIN}/ogp.png">
<link rel="icon" href="./favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="./apple-touch-icon.png">
<script src="./pages/theme.js"></script>${hasEntry ? `\n${loadFailedScript}` : ""}
${["pages/theme.css", ...css].map((entry) => entry.split(/ (.*)/)).map(([path, media]) => `<link rel="stylesheet" href="./${path}"${media ? ` media="${media}"` : ""}>`).join("\n")}`;
};

export const recipient = "contact@konjaku.hidetzu.work";
export const mailSubject = "今昔へのご意見・不具合報告";
export const body = "見ていた場所：\r\n\r\n起きたこと：\r\n";
export const mail = `mailto:${recipient}?subject=${encodeURIComponent(mailSubject)}&amp;body=${encodeURIComponent(body)}`;

// メニューの印。飾りなので、読み上げには出さない。JS が無くても出るように、HTML に直に書く。
const drawIcon = (shapes) => `<svg class="menu__icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;

// メニューの項目。上から、この順に並ぶ。明るさだけは、行き先でなく選ぶ口なので、html に書く。
const menuItems = [
  { href: "./about", name: "このサイトについて", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>' },
  { icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>', html: (icon) => `<label class="menu__theme" id="theme" hidden>${icon}明るさ
          <select class="menu__select" id="themeSelect">
            <option value="auto">端末に合わせる</option>
            <option value="light">明るい</option>
            <option value="dark">暗い</option>
          </select>
        </label>` },
  { href: "./privacy", name: "プライバシーポリシー", icon: '<path d="M12 3l7.5 3v5.5c0 4.5-3 8-7.5 9.5-4.5-1.5-7.5-5-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.2 10"/>' },
  { href: "./terms", name: "利用規約", icon: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5M9 12.5h7M9 16.5h7"/>' },
  { href: mail, name: "ご意見・不具合報告", icon: '<path d="M3.5 5.5h17v13h-17z"/><path d="M4 6.5l8 6.5 8-6.5"/>' },
];

export const band = ({ here, back, root: isRoot }) => {
  const current = (href) => (href === here ? ' aria-current="page"' : "");
  const rowOf = ({ href, name, icon, html }) => html?.(drawIcon(icon)) ?? `<a class="menu__item" href="${href}"${current(href)}>${drawIcon(icon)}${name}</a>`;
  const text = `<header class="brand">
  <konjaku-header class="brand__inner page">${back ? `
    <a class="phoneBack" id="phoneBack" href="${back[0]}">← ${back[1]}</a>` : ""}
    <a class="brand__name" href="./">
      <img class="brand__mark" src="./favicon.svg" alt="" width="20" height="20">
      <span class="brand__words"><span class="brand__title">今昔</span><span class="brand__tag">この土地は、昔なんだったのか？</span></span>
    </a>
    <a class="brand__map" href="./"${current("./")}>地図</a>
    <a class="star" id="star" href="./saved" aria-label="保存した場所"${current("./saved")}>
      <span id="starMark" aria-hidden="true">☆</span><span id="starCount" aria-hidden="true"></span><span class="star__word" aria-hidden="true">保存した場所</span>
    </a>
    <details class="menu">
      <summary class="menu__btn" aria-label="メニュー">
        <span class="menu__bars" aria-hidden="true"></span>
      </summary>
      <nav class="menu__panel" aria-label="サイトの案内">
        ${menuItems.map(rowOf).join("\n        ")}
      </nav>
    </details>
  </konjaku-header>
</header>`;
  return isRoot ? text.replaceAll('="./', '="/') : text;
};

// 先読み: HTML に書いた script から、import でたどる物の全部。script や import を替えたら、この道具を流す。
//   合っているかは、検査が別にたどって見る。
const preloads = (html, { root: isRoot }, dir) => {
  const written = [...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="\.?\/([^"]+)"/g)].map((m) => m[1]);
  const files = new Set(written);
  for (const from of files)   // たどりながら足す
    for (const [, path] of readFileSync(join(dir, from), "utf8").matchAll(/^(?:import|export)\b[^;"']*["'](\.[^"']+)["']/gm)) files.add(posix.join(posix.dirname(from), path));
  return [...files].filter((file) => !written.includes(file)).sort().map((file) => `<link rel="modulepreload" fetchpriority="low" href="${isRoot ? "/" : "./"}${file}">\n`).join("");
};

const currentPreloads = /(?:<link rel="modulepreload"[^>]*>\n)+/g;
const currentHead = /^<!doctype html>[\s\S]*?<link rel="stylesheet"[^>]*>(?:\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)?<link rel="stylesheet"[^>]*>)*/;
const currentBar = /<header class="brand">[\s\S]*?<\/header>/g;
const withSubject = /href="mailto:[^"?]*\?[^"]*"/g;

// ずれている画面の名前を返す。書く なら、そろえてから返す。
export function align({ write: shouldWrite = false, dir = PUBLIC } = {}) {
  const mismatches = [];
  for (const p of screen) {
    const path = join(dir, p.file), originalHtml = readFileSync(path, "utf8");
    const count = (originalHtml.match(currentBar) ?? []).length;
    if (count !== 1) throw new Error(`${p.file} の帯が ${count} 個ある（1 個のはず）`);
    if (p.title && !currentHead.test(originalHtml)) throw new Error(`${p.file} の <head> が、<!doctype html> で始まり CSS の行で終わる形でない`);
    if (originalHtml.match(currentPreloads)?.length !== 1) throw new Error(`${p.file} の先読みの行が、1 つのまとまりでない`);
    const after = originalHtml.replace(currentHead, (current) => (p.title ? head(p) : current)).replace(currentBar, () => band(p)).replace(currentPreloads, () => preloads(originalHtml, p, dir)).replace(withSubject, () => `href="${mail}"`);
    if (after === originalHtml) continue;
    mismatches.push(p.file);
    if (shouldWrite) writeFileSync(path, after);
  }
  return mismatches;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const shouldWrite = !process.argv.includes("--check");
  const offset = align({ write: shouldWrite });
  console.log(offset.length ? `${shouldWrite ? "書き直した" : "共通の行がずれている"}: ${offset.join(" ")}` : "共通の行は全部そろっている");
  if (!shouldWrite && offset.length) process.exit(1);
}
