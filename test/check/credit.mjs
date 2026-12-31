// 静的検査 — 出典（⚠ **借りたものを、⚠ 借りたと書いているか**）
//
// ⚠ **`test/check.mjs` の「4. 出典表記」と「9. 画面の言葉」から逐語で移しただけ**
//   （2026-08-25。hidetzu/konjaku#232 の 27 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//
// ⚠ **ここが守っているもの**:
//     出典表記        ⚠ **地理院・OSM は、⚠ 表示が利用の条件**（⚠ 出さないと使えない）
//     `/peel` の出典  ⚠ **2 か所にある**（⚠ 地図の帰属表示と、⚠ 左パネル）。⚠ 機械で突き合わせる
//     LICENSES.md    ⚠ **配っているデータが、⚠ 全部 条件つきで載っているか**
//                     ⚠ **商用利用できないものは配らない**（ADR 0032）
//
// ⚠ **`links.mjs`（リンク）とは別。**⚠ あちらは ⚠ **行き先が生きているか。**
//   ⚠ こちらは ⚠ **相手の名前を出しているか。**
//
// ⚠ **`data.mjs`（配っている現物）とも別。**⚠ あちらは ⚠ **中身が食い違っていないか。**
//   ⚠ こちらは ⚠ **配ってよいものか。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { ROOT, PUB, ok, bad, head, src, htmlFiles, stripJs, scriptsOf } from "./lib.mjs";

head("出典");

// ⚠ **求めるのは、⚠ 地理院タイルを読む画面だけ**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **前は「全部の HTML が名乗ること」だった。**⚠ **β 版は 2 枚とも地図を出していた。**
//   ⚠ **v0.1.0 は 7 枚あり、⚠ 規約・保存一覧・受け取り口は地図を出さない。**
//   ⚠ **出典明示は「使ったから要る」ので、⚠ 使っていない画面にまで求めない。**
//
// ⚠ **読み込んでいる JavaScript まで辿る。**⚠ **タイルを引くのは `land.js` / `verify.js`**
//   （⚠ HTML 自身には URL が無い）。⚠ **辿らないと、⚠ 地図の画面まで「使っていない」に見える。**
{
  const lookUp = new Set();
  for (const f of htmlFiles) {
    const s = src[f];
    const js = scriptsOf(s);
    const content = js.map((n) => src[n] ?? "").join("\n");
    if (/cyberjapandata\.gsi\.go\.jp|maps\.gsi\.go\.jp/.test(s + content)) lookUp.add(f);
  }
  lookUp.size === 0 && bad("地理院タイルを読む画面が 1 枚も見つからない（⚠ この検査が何も見ていない）");
  for (const f of htmlFiles) {
    const s = src[f];
    // ⚠ **実行時に差し込む画面もある**（⚠ `/deep` は読んだ資料を JS で並べる）。
    //   ⚠ **だから読み込んでいる JavaScript の中も見る。**
    const js = scriptsOf(s);
    const sourceLabel = (s + js.map((n) => src[n] ?? "").join("\n")).includes("国土地理院");
    if (!lookUp.has(f)) { ok(`${f}（⚠ 地理院タイルを読まない画面）`); continue; }
    sourceLabel
      ? ok(`${f}（地理院）`)
      : bad(`${f}: 地理院タイルを読んでいるのに、⚠ 出典表記が無い（⚠ 出典明示は利用の条件）`);
    // その場で読み込んで使うときは、字に加えて、地理院タイル一覧へのリンクも条件。
    //   見えていることと押せることは、実描画（deep-shape.mjs、read-wide.mjs、next.mjs）が見る。
    /<a\b[^>]*href="https:\/\/maps\.gsi\.go\.jp\/development\/ichiran\.html"/.test(s + js.map((n) => stripJs(src[n] ?? "", n)).join("\n"))
      ? ok(`${f} は、地理院タイル一覧へ行ける`)
      : bad(`${f}: 地理院タイルを読んでいるのに、地理院タイル一覧へのリンクが無い（利用の条件）`);
  }
}

