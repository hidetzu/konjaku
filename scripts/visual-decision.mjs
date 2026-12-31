// 見て決めるための材料を作る。検査ではないので、見た目の良し悪しでは落ちない。1 枚も撮れなければ落ちる。
//   画面の検査は「主張が守られているか」を見る。こちらは「どう見えるか」を見せる。
//
// ## 使い方
//
//   # いまの main と、手元の変更を、同じ切り取りで並べる
//   node scripts/visual-decision.mjs --url="/?ll=…" --sel="#gloss" --wait="#gloss" --label=before --out=tmp/vd
//   node scripts/visual-decision.mjs --url="/?ll=…" --sel="#gloss" --wait="#gloss" --label=after  --out=tmp/vd
//   node scripts/visual-decision.mjs --compose --out=tmp/vd --title="…" --note="…"
//
//   # 4 幅で撮る（`.claude/skills/ui-ux-review` §0 の 4 つ）
//   node scripts/visual-decision.mjs --url=/ --sel=footer --label=after --widths=all
//
//   # 一覧に無い幅（横向きなど）
//   node scripts/visual-decision.mjs --url=/ --sel="#modes" --label=横 --size=667x375
//
//   # 案を見せる（製品は書き換えない。撮るときだけ効く）
//   node scripts/visual-decision.mjs --url=/ --sel="#modes" --label=案A --css="#modes{opacity:.8}"
//
// ## 決めていること
//
//   撮るのは要素（`--sel`）。`fullPage` で撮ると版面が組み直され、座標がずれる。全画面が要るときは `--sel=body`。
//   配るのは、いま居る作業場所の画面。空いている口を使い、配れなければ撮らずに止まる。
//   出力先は追跡しない（`tmp/` は `.gitignore` に入っている）。
//   色みは両方撮る（片方だけ見て決めると、もう片方で割れる）。

// `playwright` は、撮るときにだけ読み込む。静的検査のジョブには入っていないので、
//   上に `import` を書くと、`--selftest` へ届く前に読み込みで落ちる。
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { serveSite } from "./local-site.mjs";
import "../public/text/escape-html.js";

// 4 幅は `.claude/skills/ui-ux-review` §0 が決めたもの（ここで増やさない）
const WIDTHS = [
  { w: 375, h: 667, name: "375×667", why: "ふつうのスマホ（基準）" },
  { w: 344, h: 882, name: "344×882", why: "ZFold5 のカバー（窮屈が最初に出る）" },
  { w: 320, h: 640, name: "320×640", why: "いちばん狭い" },
  { w: 1280, h: 800, name: "1280×800", why: "PC" },
];

