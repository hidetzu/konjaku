// 静的検査 — 名乗り（⚠ **この道具が「何をするもの」と言っているか。⚠ 実装と合っているか**）
//
// ⚠ **`test/check.mjs` の「5. OGP」「6」「9. 画面の言葉」から逐語で移しただけ**
//   （2026-08-25。hidetzu/konjaku#232 の 28 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//
// ⚠ **3 つの節にまたがっていた**（⚠ 実測 2026-08-25）。⚠ **同じ問いなのに、⚠ 離れていた。**
//
// ⚠ **ここが守っているもの**:
//     看板と共有カード  ⚠ **外へ出る面のあいだで割れないこと**（⚠ `h1` ／ `og:title` ／ 共有カード）
//     実装との一致      ⚠ **やめると決めた演出を、⚠ 名乗りが約束していないか**
//                       ⚠ 実際にずれていた（⚠ `og:description`「建物が消え…」）
//     段の名乗り        ⚠ **画面 / README / SPEC で、⚠ 同じ段を名乗っているか**
//     README の限界     ⚠ **画面と同じ限界を書いているか**（⚠ 載る → 届く → 残らない）
//
// ⚠ **名乗りは共有先まで届く**（`CLAUDE.md` §6）。⚠ **ここがずれると、⚠ 共有先で嘘をつく。**
//
// ⚠ **`credit.mjs`（出典）とは別。**⚠ あちらは ⚠ **借りた相手の名前。**
//   ⚠ こちらは ⚠ **自分の名前。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile, readdir } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, PUB, SITE, ok, bad, head, src, htmlFiles, HTML_COMMENT, BLOCK_COMMENT, LINE_COMMENT } from "./lib.mjs";

head("名乗り");

// ⚠ **名乗りが、⚠ 外へ出る面のあいだで割れないこと。**
//   ⚠ **2026-09-01 に相手を変えた**（`docs/adr/0080`）。
//   ⚠ **前は `share.js` が canvas に描く共有カードと突き合わせていた。**
//   ⚠ **v0.1.0 は共有カードを描かない。**⚠ **かわりに OGP の画像がその役をする。**
//
// ⚠ **突き合わせるのは 3 つ**: ⚠ 看板（`h1`）／ `<title>` ／ `og:title`。
//   ⚠ **OGP は共有先まで届く**（`CLAUDE.md` §6）。⚠ **画面より遠くへ行く。**
// ⚠ **`scripts/generate-ogp.mjs --check` も同じことを見ている**（⚠ 下の節）。
//   ⚠ **こちらは「読めなかったら落ちる」ところまでを持つ。**
{
  const idx = await readFile(join(PUB, "index.html"), "utf8");
  const h1 = /<h1[^>]*>([^<]+)<\/h1>/.exec(idx)?.[1]?.trim();
  const title = /<title>([^<]+)<\/title>/.exec(idx)?.[1]?.trim();
  const ogt = /property="og:title" content="([^"]+)"/.exec(idx)?.[1]?.trim();
  if (!h1) bad("index.html から看板（h1）を読めない（⚠ この検査が何も見ていない）");
  else if (!title || !ogt) bad("index.html の title か og:title を読めない");
  else if (title !== ogt)
    bad(`名乗りが割れている: title「${title}」／ og:title「${ogt}」`
      + `（⚠ OGP は共有先まで届く。⚠ そこが看板の代わりになる）`);
  else if (!title.includes(h1))
    bad(`名乗りが割れている: 看板「${h1}」が title「${title}」に入っていない`);
  else ok(`看板・title・og:title の名乗りが揃っている（${h1}）`);
}

// ⚠ **`/about` は、⚠ 外からの入口**（2026-09-03。Owner 指示）。
//   ⚠ **共有カードで見えるのは、⚠ この 2 行だけ。**⚠ **中身は読まれない。**
//   ⚠ **前は「このサイトについて — 今昔」「今昔がどんな道具かを書いています」だった。**
//     ⚠ **どちらも、⚠ 何ができる道具かを言っていない。**
// ⚠ **画面の問い（`h1`）と、⚠ 共有カードの名乗りを、⚠ 割らない。**
{
  const ab = await readFile(join(PUB, "about.html"), "utf8");
  const q = /<h1[^>]*class="entry__q"[^>]*>([^<]+)<\/h1>/.exec(ab)?.[1]?.trim();
  const title = /<title>([^<]+)<\/title>/.exec(ab)?.[1]?.trim();
  const 名乗り = {
    "og:title": /property="og:title" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "twitter:title": /name="twitter:title" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
  };
  const 説明 = {
    "description": /name="description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "og:description": /property="og:description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "twitter:description": /name="twitter:description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
  };
  const 欠け = [];
  if (!q) 欠け.push("/about の問い（h1.entry__q）を読めない（⚠ この検査が何も見ていない）");
  if (!title) 欠け.push("/about の title を読めない");
  for (const [k, v] of Object.entries(名乗り)) {
    if (!v) { 欠け.push(`/about の ${k} を読めない`); continue; }
    if (v !== title) 欠け.push(`/about の名乗りが割れている: title「${title}」／ ${k}「${v}」`);
  }
  // ⚠ **画面の問いが、⚠ そのまま名乗りに出ていること**（⚠ 中身と共有カードを割らない）
  if (q && title && !title.includes(q))
    欠け.push(`/about の名乗りに、画面の問い「${q}」が入っていない: 「${title}」`);
  // ⚠ **何ができる道具かを、⚠ 説明が言っていること**（⚠ 「このサイトについて」では分からない）
  for (const [k, v] of Object.entries(説明)) {
    if (!v) { 欠け.push(`/about の ${k} を読めない`); continue; }
    if (!/地図/.test(v) || !/空中写真/.test(v))
      欠け.push(`/about の ${k} が、何から答えるかを言っていない: 「${v}」`);
    if (!/昔/.test(v)) 欠け.push(`/about の ${k} が、何を知る道具かを言っていない: 「${v}」`);
  }
  欠け.length
    ? bad(欠け.join(" ／ "))
    : ok(`/about の名乗りは、画面の問いと揃っている（${title}）`);
}

