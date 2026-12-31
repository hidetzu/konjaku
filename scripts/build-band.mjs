// 上の帯とメニューを、1 か所（ここ）から全部の画面へ書き込む。
//
//   node scripts/build-band.mjs           書き込む
//   node scripts/build-band.mjs --check   書き込まずに、ずれている画面を言う（検査が使う）
//
// JS で差し込まない。差し込むと、JS が落ちたときに、規約やプライバシーポリシーへの道が消える。
// 画面の HTML は、<header class="brand"> から </header> までを丸ごと置き換える。手で直さない。
// 件名の付いたメールのリンクは、本文の中（about の連絡先）のものも、ここの字にそろえる。
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PUBLIC = join(import.meta.dirname, "..", "public");

// 根: 404.html は、どの深さの URL でも出る。行き先と絵を / から書く（./ だと、深い URL で切れる）。
// 戻る: 狭い幅で、「今昔」の代わりに出す戻る道（行き先と字）。
export const screen = [
  { file: "index.html", here: "./" },
  { file: "saved.html", here: "./saved", 戻る: ["./", "地図"] },
  { file: "deep.html", 戻る: ["./", "地図"] },
  { file: "take.html", 戻る: ["./saved", "保存した場所"] },
  { file: "about.html", here: "./about" },
  { file: "privacy.html", here: "./privacy" },
  { file: "terms.html", here: "./terms" },
  { file: "404.html", 根: true },
];

export const 宛先 = "contact@konjaku.hidetzu.work";
export const 件名 = "今昔へのご意見・不具合報告";
export const body = "見ていた場所：\r\n\r\n起きたこと：\r\n";
export const メール = `mailto:${宛先}?subject=${encodeURIComponent(件名)}&amp;body=${encodeURIComponent(body)}`;

export const band = ({ here, 戻る, 根 }) => {
  const rowOf = (href, name) =>
    `<a class="menu__item" href="${href}"${href === here ? ' aria-current="page"' : ""}>${name}</a>`;
  const current = (href) => (href === here ? ' aria-current="page"' : "");
  const text = `<header class="brand">
  <div class="brand__inner page">${戻る ? `
    <a class="phoneBack" id="phoneBack" href="${戻る[0]}">← ${戻る[1]}</a>` : ""}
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
        ${rowOf("./about", "このサイトについて")}
        <label class="menu__theme" id="theme" hidden>明るさ
          <select class="menu__select" id="themeSelect">
            <option value="auto">端末に合わせる</option>
            <option value="light">明るい</option>
            <option value="dark">暗い</option>
          </select>
        </label>
        ${rowOf("./privacy", "プライバシーポリシー")}
        ${rowOf("./terms", "利用規約")}
        ${rowOf(メール, "ご意見・不具合報告")}
      </nav>
    </details>
  </div>
</header>`;
  return 根 ? text.replaceAll('="./', '="/') : text;
};

const いまの帯 = /<header class="brand">[\s\S]*?<\/header>/g;
const 件名つき = /href="mailto:[^"?]*\?[^"]*"/g;

// ずれている画面の名前を返す。書く なら、そろえてから返す。
export function align({ 書く = false, dir = PUBLIC } = {}) {
  const mismatches = [];
  for (const p of screen) {
    const path = join(dir, p.file), originalHtml = readFileSync(path, "utf8");
    const count = (originalHtml.match(いまの帯) ?? []).length;
    if (count !== 1) throw new Error(`${p.file} の帯が ${count} 個ある（1 個のはず）`);
    const after = originalHtml.replace(いまの帯, () => band(p)).replace(件名つき, () => `href="${メール}"`);
    if (after === originalHtml) continue;
    mismatches.push(p.file);
    if (書く) writeFileSync(path, after);
  }
  return mismatches;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const 書く = !process.argv.includes("--check");
  const offset = align({ 書く });
  console.log(offset.length ? `${書く ? "書き直した" : "帯がずれている"}: ${offset.join(" ")}` : "帯は全部そろっている");
  if (!書く && offset.length) process.exit(1);
}