/** 引数を読む。自己検査も、撮る所も、ここだけを通る。 */
const readOptions = (argv) => {
  const arg = (k, d = null) => {
    const a = argv.find((x) => x.startsWith(`--${k}=`));
    return a ? a.slice(k.length + 3) : (argv.includes(`--${k}`) ? true : d);
  };
  const size = arg("size");
  return {
    isSelftest: !!arg("selftest"), isCompose: !!arg("compose"), out: arg("out", "tmp/visual-decision"),
    title: arg("title", "見て決める"), cond: arg("cond", ""), note: arg("note", ""),
    url: arg("url"), sel: arg("sel", "body"), css: arg("css"), waitSel: arg("wait"), fold: !!arg("fold"),
    // ラベルはファイル名になる。`/` を入れると階層と読まれ、別の名前で保存される
    label: String(arg("label", "shot")).replace(/[\/\\:*?"<>|]/g, "_"),
    // `--size=667x375` で、一覧に無い幅も撮れる（横向きなど。一覧は増やさない）
    sizes: size
      ? [{ w: Number(size.split("x")[0]), h: Number(size.split("x")[1]), name: size.replace("x", "×"), why: "指定" }]
      : (arg("widths") === "all" ? WIDTHS : WIDTHS.slice(0, 1)),
    themes: arg("theme") ? [arg("theme")] : ["light", "dark"],
    pad: Number(arg("pad", 12)), settle: Number(arg("settle", 4000)),
  };
};
const options = readOptions(process.argv.slice(2));
const OUT = options.out;

// ---------- 自己検査（ブラウザを立てない）----------
// 引数の読み方を見る。静的検査から呼ばれる。落ちたら赤くする。
if (options.isSelftest) {
  const bad = [];
  let count = 0;
  const eq = (got, want, what) => { count++; if (JSON.stringify(got) !== JSON.stringify(want))
    bad.push(`${what}: ${JSON.stringify(got)} ／ 期待 ${JSON.stringify(want)}`); };
  const sizesOf = (...argv) => readOptions(argv).sizes.map(({ w, h }) => [w, h]);
  const usual = readOptions(["--url=/"]);
  eq(sizesOf("--url=/"), [[375, 667]], "既定は 375×667 の 1 つ");
  eq([usual.url, usual.sel, usual.label, usual.fold, usual.css, usual.waitSel], ["/", "body", "shot", false, null, null], "書かなかったときの値");
  eq([usual.themes, usual.pad, usual.settle, usual.out, usual.isCompose], [["light", "dark"], 12, 4000, "tmp/visual-decision", false], "書かなかったときの値（続き）");
  eq(sizesOf("--size=667x375"), [[667, 375]], "--size で一覧に無い幅を撮れる");
  eq(readOptions(["--fold"]).fold, true, "--fold が立つ");
  eq(readOptions(["--widths=all"]).sizes.map((v) => v.name), ["375×667", "344×882", "320×640", "1280×800"], "--widths=all は、ui-ux-review の 4 幅。増やしていない");
  eq(readOptions(["--css=#a[b=c]{display:none}"]).css, "#a[b=c]{display:none}", "--css は = を含む値も取れる");
  eq(readOptions(["--label=案/A"]).label, "案_A", "ラベルの / は、階層にしない");
  eq(readOptions(["--theme=dark"]).themes, ["dark"], "--theme で片方だけ撮れる");
  if (bad.length) { console.log("✗ " + bad.join(" ／ ")); process.exit(1); }
  console.log(`✓ 引数の読み方 ${count} 件`);
  process.exit(0);
}

// ---------- 並べる ----------
if (options.isCompose) {
  const files = (await readdir(OUT)).filter((f) => f.endsWith(".png")).sort();
  const shots = new Map();          // ラベル → [{名, data}]
  for (const f of files) {
    const [label, ...rest] = f.replace(/\.png$/, "").split("__");
    const data = "data:image/png;base64," + (await readFile(`${OUT}/${f}`)).toString("base64");
    if (!shots.has(label)) shots.set(label, []);
    shots.get(label).push({ name: rest.join(" ／ ").replace(/_/g, " "), data });
  }
  if (!shots.size) { console.log(`⚠ ${OUT} に png が無い。⚠ 先に撮ること`); process.exit(1); }
  const cols = [...shots.keys()];
  const rows = [...new Set([...shots.values()].flat().map((s) => s.name))];
  const { esc } = globalThis.KonjakuEsc;
  // Artifact に載せられる形で出す（`<title>` を持ち、`<!doctype>` `<html>` を書かない）。
  //   手元でそのまま開いても読める（ブラウザは断片を受け取る）。
  //   色みは 1 つに決めている（見せたい色みは画像の側が持つ。台紙まで反転すると比べにくい）。
  const html = `<title>${esc(options.title)}</title><style>
    body{margin:0;background:#eceff3;color:#1b2028;padding:22px;
      font:14px/1.75 system-ui,-apple-system,sans-serif}
    h1{font-size:17px;margin:0 0 4px} .sub{font-size:13px;color:#525c6b;margin:0 0 18px}
    table{border-collapse:collapse;width:100%} th,td{padding:8px;vertical-align:top}
    th.lab{text-align:left;font-size:13px;color:#525c6b;white-space:nowrap;width:1%}
    th.col{font-size:13px;text-align:left}
    th.col.a{color:#0b62ab} th.col.b{color:#525c6b}
    img{max-width:100%;display:block;border-radius:8px;box-shadow:0 1px 6px rgba(0,0,0,.18)}
    .note{margin:18px 0 0;font-size:13px;color:#525c6b} b{color:#1b2028}
  </style>
  <h1>${esc(options.title)}</h1>
  <p class="sub">${esc(options.cond)}</p>
  <table><tr><th class="lab"></th>${cols.map((c, i) =>
    `<th class="col ${i === 0 ? "b" : "a"}">${esc(c)}</th>`).join("")}</tr>
  ${rows.map((r) => `<tr><th class="lab">${esc(r)}</th>${cols.map((c) => {
    const s = shots.get(c).find((x) => x.name === r);
    return `<td>${s ? `<img src="${s.data}" alt="${esc(c)} ${esc(r)}">` : "—"}</td>`;
  }).join("")}</tr>`).join("")}
  </table>
  <p class="note">${esc(options.note)}</p>`;
  await writeFile(`${OUT}/compare.html`, html);
  const kb = Math.round(html.length / 1024);
  console.log(`⚠ 並べた: ${OUT}/compare.html（⚠ 列 ${cols.join(" / ")} ／ 行 ${rows.length} ／ ${kb}KB）`);
  // Artifact は 16MB まで（data URI もその数に入る）
  if (kb > 12000) console.log(`  ⚠ 大きい。⚠ 撮る条件を減らすか、⚠ --fold で 1 倍にする`);
  process.exit(0);
}

// ---------- 撮る ----------
const { url, sel, label, css, waitSel, pad } = options;
if (!url) { console.log("⚠ --url が要る（例 --url=/ ／ --url=/?ll=…）"); process.exit(1); }
if (!existsSync("scripts/serve.mjs")) { console.log("⚠ repo の根で回すこと"); process.exit(1); }

await mkdir(OUT, { recursive: true });
const { chromium } = await import("playwright");
const site = await serveSite(process.cwd());
let br = null;
const done = [];
try {
  br = await chromium.launch();
  for (const v of options.sizes) for (const theme of options.themes) {
    const ctx = await br.newContext({ viewport: { width: v.w, height: v.h }, hasTouch: v.w < 1000,
      // 折り返し全体は 1 倍で撮る（2 倍だと 1 枚 400KB を超え、並べると Artifact の上限に当たる）。
      //   一部を切り取るときは 2 倍（字の細部を見て決めることがある）。
      colorScheme: theme, serviceWorkers: "block", deviceScaleFactor: options.fold ? 1 : 2 });
    const p = await ctx.newPage();
    await p.goto(site.origin + url, { waitUntil: "domcontentloaded", timeout: 45000 });
    // 器ではなく、落ち着いたこと（結果の字）を待つ
    // 案を見せるのに、製品を書き換えない（`--css` は撮るときだけ効く）。
    //   これで撮った絵は「案」であって、実装ではない。そう明記して渡すこと。
    if (waitSel) await p.waitForFunction((s) =>
      (document.querySelector(s)?.textContent ?? "").trim().length > 0, waitSel, { timeout: 60000 }).catch(() => console.log(`  ⚠ ${v.name}/${theme}: 「${waitSel}」の字が、待っても出ない。そのまま撮る`));
    await p.waitForTimeout(options.settle);
    // 案は撮るときだけ当てる。効いたかは、自動で判定しない。
    //   当てる前後で画面自体が動き続ける（地図・写真が遅れて入る）ので、色が変わった要素を数えても分からない。
    //   効いたかは人が数字で確かめる（`.claude/skills/ui-ux-review` §7）。`--fold` の「N px 出ている」や、`getComputedStyle` で読む。
    if (css) { await p.addStyleTag({ content: css }); await p.waitForTimeout(200); }
    // `--fold` を付けると、初期画面（折り返しまで）を撮り、相手がその中に在るかを言う。
    //   「画面外へ出た」は、相手だけ切り取ると見えない。
    const box = await p.evaluate(({ s, pad, fold }) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const inFold = r.top >= 0 && r.bottom <= innerHeight;
      const t = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
      if (fold) return { x: 0, y: 0, w: innerWidth, h: innerHeight, t, inFold,
                         over: Math.round(r.bottom - innerHeight) };
      return { x: Math.max(0, r.left - pad), y: Math.max(0, r.top + scrollY - pad),
               w: Math.min(innerWidth, r.width + pad * 2), h: r.height + pad * 2,
               t, inFold, over: Math.round(r.bottom - innerHeight) };
    }, { s: sel, pad, fold: options.fold });
    if (!box || box.w < 2 || box.h < 2) { console.log(`  ⚠ ${v.name}/${theme}: 「${sel}」が見つからない`); await ctx.close(); continue; }
    const file = `${OUT}/${label}__${v.name}__${theme}.png`;
    await p.screenshot({ path: file, fullPage: true, clip: { x: box.x, y: box.y, width: box.w, height: box.h } });
    done.push(`${v.name}/${theme}`);
    console.log(`  ${v.name} ／ ${theme}  ${Math.round(box.w)}×${Math.round(box.h)}px`
      + `  ${box.inFold ? "初期画面に入る" : `⚠ 初期画面から ${box.over}px 出ている`}`
      + `  「${box.t}」`);
    await ctx.close();
  }
} finally { await br?.close(); site.stop(); }
console.log(`⚠ ${label} を ${done.length} 枚撮った → ${OUT}/`);
if (!done.length) process.exitCode = 1;