// /saved の説明文 3 つが同じ字で、「この端末だけ」「どこにも送らない」と言っていないこと。
//   検索の結果とリンクの紹介に出る字。受け取った人に「この端末」では、誰の端末か伝わらない。
//   渡すボタンを押すと、保存した場所はサーバに送られる。言い切ると嘘になる。
{
  const sv = await readFile(join(PUB, "saved.html"), "utf8");
  const 説明 = ['name="description"', 'property="og:description"', 'name="twitter:description"']
    .map((k) => [k, new RegExp(`${k} content="([^"]+)"`).exec(sv)?.[1]?.trim()]);
  const 欠け = 説明.filter(([, v]) => !v).map(([k]) => `${k} を読めない`);
  const 字 = new Set(説明.map(([, v]) => v));
  if (字.size !== 1) 欠け.push(`3 つの字が違う: ${[...字].join(" ／ ")}`);
  for (const v of 字) {
    if (!/使っているスマホやパソコンに残ります/.test(v ?? "")) 欠け.push(`使っているスマホやパソコンに残ると言っていない: 「${v}」`);
    if (/この端末/.test(v ?? "")) 欠け.push(`誰の端末か伝わらない: 「${v}」`);
    if (/だけ|送(りません|らない)/.test(v ?? "")) 欠け.push(`言い切りすぎている: 「${v}」`);
  }
  欠け.length ? bad(`/saved の説明文: ${欠け.join(" ／ ")}`)
    : ok("/saved の説明文 3 つは同じ字で、この端末だけとは言い切っていない");
}

// 「○○」を押す、と案内しているボタンの名前が、/saved のボタンと同じ字であること。
//   名前だけ変えると、無いボタンを探させる。
{
  const 読む = async (f) => (await readFile(join(ROOT, f), "utf8")).replace(HTML_COMMENT, " ");
  const 名 = /id="crossDevText">([^<]+)</.exec(await 読む("public/saved.html"))?.[1];
  const 欠け = 名 ? [] : ["/saved のボタンの名前を読めない"];
  const 引く数 = { "public/take.html": 2, "public/privacy.html": 1, "docs/SPEC.md": 1, "public/saved-page.js": 1 };
  for (const [f, 数] of Object.entries(引く数)) {
    const 字 = await 読む(f);
    const 在る = 字.split(f.endsWith(".js") ? `crossDevText.textContent = "${名}"` : `「${名}」を押`).length - 1;
    if (在る !== 数) 欠け.push(`${f} に「${名}」が ${在る} か所（${数} か所のはず）`);
  }
  欠け.length ? bad(`別の端末へ渡すボタンの名前がそろっていない: ${欠け.join(" ／ ")}`)
    : ok(`別の端末へ渡すボタンの名前は、案内している所でも同じ字（${名}）`);
}

// ⚠ **`/about` が挙げる深掘りの節は、⚠ `deep.html` に実在すること**（2026-09-11）。
//
// ⚠ **`/about` は外からの入口なので、⚠ ここで約束したものは、⚠ 深掘りで出てこないと嘘になる。**
//   ⚠ **節の名は `deep.html` から借りている**（⚠ 同じ字を 2 通りに書かない）。
//   ⚠ **借りたままにする道具が無いと、⚠ `deep` 側の改名に気づけない。**
//
// ⚠ **もう 1 つ見る: ⚠ 先頭が「いつでも出る節」であること。**
//   ⚠ **`deep.html` の節は、⚠ `whySec` 以外すべて `hidden` で始まる**（⚠ 場所によって出ない）。
//   ⚠ **出ないかもしれないものを先頭に置くと、⚠ 「深掘りするとこれが読める」と読める**
//     （`CLAUDE.md` §1。⚠ **対応していない場所では、⚠ そのまま嘘になる**）。
//
// ⚠ **コメントを先に落とす**（`CLAUDE.md` §5。⚠ **説明に書いた字を、⚠ 検査が拾わないため**）。
{
  const 欠け = [];
  const ab = (await readFile(join(PUB, "about.html"), "utf8")).replace(HTML_COMMENT, " ");
  const dp = (await readFile(join(PUB, "deep.html"), "utf8")).replace(HTML_COMMENT, " ");

  const 節 = ab.match(/<h2 class="about__h2">この場所を深掘りする<\/h2>([\s\S]*?)<\/section>/);
  const 挙げた = 節
    ? [...節[1].matchAll(/<p class="cards__k">[\s\S]*?<span>([\s\S]*?)<\/span>/g)].map((m) => m[1].trim())
    : [];

  // ⚠ **`deep.html` の側は、⚠ 見出しの字と、⚠ `hidden` で始まるかを一緒に持つ。**
  //   ⚠ **見出しを JavaScript が入れる節（`groundSec` ほか）は、⚠ 字が空なので入らない。**
  const 実在 = new Map();
  for (const m of dp.matchAll(/<section class="sec[^"]*" id="\w+"([^>]*)>([\s\S]*?)<\/section>/g)) {
    const h = m[2].match(/<h2>([\s\S]*?)<\/h2>/);
    const 名 = h && h[1].match(/<span[^>]*>([\s\S]*?)<\/span>/);
    if (名 && 名[1].trim()) 実在.set(名[1].trim(), /\bhidden\b/.test(m[1]));
  }

  if (!挙げた.length) 欠け.push("/about の「この場所を深掘りする」から、⚠ 挙げている節を読めない（⚠ この検査が何も見ていない）");
  if (実在.size < 2) 欠け.push(`deep.html の節の見出しを読めない（⚠ 読めたのは ${実在.size} 個）`);
  for (const 名 of 挙げた)
    if (!実在.has(名)) 欠け.push(`/about が挙げている「${名}」が、⚠ deep.html に無い（⚠ 借りた字が古い）`);
  if (挙げた.length && 実在.get(挙げた[0]) === true)
    欠け.push(`/about の先頭「${挙げた[0]}」は、⚠ 場所によって出ない節（⚠ 出ないものを先に約束している）`);

  欠け.length
    ? bad(欠け.join(" ／ "))
    : ok(`/about が挙げる深掘りの ${挙げた.length} 節は、⚠ deep.html に実在する`
        + `（⚠ 先頭「${挙げた[0]}」は、⚠ いつでも出る節）`);
}