// ⚠ **配るデータは、商用利用できるものだけ**（2026-08-22 の Owner 判断。ADR 0032）。
//
// ⚠ **理由は「いつか稼ぐかもしれないから」ではない。**⚠ **いまの形と噛み合わないから。**
//   ⚠ 非商用のデータは「**複製物の再配布を除く**」と書かれていることがある
//     （国土数値情報の旧約款 第1条(b)）。⚠ **konjaku は public/data/ から配っている。**
//     ⚠ **無料で運営していても引っかかる。**
//   ⚠ しかも、あとから外すのが高い（共有カード・OGP・README まで届く。CLAUDE.md §6）。
//
// ⚠ **人の記憶では保たない。**⚠ 実際に LICENSES.md の表は両方向にずれていた
//   （2026-08-22 実測: 載せ忘れ 3 件／実体の無い行 2 件）。
//
// ⚠ **見張るのは 3 つ。**
//   a public/data/ の中身が、全部 LICENSES.md の表に載っている
//   b 表に載っていて、実体が無い行が無い（消したデータの行が残らない）
//   c 条件の欄に、禁じる語が入っていない
{
  const lic = await readFile(join(ROOT, "LICENSES.md"), "utf8");
  // ⚠ **表の行だけを読む。**⚠ 本文に出てくる `data/…` を拾わない
  const rows = [...lic.matchAll(/^\|\s*`data\/([^`]+)`\s*\|([^|]*)\|([^|]*)\|([^|]*)\|/gm)]
    .map((m) => ({ path: m[1], what: m[2].trim(),
                   from: m[3].trim(), terms: m[4].trim() }));
  // 実体は、下の階のファイルまで 1 つずつ見る。フォルダの行（`data/monument/`）は、その中の全部を受け持つ
  const real = (await readdir(join(PUB, "data"), { recursive: true, withFileTypes: true })).filter((e) => !e.isDirectory())
    .map((e) => relative(join(PUB, "data"), join(e.parentPath, e.name))).sort();
  const covers = (r, f) => (r.path.endsWith("/") ? f.startsWith(r.path) : f === r.path);
  const fails = [];

  if (!rows.length) fails.push("LICENSES.md の配布データの表を読めない（この検査が何も見ていない）");
  // a 載せ忘れ
  for (const e of real) if (!rows.some((r) => covers(r, e))) fails.push(`${e} が LICENSES.md の表に無い`);
  // b 実体の無い行
  for (const r of rows) if (!real.some((e) => covers(r, e))) fails.push(`LICENSES.md に ${r.path} の行があるが、実体が無い`);
  // c ⚠ **禁じる語。**⚠ 商用利用できないものを配らない
  //   ⚠ 「非商用」は konjaku では「配れない」と同義（再配布が除かれているため）
  const FORBIDDEN = ["非商用", "商用不可", "商用利用不可", "NonCommercial", "non-commercial"];
  for (const r of rows) {
    const hit = FORBIDDEN.find((w) => r.terms.includes(w) || r.from.includes(w));
    if (hit) fails.push(`${r.path} の条件に「${hit}」がある（配っているものは商用利用できるものだけ。LICENSES.md 5 節）`);
    if (!r.terms) fails.push(`${r.path} の条件の欄が空（何に従って配っているか分からない）`);
    if (!r.from) fails.push(`${r.path} の出どころの欄が空（出典を書けない）`);
  }
  fails.length
    ? bad(`配っているデータの条件が掟どおりでない（${fails.length} 件）: ${fails.slice(0, 5).join(" / ")}`)
    : ok(`配っているデータ ${real.length} 件は、全部 LICENSES.md に条件つきで載っている`
       + `（商用利用できないものは 0 件）`);
}

{
  // ⚠ **画面のコードが問い合わせる J-SHIS が、⚠ SPEC の依存の表と LICENSES.md に載っているか**
  //   （2026-12-19）。⚠ **SPEC は「実行時の相手は国土地理院だけ」と書いたままだった。**
  //   ⚠ **相手の名は `ground.js` から取る**（⚠ ここに写さない）。
  const host = /const BASE = "https:\/\/([^/"]+)/.exec(await readFile(join(PUB, "source/land/ground.js"), "utf8"))?.[1];
  const spec = await readFile(join(ROOT, "docs", "SPEC.md"), "utf8");
  const lic = await readFile(join(ROOT, "LICENSES.md"), "utf8");
  const failures = [];
  if (!host) failures.push("ground.js から相手の名を読めない（⚠ この検査が何も見ていない）");
  else {
    if (!spec.split("\n").some((l) => l.startsWith("|") && l.includes(host)))
      failures.push(`docs/SPEC.md の依存の表に ${host} の行が無い`);
    if (!lic.includes(host)) failures.push(`LICENSES.md に ${host} が無い`);
  }
  if (/実行時に[^。\n]*国土地理院だけ/.test(spec)) failures.push("docs/SPEC.md が「国土地理院だけ」と言っている");
  failures.length
    ? bad(`地盤と揺れの出どころの記載が、動きと合っていない: ${failures.join(" ／ ")}`)
    : ok(`地盤と揺れの出どころ（${host}）は、SPEC の依存の表と LICENSES.md に載っている`);
}

{
  // ⚠ **地図の上の帰属表示**（2026-09-01 に書き直した。`docs/adr/0080`）。
  //   ⚠ **前は β 版の MapLibre が組む `ATTR_*` を見ていた。**
  //   ⚠ **v0.1.0 は地図を手で組んでおり、⚠ MapLibre の帰属表示が付いてこない。**
  //   ⚠ **だから HTML に手で置いてある。**⚠ **置き忘れると、⚠ 何も出ない。**
  //
  // ⚠ **見るのは 3 つ**: ⚠ 字があること ／ ⚠ 一覧へ行けること ／ ⚠ 覆われていないこと。
  //   ⚠ **覆われていないことは実描画が見る**（`test/render/next.mjs`）。⚠ ここは配信物だけ。
  // ⚠ **OSM は見ない。**⚠ **v0.1.0 は建物を使わない**（⚠ 使い始めたら、⚠ ここに足す）。
  const ix = src["index.html"] ?? "";
  const listView = "maps.gsi.go.jp/development/ichiran.html";
  const band = /<details class="attrib"[\s\S]{0,700}?<\/details>/.exec(ix)?.[0] ?? "";
  !ix
    ? bad("index.html が読めない（⚠ この検査が何も見ていない）")
    : !band
      ? bad("地図の上に帰属表示（.attrib）が無い（⚠ 出典明示は地理院タイル利用の条件）")
      : !band.includes("国土地理院")
        ? bad(`帰属表示に「国土地理院」の字が無い: ${band.slice(0, 60)}`)
        : !band.includes(listView)
          ? bad(`帰属表示から出典の一覧へ行けない（${listView} が無い）`)
          // 下地を加工して描いているので、データの名前と、加工したことを出すのが利用の条件。
          //   いま見えている物に合わせて替わることは、実描画（basemap.mjs）が見る。
          : !src["text/words.js"]?.includes(`vector: "国土地理院最適化ベクトルタイルを加工して作成"`) || !src["map/basemap-vector.js"]?.includes("basemapCredits.vector")
            || !/出典[\s\S]{0,400}国土地理院最適化ベクトルタイルを加工して/.test(src["about.html"] ?? "")
            ? bad("地図か /about の出典に、下地の「国土地理院最適化ベクトルタイル」と加工したことが無い")
          // 色分けは加工なので、そう言うのが利用の条件。出し入れは実描画（near-mode.mjs）が見る。
          : !band.includes("国土地理院の標高タイルを加工して作成") || !src["pages/top.js"]?.includes("（加工）")
            ? bad("土地の高さの色について、国土地理院の標高タイルを加工したことを言っていない")
          : !/出典[\s\S]{0,200}金沢の土地の高さの色は、国土地理院の標高タイルを加工して作成しています。/.test((src["about.html"] ?? "").replace(/<[^>]*>/g, ""))
            ? bad("/about の出典が、土地の高さの色は標高タイルを加工したものだと言っていない")
          : ok("地図の上の帰属表示は、⚠ 国土地理院を名乗り、⚠ 出典の一覧へ行ける"
             + "（⚠ 覆われていないことは実描画が見る）");
}

{
  // 束ねた部品は、中身を読んでも何が入っているか分からない。名乗っている版と条文が、置いてある物のものかを指紋で見る
  const { createHash } = await import("node:crypto");
  const fingerprint = createHash("sha256").update(await readFile(join(PUB, "vendor", "vector-tile-reader.js"))).digest("hex");
  const articles = await readFile(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8"), table = await readFile(join(ROOT, "LICENSES.md"), "utf8");
  articles.includes(fingerprint) && table.includes("public/vendor/vector-tile-reader.js")
    ? ok("下地を読む部品（vector-tile-reader.js）は、条文に書いた中身と同じで、LICENSES.md に載っている")
    : bad("public/vendor/vector-tile-reader.js の中身が、THIRD_PARTY_NOTICES.md に書いた指紋と違うか、LICENSES.md に載っていない");
}