// ⚠ 名乗りは、実装が実際にやっていることに合わせる。
//   OGP と title は共有先まで届くので、ここが実装とずれると**共有先で嘘をつく**。
//   実際にずれていた（2026-08-14）:
//     og:description「建物が消え、明治期の地形が現れる」← やめると決めた演出の説明
//     label「時間をさかのぼる（3D）」                  ← 時間を自由に動かせると約束
//   建物が年で消えるのを支えるデータは、10街40万件で建設年 0.30%（写真の帯なら 0.08%）。
//   PLATEAU も 4.94%（建築年は都市計画基礎調査の法定事項ではないので、待っても埋まらない）。
{
  const { readFileSync: rfn } = await import("node:fs");
  const BAN = [
    ["建物が消え", "やめると決めた演出を、名乗りが約束している"],
    ["時間をさかのぼる", "時間を自由に動かせると約束している（支えるデータが 0.30%）"],
    ["（3D）", "利用者は誰も「2D/3D」と言わなかった（利用者役のエージェントによる検証）"],
  ];
  // ⚠ **2026-09-01 に相手を変えた**（`docs/adr/0080`）。⚠ **`/peel` は本番から消えた。**
  //   ⚠ **見ているものは同じ**: ⚠ **外へ届く名乗りが、⚠ 実装とずれていないか。**
  //   ⚠ **`index.html` の頭**（⚠ title と OGP。⚠ 共有先まで届く）と、
  //   ⚠ **`/deep` へ誘う字**（⚠ そこで何ができるかを約束する）。
  for (const [file, where] of [
    ["public/index.html", /<title>[\s\S]*?<\/title>|<meta[^>]*(og:|twitter:|name="description")[^>]*>/g],
    ["public/deep.html", /<title>[\s\S]*?<\/title>|<h2>[^<]*<\/h2>/g],
  ]) {
    const hay = (rfn(file, "utf8").match(where) ?? []).join(" ");
    if (!hay) { bad(`${file}: 名乗りの箇所が読めない`); continue; }
    const hit = BAN.filter(([w]) => hay.includes(w));
    hit.length
      ? bad(`${file} の名乗りが実装とずれている: `
          + hit.map(([w, why]) => `「${w}」（${why}）`).join(" / "))
      : ok(`${file.replace("public/", "")} の名乗りが、実装と食い違っていない`);
  }
}

// ── 段の名乗りが、⚠ 画面 / README / SPEC で割れていないか ──────────
// ⚠ **2026-08-23 に踏んだ。**⚠ **画面は hidetzu/konjaku#225 で β を名乗り始めたのに、
//   ⚠ README は「プロトタイプです」と言い続けていた。**
// ⚠ **README は共有先まで届く**（`CLAUDE.md` §6）。⚠ **画面より遠くへ行く。**
// ⚠ **看板と共有カードは上で突き合わせているが、⚠ README は入っていなかった。**
// ⚠ **段の名乗り（α / β / 正式版 / プロトタイプ）だけを見る。**
//   ⚠ **README の書き方までは縛らない**（⚠ 文の形は自由）。
{
  // ⚠ **2026-09-01 に「段」から「版」へ変えた**（`docs/adr/0080`）。
  //   ⚠ **前は α / β / 正式版 という段の名前を突き合わせていた。**
  //   ⚠ **v0.1.0 を本番へ上げた時点で、⚠ 段の名前は使わないと決めた**
  //     （⚠ 「作りかけ」を消したのと同じ理由。⚠ 答えの信用を下げる）。
  //   ⚠ **かわりに版の番号を突き合わせる。**⚠ **主張は同じ**:
  //     ⚠ **外へ出る 3 面が、⚠ 同じ名乗りをしていること。**
  //
  // ⚠ **画面の正本は `about.html` の 1 か所**（2026-09-01。⚠ 静的検査 ⑱ が 1 か所を守る）。
  //   ⚠ **`index.html` には版を出さない**ので、⚠ ここで求めない。
  const STAGE = ["プロトタイプ", "α 版", "α版", "β 版", "β版", "正式版"];
  const norm = (set) => new Set([...set].map((w) => w.replace(/\s*版$/, "")));
  // ⚠ **「いまの版はこれだ」と名乗っている字だけを拾う**（2026-09-01。⚠ 実際に踏んだ）。
  //   ⚠ **前は文の中のどこにあっても拾っていた。**
  //   ⚠ **「β 版の `/peel` は降ろした」という説明まで、⚠ 名乗りとして数えた。**
  //   ⚠ **もう無いものを「もう無い」と書けなくなる。**⚠ **それは記録を消すのと同じ**（`CLAUDE.md` §5）。
  //
  // ⚠ **文で切ってから見る。**⚠ **切り方を 2 回間違えた**（2026-09-01）。
  //   ⚠ **改行で切ると、⚠ 1 つの文が 2 つに割れる**
  //     （⚠ `⚠ β 版が話していた` で改行し、⚠ 次の行の「運んでいない」と離れた）。
  //   ⚠ **改行を消して繋ぐと、⚠ 見出しと箇条書きまで 1 文になる**
  //     （⚠ README の「## ドキュメント」から「言わないこと」までが 1 文になった）。
  //   ⚠ **だから、⚠ 段落で切ってから、⚠ その中で文に切る**（⚠ 空行が段落の境目）。
  //   ⚠ **打ち消しを含む文は、⚠ 名乗りではない**（⚠ 降ろした・運んでいない・やめた・使わない）。
  const 打ち消し = /降ろ|運んでいない|やめ|使わない|言わない|書かない|残っていない|消し|外し|前は|だった/;
  const stageOf = (text) => {
    const bare = text.replace(HTML_COMMENT, " ");
    const got = new Set();
    const 段落 = bare.split(/\n\s*\n/).map((b) => b.replace(/\n/g, " "));
    for (const 文 of 段落.flatMap((b) => b.split("。"))) {
      if (打ち消し.test(文)) continue;            // ⚠ 「もう無い」の説明は名乗りではない
      for (const w of STAGE) if (文.includes(w)) got.add(w);
      if (/[^A-Za-zα-ωΑ-Ω]β[^A-Za-zα-ωΑ-Ω]/.test(文)) got.add("β 版");
      for (const m of 文.matchAll(/v\d+\.\d+\.\d+/g)) got.add(m[0]);
    }
    return norm(got);
  };
  // ⚠ **3 か所とも外へ出る**（⚠ 画面は見る人へ、⚠ README と SPEC は読む人へ）。
  const faces = [
    ["画面", stageOf(await readFile(join(PUB, "about.html"), "utf8"))],
    ["README", stageOf(await readFile(join(ROOT, "README.md"), "utf8"))],
    ["SPEC", stageOf(await readFile(join(ROOT, "docs", "SPEC.md"), "utf8"))],
  ];
  // ⚠ **版の数は、⚠ いちばん新しいものだけを見る**（2026-09-03。⚠ v0.2.0 を切るときに直した）。
  //   ⚠ **前は「面ごとの集合が一致すること」を要求していた。**
  //   ⚠ **そうすると、⚠ 過去の記録を持っている面が必ず割れる**
  //     （⚠ SPEC の「2026-09-01 に v0.1.0 を本番へ上げた」「v0.1.0 の画面は 1 件も送っていない（実測）」）。
  //   ⚠ **どちらも事実で、⚠ 消すと事実が消える**（`CLAUDE.md` §1・§4）。
  //   ⚠ **見たいのは「いま何と名乗っているか」。**⚠ **古い版が並んでいること自体は、⚠ 割れではない。**
  //   ⚠ **README が v0.1.0 のまま取り残されたら、⚠ いちばん新しいものが違うので落ちる。**
  const 番号 = /^v\d+\.\d+\.\d+$/;
  const 順 = (v) => v.slice(1).split(".").map(Number);
  const 新しい方 = (a, b) => {
    const x = 順(a), y = 順(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? a : b;
    return a;
  };
  const いまの名乗り = (v) => {
    const 版 = [...v].filter((w) => 番号.test(w));
    const 語 = [...v].filter((w) => !番号.test(w));
    return new Set(版.length ? [...語, 版.reduce(新しい方)] : 語);
  };
  for (const f of faces) f[1] = いまの名乗り(f[1]);

  const silent = faces.filter(([, v]) => !v.size).map(([k]) => k);
  const key = ([, v]) => [...v].sort().join("・");
  const split = new Set(faces.map(key)).size > 1;
  if (silent.length === faces.length) {
    bad("どの面も段を名乗っていない（⚠ この検査が何も見ていない）");
  } else if (silent.length) {
    bad(`段を名乗っていない面がある（${silent.join("・")}）`
      + `。⚠ 名乗っているのは ${faces.filter(([, v]) => v.size).map(([k, v]) => `${k}「${[...v].join("・")}」`).join(" / ")}`
      + "。⚠ **README と SPEC は共有先まで届く**（`CLAUDE.md` §6）");
  } else if (split) {
    bad(`段の名乗りが割れている: ${faces.map(([k, v]) => `${k}「${[...v].join("・")}」`).join(" / ")}`
      + "。⚠ **1 つだけ直すと、⚠ 遠くへ行くものが古いまま配られる**");
  } else {
    ok(`画面・README・SPEC の段の名乗りが揃っている（${key(faces[0])}）`);
  }
}

// ── README も、⚠ 画面と同じ限界を書いているか ────────────────────
// ⚠ **掟 §6。**⚠ **外向けの文章（記事・OGP・SNS・README）にも同じ規則を適用する。**
//   ⚠ **README と OGP は共有先まで届く**ので、⚠ そこだけこの掟の外に出る。
//
// ⚠ **2026-08-23 に踏んだ。**⚠ README のプライバシーの節が
//   ⚠ **「Cookie を使わない／計測へ送らない」だけを書いていた。**
//   ⚠ **書いてあること自体は正しい**（⚠ 「計測へ」と範囲を限っている）。
//   ⚠ **落ちていたのは限界のほう**（⚠ 調べた場所は URL に入り、開くと配信元へ届く）。
//   ⚠ **画面には「▸ プライバシーについて」があるが、⚠ README に開く先は無い。**
//
// ⚠ **字面をそろえない**（⚠ 画面と README で長さが違うのは正当）。⚠ **主張で見る。**
{
  head("README も、画面と同じ限界を書いている");
  const rd = await readFile(join(ROOT, "README.md"), "utf8");
  // ⚠ **文で切ってから見る**（⚠ 別々の文に散っていると「言っている」とは言えない）。
  //   ⚠ **`/peel` の 3 段を見る検査で、⚠ IP の文を拾って素通りした**（2026-08-23）。⚠ 同じ轍を踏まない。
  const ss = rd.split(/[。\n]/).map((t) => t.trim()).filter(Boolean);
  const has = (...res) => ss.some((t) => res.every((re) => re.test(t)));
  const miss = [
    [() => has(/調べた場所|検索した場所/, /URL|アドレス欄/, /入(り|ります)/),
      "調べた場所が URL に入ること（載る）"],
    [() => has(/URL|アドレス/, /配信元|Cloudflare/, /届|渡/),
      "その URL を開くと配信元へ届くこと（届く）"],
    [() => has(/こちらの記録に/, /残りません/),
      "こちらの記録には残らないこと（残らない）"],
  ].filter(([f]) => !f()).map(([, n]) => n);
  // ⚠ **言い切りすぎていないこと**（⚠ 2026-08-15 に画面で直した嘘を、⚠ README で繰り返さない）
  //   ⚠ **届く先を言わない「座標も町名も送りません」も同じ**（2026-12-20。⚠ 国土地理院などには届く）。
  const lie = /(どこにも|一切)[^。\n]*送(りません|っていません)|サーバーには送りません|座標も町名も送りません/.test(rd);
  if (miss.length)
    bad(`README に、画面が言っている限界が無い: ${miss.join("、")}`
      + "（⚠ 掟 §6: ⚠ README は共有先まで届く。⚠ 画面と違って、開く先が無い）");
  else if (lie)
    bad("README が「どこにも送らない」まで言い切っている"
      + "（⚠ 調べた場所は URL に載り、開けば配信元へ届く。2026-08-15 に画面で直した嘘）");
  else ok("README も、画面と同じ 3 段（載る → 届く → 残らない）を書いている");

  // ⚠ **場所が届く先を、⚠ 名指していること**（⚠ 「送りません」だけだと、⚠ どこにも届かないと読める）。
  const 届く先 = ["国土地理院", "J-SHIS", "重ねるハザードマップ"]
    .filter((x) => !rd.split("\n").some((l) => l.startsWith("- **") && l.includes(x) && /とき$/.test(l)));
  届く先.length ? bad(`README が、⚠ 見ている場所の届く先を書いていない: ${届く先.join("、")}`)
    : ok("README が、⚠ 見ている場所の届く先（国土地理院・J-SHIS・重ねるハザードマップ）を書いている");
}

// ── IP から作った値を、⚠ SECURITY.md と SPEC も黙っていないか ──────────
// ⚠ **`handoff.js` は、⚠ 試した回数を数えるために、⚠ 接続元 IP から作った値を D1 に置く。**
//   ⚠ **「IP を保存しない」とだけ書くと、⚠ 読む人は何も置いていないと思う。**
// ⚠ **コードが置かなくなったら、⚠ この検査も直す**（⚠ 片方だけ古くしない）。
{
  head("IP から作った値を置いていることを、文書が言っている");
  const 置く = /cf-connecting-ip/.test(await readFile(join(ROOT, "handoff.js"), "utf8"));
  if (!置く) bad("handoff.js が接続元を読んでいない（⚠ 文書とこの検査を直す）");
  // ⚠ **置くことは、⚠ 言い回しが文書ごとに違う**ので、⚠ 1 つずつ持つ（⚠ 「SHA-256」の字が在るだけでは足りない）。
  for (const [f, 置くこと] of [
    ["SECURITY.md", /接続元IPと時刻から作った値（SHA-256）を、回数と一緒にD1に置く。/],
    ["docs/SPEC.md", /置くもの:`SHA-256\(接続元IP＋窓の開始時刻\)`・回数・窓が終わる時刻（D1の`handoff_attempt`）/],
  ]) {
    const 字 = (await readFile(join(ROOT, f), "utf8")).replace(/[⚠*\s]/g, "");
    const 欠け = [
      [置くこと, "何から作った値を置くか"],
      [/元のIPを割り出せないとは言えない/, "割り出せないとは言えないこと"],
      [/いつまでに消えるかは(約束できない|言えない)/, "いつ消えるか"],
    ].filter(([re]) => !re.test(字)).map(([, n]) => n);
    if (/IPアドレスを保存せず|識別子も使わない|Refererも止めてある|表は1つだけ/.test(字)) 欠け.push("⚠ 古い言い切りが残っている");
    if (f === "SECURITY.md" && 字.includes("`/t`")) 欠け.push("⚠ 廃止した /t が残っている");
    欠け.length ? bad(`${f}: ${欠け.join("、")}`) : ok(`${f} が、⚠ IP から作った値と、⚠ 言えないことを書いている`);
  }
}

// ── 計測に何を付け、何を付けないかを、⚠ SECURITY.md と SPEC が言っているか ──────────
// ⚠ **「Cookie は使わない」「Referer を送らない」だけだと、⚠ 計測に何も付いていないと読める**
//   （2026-12-22。hidetzu/konjaku#562 のレビュー）。⚠ 付けるもの（訪問の印）と、⚠ 付けないもの（Referer）を 1 対で見る。
// ⚠ **動きは `public/measure-send.js` と `test/check/safety.mjs` が見ている。**⚠ ここは文書が黙っていないかだけ。
{
  head("計測に付けるもの・付けないものを、文書が言っている");
  for (const [f, 言うこと, 何] of [
    ["SECURITY.md", /計測には、端末の中で作った訪問の印を付ける（日が変わると別の印になる）/, "計測に訪問の印を付けること"],
    ["docs/SPEC.md", /計測の要求にはRefererを付けない/, "計測の要求に Referer を付けないこと"],
  ]) {
    const 字 = (await readFile(join(ROOT, f), "utf8")).replace(/[⚠*\s]/g, "");
    言うこと.test(字) ? ok(`${f} が、⚠ ${何}を書いている`) : bad(`${f}: ${何}が無い`);
  }
}

// ── 送って残す項目を、/privacy が全部言っているか ──────────
// 画面は「ここに書いていないことは、していません」と言う。項目を足して文を直さないと、嘘になる
//   （2026-12-30。場所の選び方と、印を送ることが、書かれていなかった）。
// 項目は、書き写さずに動くコードから取る。表に無い項目が増えたら落ちる。
{
  head("計測で送って残すものを、/privacy が言っている");
  // 画面の字を替えるときは、ここだけ替える。
  const 字 = {
    日付: "日付", 流入元: "どこから来たか", 画面: "どの画面を開いたか", 選び方: "場所をどう選んだか",
    調べた: "場所を調べたこと", 操作: "押した操作の種類", 境目: "を出せたかどうか",
    印: "この印は、記録と一緒に送ります", 残り方: "1件ずつ、日付をつけて残します",
  };
  const 項目 = { created_at: "日付", referrer: "流入元", entry_point: "選び方", session_id: "印",
    event_type: null, metadata: null };   // null の中身は、下の 2 つの表で見る
  const 出来事 = { page_load: "画面", map_opened: "調べた", border_judged: "境目",
    detail_view: "操作", save_place: "操作", shared: "操作" };
  const 中身 = { page: "画面", border: "境目" };

  const 器 = createContext({ URL });
  runInContext(await readFile(join(PUB, "measure.js"), "utf8"), 器);
  const M = 器.KonjakuMeasure;
  const 本文 = [M.本文({ event: "page_load", page: "map" }), M.本文({ event: "border_judged", 境目: "ok" })];
  const 残す = (await readFile(join(ROOT, "events.js"), "utf8"))
    .match(/INSERT INTO events_simple \(([^)]+)\)/)?.[1].split(",").map((x) => x.trim()) ?? [];

  const 詰める = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  const 節 = src["privacy.html"].replace(HTML_COMMENT, "")
    .match(/<h2[^>]*>[^<]*何を数えているか<\/h2>([\s\S]*?)<\/section>/)?.[1] ?? "";
  // 行ごとに見る。節の全文で見ると、ほかの行の似た字で通ってしまう。
  const 行 = new Map([...節.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)]
    .map(([, k, v]) => [k.trim(), 詰める(v)]));
  const 在る = (鍵) => (鍵 === "残り方" ? 詰める(節) : 行.get(鍵 === "印" ? "この端末に置く印" : "数えているもの") ?? "")
    .includes(字[鍵]);

  const 足りない = 残す.length ? [] : ["events.js から、残す項目を取り出せない"];
  const 要る = new Set(["残り方"]);
  for (const [表, 名たち] of [[項目, [...本文.flatMap((b) => Object.keys(b)), ...残す]],
    [出来事, M.EVENTS], [中身, 本文.flatMap((b) => Object.keys(b.metadata))]])
    for (const 名 of new Set(名たち)) {
      if (!Object.hasOwn(表, 名)) 足りない.push(`${名} が、この検査の表に無い（/privacy の文も足す）`);
      else if (表[名]) 要る.add(表[名]);
    }
  for (const 鍵 of 要る) if (!在る(鍵)) 足りない.push(`${鍵}（「${字[鍵]}」）が画面に無い`);
  足りない.length ? bad(`/privacy: ${足りない.join("、")}`)
    : ok(`/privacy が、残す項目 ${残す.length} 個と出来事 ${M.EVENTS.size} 種を言っている`);
}

// ============================================================
// ⚠ OGP（外へ出る面そのもの）
// ============================================================
// ⚠ **`test/check.mjs` の「5. OGP」から逐語で移しただけ**
//   （2026-08-25。hidetzu/konjaku#232 の 30 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
// ⚠ **ここが「名乗り」の仲間である理由**: ⚠ **共有カードは、⚠ SNS で単独に流れる。**
//   ⚠ すぐ上の「看板と共有カードの名乗り」と、⚠ **同じ面を見ている。**
// ⚠ **元の見出し（`head("5. OGP")`）は落とした**（⚠ 中身が 2 塊だけになっていた）。
for (const f of htmlFiles) {
  const s = src[f];
  if (f === "404.html") continue;   // 無い URL の画面。共有する URL が無い
  const miss = ["og:title", "og:description", "og:url", "og:image", "twitter:card"]
    .filter((k) => !s.includes(`"${k}"`));
  if (miss.length) { bad(`${f}: ${miss.join(", ")} が無い`); continue; }
  const url = s.match(/og:url"\s+content="([^"]+)"/)?.[1] ?? "";
  if (!url.startsWith(SITE)) bad(`${f}: og:url のドメインが違う（${url}）`);
  else if (url.endsWith(".html")) bad(`${f}: og:url が拡張子付き（${url}）`);
  else ok(`${f}: ${url}`);
}



{
  const { execFileSync } = await import("node:child_process");
  try {
    const result = execFileSync(process.execPath, ["scripts/generate-ogp.mjs", "--check"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
    ok(result);
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message).trim();
    bad(`OGP の生成元と配信画像が食い違っている: ${detail}`);
  }
}

// ⚠ **名乗る言語**（2026-10-10 に足した。⚠ **配信物のコメントはここを指している**）。
//
// ⚠ **この repo の HTML は `<html>` を書かない**（⚠ 省略できるので、⚠ 短い側に寄せてある）。
//   ⚠ **その結果、⚠ 根の要素に属性が 1 つも無かった。**
//   ⚠ **実測 2026-10-10**: ⚠ **本番の 7 画面すべてで `document.documentElement.lang` が空。**
//
// ⚠ **読み上げの声の言語は `lang` で決まる。**⚠ **日本語を日本語として読まない。**
// ⚠ **ここが見るのは配信物の字だけ。**⚠ **実際に `ja` と読めることは実描画が見る**
//   （⚠ 2 か所で同じ主張をしているのではない。⚠ **字が在ることと、⚠ 解釈された結果は別**）。
{
  const 欠け = [];
  for (const f of htmlFiles) {
    // ⚠ **コメントを先に落とす**（⚠ 説明に書いた字を、⚠ 検査が拾わないため。`CLAUDE.md` §5）
    const s = src[f].replace(HTML_COMMENT, " ");
    const m = s.match(/<html\b([^>]*)>/);
    if (!m) { 欠け.push(`${f}: <html> を書いていない（⚠ 名乗る場所が無い）`); continue; }
    const lang = m[1].match(/\blang="([^"]*)"/)?.[1];
    if (lang !== "ja") 欠け.push(`${f}: lang が ${JSON.stringify(lang ?? null)}`);
  }
  if (!htmlFiles.length) 欠け.push("HTML が 1 つも無い（⚠ この検査が何も見ていない）");
  欠け.length ? bad(欠け.join(" ／ "))
              : ok(`${htmlFiles.length} 画面すべてが日本語だと名乗っている（lang="ja"）`);
}

// ⚠ **`<meta charset>` が、⚠ 先頭 1024 バイトに入っていること**（2026-10-10 に足した）。
//
// ⚠ **これは仕様の線**（⚠ ブラウザは先頭 1024 バイトまでしか符号の宣言を探さない）。
// ⚠ **押し出すと、⚠ 画面全体が文字化けする。**⚠ **落ちないし、⚠ 気づきにくい。**
//
// ⚠ **実際に、⚠ あと 130 バイトまで詰めた**（⚠ 2026-10-10。⚠ `lang="ja"` を足すとき、
//   ⚠ その理由を長いコメントで `<!doctype>` の直後に書いた。⚠ **index.html が 894 バイト**）。
//   ⚠ **日本語は 1 字 3 バイト。**⚠ **説明を 2 行足すだけで越える。**
// ⚠ **だから、⚠ 余りを数字で出す。**⚠ **近づいたことが読めるようにする。**
{
  const 上限 = 1024;
  const 欠け = [];
  const 余り = [];
  for (const f of htmlFiles) {
    // ⚠ **バイトで測る**（⚠ 字数ではない。⚠ 日本語は 1 字 3 バイト）。
    //   ⚠ **コメントを落とさない。**⚠ **落とすと、⚠ 実際に配るバイト数より短く見える。**
    const b = Buffer.from(src[f], "utf8");
    const i = b.indexOf(Buffer.from("<meta charset", "utf8"));
    if (i < 0) { 欠け.push(`${f}: <meta charset> が無い`); continue; }
    if (i >= 上限) 欠け.push(`${f}: <meta charset> が ${i} バイト目（⚠ ${上限} を超えると文字化けする）`);
    余り.push({ f, 余り: 上限 - i });
  }
  if (!htmlFiles.length) 欠け.push("HTML が 1 つも無い（⚠ この検査が何も見ていない）");
  const 一番狭い = 余り.sort((a, b) => a.余り - b.余り)[0];
  欠け.length ? bad(欠け.join(" ／ "))
              : ok(`<meta charset> は ${htmlFiles.length} 画面すべてで 先頭 ${上限} バイトの中`
                 + `（⚠ 余りが最も少ないのは ${一番狭い.f} の ${一番狭い.余り} バイト）`);
}

// ⚠ **索引の正本（`canonical`）と `sitemap.xml` が、⚠ 同じ顔ぶれであること**（2026-09-11）。
//
// ⚠ **一覧が 2 か所にある**（⚠ 各 HTML の `canonical` と、⚠ `sitemap.xml` の `<loc>`）。
//   ⚠ **片方だけ足すと、⚠ 索引に出したい画面と、⚠ 出しているつもりの画面がずれる。**
//   ⚠ **突き合わせる相手は、⚠ 別の道で得たものにする**（`CLAUDE.md` §9）。
//
// ⚠ **`/deep` `/saved` `/take` には置かない。**⚠ **場所や控えが無いと成立しない画面なので、
//   ⚠ 素の URL を「この画面の正本」と名乗れない。**⚠ **置いていないことも、ここで見る。**
//
// ⚠ **`robots.txt` は、⚠ このリポジトリに置く**（2026-10-07 に変えた。⚠ **下の塊が見ている**）。
//   ⚠ **`sitemap.xml` の在りかも、⚠ そこから知らせる**（⚠ 経緯は `docs/adr/0111`）。
//   ⚠ **ここが見るのは顔ぶれの一致だけ。**⚠ **在りかの主張は下の塊が持つ**（⚠ 2 か所で見ない）。
{
  const 欠け = [];
  const 正本 = new Map();
  for (const f of htmlFiles) {
    const s = src[f].replace(HTML_COMMENT, " ");
    const c = s.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
    if (!c) continue;
    正本.set(f, c);
    const og = s.match(/og:url"\s+content="([^"]+)"/)?.[1];
    if (c !== og) 欠け.push(`${f}: 索引の正本と og:url が割れている（${c} ／ ${og}）`);
  }
  for (const f of ["deep.html", "saved.html", "take.html"])
    if (正本.has(f)) 欠け.push(`${f} に索引の正本を置いている（⚠ 場所や控えが無いと成立しない画面）`);

  const sm = (await readFile(join(PUB, "sitemap.xml"), "utf8").catch(() => "")).replace(HTML_COMMENT, " ");
  if (!sm) 欠け.push("public/sitemap.xml を読めない");
  const A = [...正本.values()].sort();
  const B = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  if (!A.length) 欠け.push("索引の正本を持つ画面が 1 つも無い（⚠ この検査が何も見ていない）");
  if (A.join("\n") !== B.join("\n")) {
    const 差 = A.filter((x) => !B.includes(x)).map((x) => `sitemap に無い: ${x}`)
      .concat(B.filter((x) => !A.includes(x)).map((x) => `正本の無い画面を載せている: ${x}`));
    欠け.push(`索引の正本と sitemap の顔ぶれが違う（正本 ${A.length} ／ sitemap ${B.length}）: ${差.join(" ／ ") || "並びだけ違う"}`);
  }

  欠け.length
    ? bad(欠け.join(" ／ "))
    : ok(`索引の正本と sitemap は同じ顔ぶれ（${A.length} 画面。⚠ /deep /saved /take には置いていない）`);
}

// ⚠ **`robots.txt` を、⚠ 自分の配信物として持つ**（2026-10-07。`docs/adr/0111`）。
//
// ⚠ **前は置かないと決めていた**（⚠ 配信の側が返していたので）。⚠ **2026-10-07 に 404 になった。**
//   ⚠ **こちらは `public/` に何も足していない。**⚠ **返す側がいなくなった。**
//   ⚠ **外の設定に預けると、⚠ 消えたことに気づけない**（`CLAUDE.md` §1）。
//
// ⚠ **ここは「こちらの正しさ」だけを見る**（⚠ 配信の側がいま何を返すかは主張しない。§9）。
{
  const 欠け = [];
  const r = await readFile(join(PUB, "robots.txt"), "utf8").catch(() => null);
  if (!r) 欠け.push("public/robots.txt が無い（⚠ 置くと決めた）");
  else {
    // ⚠ **コメントを先に落とす**（⚠ 説明に書いた字を、⚠ 検査が拾わないため。`CLAUDE.md` §5）
    const 実 = r.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    // ⚠ **検索を塞いでいないこと**（⚠ 塞ぐと sitemap 以前の問題になる）
    if (!/^Allow:\s*\/\s*$/m.test(実)) 欠け.push("robots.txt が検索に開いていない（⚠ Allow: / が無い）");
    if (/^Disallow:\s*\/\s*$/m.test(実.split(/^User-agent:\s*\*/m)[1]?.split(/^User-agent:/m)[0] ?? ""))
      欠け.push("robots.txt が、⚠ すべてを塞いでいる（⚠ User-agent: * に Disallow: /）");
    // ⚠ **AI の学習を拒んでいること**（⚠ 2026-09-30 まで配信の側が返していた意思）
    if (!/ai-train\s*=\s*no/.test(実)) 欠け.push("robots.txt が AI 学習の拒否を言っていない（⚠ Content-Signal）");
    const 拒否 = [...実.matchAll(/^User-agent:\s*([^\s*]+)\s*$/gm)].map((m) => m[1]);
    if (拒否.length < 3) 欠け.push(`AI 学習の相手を名指ししていない（⚠ ${拒否.length} 件）`);
    // ⚠ **sitemap の在りかを知らせること。**⚠ **URL が canonical 側と食い違わないこと。**
    const sm = 実.match(/^Sitemap:\s*(\S+)\s*$/m)?.[1];
    if (!sm) 欠け.push("robots.txt が sitemap の在りかを知らせていない");
    else if (sm !== `${SITE}/sitemap.xml`)
      欠け.push(`robots.txt の Sitemap が、⚠ 配信している場所と違う: ${sm}`);
  }
  欠け.length ? bad(欠け.join(" ／ "))
              : ok("robots.txt は、⚠ 検索に開き・⚠ AI 学習を拒み・⚠ sitemap の在りかを知らせる");
}

// 空中写真が残っているかを言う字は、words.js の 1 か所。
//   ほかのファイルに直に書くと、画面ごとに言い方が割れる（実際に 3 通りあった）。
{
  const 欠け = [];
  const c = createContext({});
  runInContext(await readFile(join(PUB, "words.js"), "utf8"), c);
  const { 写真, 写真の記録 } = c.KonjakuWords;
  const 分からない = "うまく読み込めませんでした";
  const 無い = "この場所には、昔の空中写真が残っていません", 読めない = `昔の空中写真を、${分からない}`;
  for (const [渡す, 見出し, ほか = ""] of [
    [{ 残る: 7, 読めず: 0, 明治期: true }, "明治期の地図と、7 年代の空中写真が残っています"],
    [{ 残る: 7, 読めず: 0, 明治期: false }, "7 年代の空中写真が残っています"],
    [{ 残る: 5, 読めず: 2, 明治期: true }, `明治期の地図と、5 年代の空中写真が残っています。ほかの 2 年代は、${分からない}`, "ほかの 2 年代は、うまく読み込めませんでした"],
    [{ 残る: 5, 読めず: 2 }, `5 年代の空中写真が残っています。ほかの 2 年代は、${分からない}`, "ほかの 2 年代は、うまく読み込めませんでした"],
    // 1 つも残っていないと言えるのは、全部を確かめたときだけ。明治期の地図の有無では変わらない
    ...[true, false].flatMap((明治期) => [
      [{ 残る: 0, 読めず: 0, 明治期 }, 無い], [{ 残る: 0, 読めず: 1, 明治期 }, 読めない],
      [{ 残る: 0, 読めず: 7, 明治期 }, 読めない], [{ 残る: 0, 読めず: null, 明治期 }, 読めない]]),
    [{}, 読めない],
  ]) {
    const r = 写真(渡す);
    if (r.見出し !== 見出し || r.ほか !== ほか) 欠け.push(`${JSON.stringify(渡す)} → ${JSON.stringify(r)}`);
  }
  for (const [渡す, 字] of [
    [{ 残る: 5, 読めず: 2, 全部: 7 }, "5 年代が残っていました（5 年代を確かめました）／ほかの 2 年代は、うまく読み込めませんでした"],
    [{ 残る: 0, 読めず: 0, 全部: 7 }, "0 年代が残っていました（7 年代を確かめました）"],
    [{ 残る: 0, 読めず: 7, 全部: 7 }, 分からない],
  ]) if (写真の記録(渡す).join("／") !== 字) 欠け.push(`記録 ${JSON.stringify(渡す)} → ${写真の記録(渡す).join("／")}`);

  const 直書き = [
    /空中写真[をはが、]*[^"'`<\n]{0,12}(読み込め|読め|残ってい)(ません|ない|ます)/,   // 残っている・いない・読めない
    /年代分?[はが、]*[^"'`<\n]{0,8}(読み込めません|残っていま)/,
    /(昔の|過去の)空中写真[をがは]/,
    /残っているかどうかは/,
  ];
  let 見た = 0;
  for (const f of await readdir(PUB, { recursive: true })) {
    if (!/\.(js|html)$/.test(f) || /^(vendor|data)\//.test(f) || f === "words.js") continue;
    見た++;
    const 字 = (await readFile(join(PUB, f), "utf8")).replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, " ");
    for (const re of 直書き) { const m = 字.match(re); if (m) 欠け.push(`${f} に直に書いてある: 「${m[0]}」`); }
  }
  for (const [f, 口] of [["top.js", "写真"], ["deep.js", "写真"], ["deep.js", "写真の記録"], ["verify.js", "写真"], ["verify.js", "写真の一部"]])
    if (!(await readFile(join(PUB, f), "utf8")).includes(`KonjakuWords.${口}(`)) 欠け.push(`${f} が words.js の ${口} を使っていない`);
  if (見た < 20) 欠け.push(`${見た} 個しか見ていない（この検査が何も見ていない）`);
  欠け.length ? bad(`空中写真の字が、words.js の 1 か所に無い・形が違う: ${欠け.join(" ／ ")}`)
              : ok(`空中写真が残っているかを言う字は、words.js の 1 か所（ほかの ${見た} 個には無い）`);
}
