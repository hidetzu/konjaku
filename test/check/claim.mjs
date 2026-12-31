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
//     版の名乗り        版の数字は public/about.html だけに在り、README と SPEC に無いこと
//     README の限界     ⚠ **画面と同じ限界を書いているか**（⚠ 載る → 届く → 残らない）
//
// ⚠ **名乗りは共有先まで届く**（`CLAUDE.md` §6）。⚠ **ここがずれると、⚠ 共有先で嘘をつく。**
//
// ⚠ **`credit.mjs`（出典）とは別。**⚠ あちらは ⚠ **借りた相手の名前。**
//   ⚠ こちらは ⚠ **自分の名前。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, PUB, SITE, ok, bad, head, src, htmlFiles, HTML_COMMENT, BLOCK_COMMENT, LINE_COMMENT, listPublic } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";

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
  const sourceLabel = {
    "og:title": /property="og:title" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "twitter:title": /name="twitter:title" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
  };
  const description = {
    "description": /name="description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "og:description": /property="og:description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
    "twitter:description": /name="twitter:description" content="([^"]+)"/.exec(ab)?.[1]?.trim(),
  };
  const failures = [];
  if (!q) failures.push("/about の問い（h1.entry__q）を読めない（⚠ この検査が何も見ていない）");
  if (!title) failures.push("/about の title を読めない");
  for (const [k, v] of Object.entries(sourceLabel)) {
    if (!v) { failures.push(`/about の ${k} を読めない`); continue; }
    if (v !== title) failures.push(`/about の名乗りが割れている: title「${title}」／ ${k}「${v}」`);
  }
  // ⚠ **画面の問いが、⚠ そのまま名乗りに出ていること**（⚠ 中身と共有カードを割らない）
  if (q && title && !title.includes(q))
    failures.push(`/about の名乗りに、画面の問い「${q}」が入っていない: 「${title}」`);
  // ⚠ **何ができる道具かを、⚠ 説明が言っていること**（⚠ 「このサイトについて」では分からない）
  for (const [k, v] of Object.entries(description)) {
    if (!v) { failures.push(`/about の ${k} を読めない`); continue; }
    if (!/地図/.test(v) || !/空中写真/.test(v))
      failures.push(`/about の ${k} が、何から答えるかを言っていない: 「${v}」`);
    if (!/昔/.test(v)) failures.push(`/about の ${k} が、何を知る道具かを言っていない: 「${v}」`);
  }
  failures.length
    ? bad(failures.join(" ／ "))
    : ok(`/about の名乗りは、画面の問いと揃っている（${title}）`);
}

// /saved の説明文 3 つが同じ字で、「この端末だけ」「どこにも送らない」と言っていないこと。
//   検索の結果とリンクの紹介に出る字。受け取った人に「この端末」では、誰の端末か伝わらない。
//   渡すボタンを押すと、保存した場所はサーバに送られる。言い切ると嘘になる。
{
  const sv = await readFile(join(PUB, "saved.html"), "utf8");
  const description = ['name="description"', 'property="og:description"', 'name="twitter:description"']
    .map((k) => [k, new RegExp(`${k} content="([^"]+)"`).exec(sv)?.[1]?.trim()]);
  const failures = description.filter(([, v]) => !v).map(([k]) => `${k} を読めない`);
  const text = new Set(description.map(([, v]) => v));
  if (text.size !== 1) failures.push(`3 つの字が違う: ${[...text].join(" ／ ")}`);
  for (const v of text) {
    if (!/使っているスマホやパソコンに残ります/.test(v ?? "")) failures.push(`使っているスマホやパソコンに残ると言っていない: 「${v}」`);
    if (/この端末/.test(v ?? "")) failures.push(`誰の端末か伝わらない: 「${v}」`);
    if (/だけ|送(りません|らない)/.test(v ?? "")) failures.push(`言い切りすぎている: 「${v}」`);
  }
  failures.length ? bad(`/saved の説明文: ${failures.join(" ／ ")}`)
    : ok("/saved の説明文 3 つは同じ字で、この端末だけとは言い切っていない");
}

// 「○○」を押す、と案内しているボタンの名前が、/saved のボタンと同じ字であること。
//   名前だけ変えると、無いボタンを探させる。
{
  const read = async (f) => (await readFile(join(ROOT, f), "utf8")).replace(HTML_COMMENT, " ");
  //   サーバに送るのは「合言葉で共有」だけ。/privacy の「押さないかぎり」も、このボタンの名で言う。
  const answer = await read("public/text/answer.js"), sandbox = await read("public/saved.html");
  const failures = [], loaded = (k) => new RegExp(`const SHARE = \\{[\\s\\S]*?\\s${k}:\\s*"([^"]+)"`).exec(answer)?.[1] ?? failures.push(`answer.js の SHARE に ${k} が無い`);
  const entry = loaded("name"), name = loaded("byHandoffCode");
  if (!sandbox.includes(`<span>${entry}</span>`)) failures.push(`/saved の入口のボタンが「${entry}」でない`);
  if (!/id="byCode"[^>]*>\s*<span id="byCodeText" data-say="byHandoffCode">/.test(sandbox)) failures.push("/saved の送るボタンが、SHARE の「合言葉で」を出していない");
  const fetchCount = { "public/take.html": 2, "public/privacy.html": 2, "public/about.html": 1, "docs/SPEC.md": 1 };
  for (const [f, count] of Object.entries(fetchCount)) {
    const text = await read(f), present = text.split(`「${name}」を押`).length - 1;
    if (present !== count) failures.push(`${f} に「${name}」が ${present} か所（${count} か所のはず）`);
    if (text.includes(`「${entry}」を押`)) failures.push(`${f} が、「${entry}」を押すと送るように言っている`);
  }
  const path = (await read("public/take.html")).split(`「${entry}」の「${name}」`).length - 1;
  if (path !== 2) failures.push(`/take に、入口からの道が ${path} か所（2 か所のはず）`);
  // 「5 分だけ」は、サーバの既定とも、本番の設定（既定に勝つ。書いていなければ既定のまま）とも同じ
  const defaults = /ttlSec:\s*(\d+)/.exec((await read("server/handoff.js")).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1"))?.[1], isAbout = loaded("handoffCodeHelp").toString();
  const production = /^\s*"HANDOFF_TTL_SEC":\s*"?([^",\s]*)/m.exec(await read("wrangler.jsonc"))?.[1] ?? defaults;
  for (const [original, seconds] of [["server/handoff.js の既定", defaults], ["wrangler.jsonc の HANDOFF_TTL_SEC", production]])
    if (/(\d+) 分だけ/.exec(isAbout)?.[1] !== String(Number(seconds) / 60)) failures.push(`使える時間が、${original}（${seconds} 秒）と合わない`);
  failures.length ? bad(`別の端末へ渡すボタンの名前がそろっていない: ${failures.join(" ／ ")}`)
    : ok(`別の端末へ渡すボタンの名前は、案内している所でも同じ字（${name}）`);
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

// ── 版の数字は、public/about.html の 1 か所だけか ──────────
// 版を名乗るのは画面の /about だけ。README と SPEC には書かない（2026-12-30。Owner 判断）。
//   書くと、版を上げるたびに直すことになり、直し忘れた所が古いまま配られる。
//   出したあとの版の印も、about.html の数字から打つ（check.yml。deliver.mjs が見る）。
// 段の名前（α / β / 正式版 / プロトタイプ）は、どこでも使わない（2026-09-01）。「作りかけ」は、答えの信用を下げる。
{
  const read = async (f) => (await readFile(join(ROOT, f), "utf8")).replace(HTML_COMMENT, " ");
  const version = (text) => text.match(/v\d+\.\d+\.\d+/g) ?? [];
  // 「β 版は降ろした」のような、もう無いと言う文は名乗りではない。段落で切ってから、文で切って見る。
  const goneAlready = /降ろ|運んでいない|やめ|使わない|言わない|書かない|残っていない|消し|外し|前は|だった/;
  const level = (text) => text.split(/\n\s*\n/).flatMap((b) => b.replace(/\n/g, " ").split("。")).filter((sentence) => !goneAlready.test(sentence))
    .flatMap((sentence) => sentence.match(/プロトタイプ|[αβ] ?版|正式版|(?<![A-Za-zα-ωΑ-Ω])β(?![A-Za-zα-ωΑ-Ω])/g) ?? []);
  const failures = [];
  const screen = await read("public/about.html"), pageVersion = version(screen);
  if (pageVersion.length !== 1) failures.push(`public/about.html の版が ${pageVersion.length} か所（1 か所のはず）`);
  for (const f of ["README.md", "docs/SPEC.md"]) {
    const present = version(await read(f));
    if (present.length) failures.push(`${f} に版が書いてある: ${present.join("・")}（版は public/about.html にだけ書く）`);
  }
  for (const f of ["public/about.html", "README.md", "docs/SPEC.md"]) {
    const present = level(await read(f));
    if (present.length) failures.push(`${f} が段の名前を名乗っている: ${present.join("・")}`);
  }
  failures.length ? bad(`版の名乗り: ${failures.join(" ／ ")}`)
    : ok(`版を名乗るのは public/about.html の 1 か所だけ（${pageVersion[0]}）。README と SPEC には無い`);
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
  const reachableUrls = ["国土地理院", "J-SHIS", "重ねるハザードマップ"]
    .filter((x) => !rd.split("\n").some((l) => l.startsWith("- **") && l.includes(x) && /とき$/.test(l)));
  reachableUrls.length ? bad(`README が、⚠ 見ている場所の届く先を書いていない: ${reachableUrls.join("、")}`)
    : ok("README が、⚠ 見ている場所の届く先（国土地理院・J-SHIS・重ねるハザードマップ）を書いている");
}

// ── IP から作った値を、⚠ SECURITY.md と SPEC も黙っていないか ──────────
// ⚠ **`server/handoff.js` は、⚠ 試した回数を数えるために、⚠ 接続元 IP から作った値を D1 に置く。**
//   ⚠ **「IP を保存しない」とだけ書くと、⚠ 読む人は何も置いていないと思う。**
// ⚠ **コードが置かなくなったら、⚠ この検査も直す**（⚠ 片方だけ古くしない）。
{
  head("IP から作った値を置いていることを、文書が言っている");
  const put = /cf-connecting-ip/.test((await readFile(join(ROOT, "server/handoff.js"), "utf8")).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1"));
  if (!put) bad("server/handoff.js が接続元を読んでいない（⚠ 文書とこの検査を直す）");
  // ⚠ **置くことは、⚠ 言い回しが文書ごとに違う**ので、⚠ 1 つずつ持つ（⚠ 「SHA-256」の字が在るだけでは足りない）。
  for (const [f, mustPlace] of [
    ["SECURITY.md", /接続元IPと時刻から作った値（SHA-256）を、回数と一緒にD1に置く。/],
    ["docs/SPEC.md", /置くもの:`SHA-256\(接続元IP＋窓の開始時刻\)`・回数・窓が終わる時刻（D1の`handoff_attempt`）/],
  ]) {
    const text = (await readFile(join(ROOT, f), "utf8")).replace(/[⚠*\s]/g, "");
    const failures = [
      [mustPlace, "何から作った値を置くか"],
      [/元のIPを割り出せないとは言えない/, "割り出せないとは言えないこと"],
      [/いつまでに消えるかは(約束できない|言えない)/, "いつ消えるか"],
    ].filter(([re]) => !re.test(text)).map(([, n]) => n);
    if (/IPアドレスを保存せず|識別子も使わない|Refererも止めてある|表は1つだけ/.test(text)) failures.push("⚠ 古い言い切りが残っている");
    if (f === "SECURITY.md" && text.includes("`/t`")) failures.push("⚠ 廃止した /t が残っている");
    failures.length ? bad(`${f}: ${failures.join("、")}`) : ok(`${f} が、⚠ IP から作った値と、⚠ 言えないことを書いている`);
  }
}

// ── 計測に何を付け、何を付けないかを、⚠ SECURITY.md と SPEC が言っているか ──────────
// ⚠ **「Cookie は使わない」「Referer を送らない」だけだと、⚠ 計測に何も付いていないと読める**
//   （2026-12-22。hidetzu/konjaku#562 のレビュー）。⚠ 付けるもの（訪問の印）と、⚠ 付けないもの（Referer）を 1 対で見る。
// ⚠ **動きは `public/source/measure/measure-send.js` と `test/check/safety.mjs` が見ている。**⚠ ここは文書が黙っていないかだけ。
{
  head("計測に付けるもの・付けないものを、文書が言っている");
  for (const [f, message, caseName] of [
    ["SECURITY.md", /計測には、端末の中で作った訪問の印を付ける（日が変わると別の印になる）/, "計測に訪問の印を付けること"],
    ["docs/SPEC.md", /計測の要求にはRefererを付けない/, "計測の要求に Referer を付けないこと"],
  ]) {
    const text = (await readFile(join(ROOT, f), "utf8")).replace(/[⚠*\s]/g, "");
    message.test(text) ? ok(`${f} が、⚠ ${caseName}を書いている`) : bad(`${f}: ${caseName}が無い`);
  }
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
  const failures = [];
  for (const f of htmlFiles) {
    // ⚠ **コメントを先に落とす**（⚠ 説明に書いた字を、⚠ 検査が拾わないため。`CLAUDE.md` §5）
    const s = src[f].replace(HTML_COMMENT, " ");
    const m = s.match(/<html\b([^>]*)>/);
    if (!m) { failures.push(`${f}: <html> を書いていない（⚠ 名乗る場所が無い）`); continue; }
    const lang = m[1].match(/\blang="([^"]*)"/)?.[1];
    if (lang !== "ja") failures.push(`${f}: lang が ${JSON.stringify(lang ?? null)}`);
  }
  if (!htmlFiles.length) failures.push("HTML が 1 つも無い（⚠ この検査が何も見ていない）");
  failures.length ? bad(failures.join(" ／ "))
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
  const limit = 1024;
  const failures = [];
  const leftovers = [];
  for (const f of htmlFiles) {
    // ⚠ **バイトで測る**（⚠ 字数ではない。⚠ 日本語は 1 字 3 バイト）。
    //   ⚠ **コメントを落とさない。**⚠ **落とすと、⚠ 実際に配るバイト数より短く見える。**
    const b = Buffer.from(src[f], "utf8");
    const i = b.indexOf(Buffer.from("<meta charset", "utf8"));
    if (i < 0) { failures.push(`${f}: <meta charset> が無い`); continue; }
    if (i >= limit) failures.push(`${f}: <meta charset> が ${i} バイト目（⚠ ${limit} を超えると文字化けする）`);
    leftovers.push({ f, leftovers: limit - i });
  }
  if (!htmlFiles.length) failures.push("HTML が 1 つも無い（⚠ この検査が何も見ていない）");
  const narrowest = leftovers.sort((a, b) => a.leftovers - b.leftovers)[0];
  failures.length ? bad(failures.join(" ／ "))
              : ok(`<meta charset> は ${htmlFiles.length} 画面すべてで 先頭 ${limit} バイトの中`
                 + `（⚠ 余りが最も少ないのは ${narrowest.f} の ${narrowest.leftovers} バイト）`);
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
  const failures = [];
  const sourceOfTruth = new Map();
  for (const f of htmlFiles) {
    const s = src[f].replace(HTML_COMMENT, " ");
    const c = s.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
    if (!c) continue;
    sourceOfTruth.set(f, c);
    const og = s.match(/og:url"\s+content="([^"]+)"/)?.[1];
    if (c !== og) failures.push(`${f}: 索引の正本と og:url が割れている（${c} ／ ${og}）`);
  }
  for (const f of ["deep.html", "saved.html", "take.html"])
    if (sourceOfTruth.has(f)) failures.push(`${f} に索引の正本を置いている（⚠ 場所や控えが無いと成立しない画面）`);

  const sm = (await readFile(join(PUB, "sitemap.xml"), "utf8").catch(() => "")).replace(HTML_COMMENT, " ");
  if (!sm) failures.push("public/sitemap.xml を読めない");
  const A = [...sourceOfTruth.values()].sort();
  const B = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  if (!A.length) failures.push("索引の正本を持つ画面が 1 つも無い（⚠ この検査が何も見ていない）");
  if (A.join("\n") !== B.join("\n")) {
    const difference = A.filter((x) => !B.includes(x)).map((x) => `sitemap に無い: ${x}`)
      .concat(B.filter((x) => !A.includes(x)).map((x) => `正本の無い画面を載せている: ${x}`));
    failures.push(`索引の正本と sitemap の顔ぶれが違う（正本 ${A.length} ／ sitemap ${B.length}）: ${difference.join(" ／ ") || "並びだけ違う"}`);
  }

  failures.length
    ? bad(failures.join(" ／ "))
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
  const failures = [];
  const r = await readFile(join(PUB, "robots.txt"), "utf8").catch(() => null);
  if (!r) failures.push("public/robots.txt が無い（⚠ 置くと決めた）");
  else {
    // ⚠ **コメントを先に落とす**（⚠ 説明に書いた字を、⚠ 検査が拾わないため。`CLAUDE.md` §5）
    const realFile = r.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    // ⚠ **検索を塞いでいないこと**（⚠ 塞ぐと sitemap 以前の問題になる）
    if (!/^Allow:\s*\/\s*$/m.test(realFile)) failures.push("robots.txt が検索に開いていない（⚠ Allow: / が無い）");
    if (/^Disallow:\s*\/\s*$/m.test(realFile.split(/^User-agent:\s*\*/m)[1]?.split(/^User-agent:/m)[0] ?? ""))
      failures.push("robots.txt が、⚠ すべてを塞いでいる（⚠ User-agent: * に Disallow: /）");
    // ⚠ **AI の学習を拒んでいること**（⚠ 2026-09-30 まで配信の側が返していた意思）
    if (!/ai-train\s*=\s*no/.test(realFile)) failures.push("robots.txt が AI 学習の拒否を言っていない（⚠ Content-Signal）");
    const rejection = [...realFile.matchAll(/^User-agent:\s*([^\s*]+)\s*$/gm)].map((m) => m[1]);
    if (rejection.length < 3) failures.push(`AI 学習の相手を名指ししていない（⚠ ${rejection.length} 件）`);
    // ⚠ **sitemap の在りかを知らせること。**⚠ **URL が canonical 側と食い違わないこと。**
    const sm = realFile.match(/^Sitemap:\s*(\S+)\s*$/m)?.[1];
    if (!sm) failures.push("robots.txt が sitemap の在りかを知らせていない");
    else if (sm !== `${SITE}/sitemap.xml`)
      failures.push(`robots.txt の Sitemap が、⚠ 配信している場所と違う: ${sm}`);
  }
  failures.length ? bad(failures.join(" ／ "))
              : ok("robots.txt は、⚠ 検索に開き・⚠ AI 学習を拒み・⚠ sitemap の在りかを知らせる");
}

// 2 つ以上の画面が使う字は、answer.js の 1 か所。ほかの JS に同じ字を書くと、片方だけ直って言い方が割れる。
//   あわせて、「無い」と「読めなかった」が同じ字にならないことを見る（掟 §1）。
{
  const failures = [], { KonjakuAnswer: A, KonjakuWords: W, KonjakuJa } = loadScript(["text/words.js", "text/answer.js", "text/ja.js"]);
  const bothUnread = KonjakuJa.MESSAGES["gap.bothUnread"];   // 地形分類も、明治期の地図も
  const screenFiles = listPublic(/\.js$/, ["text/answer.js"]);
  const texts = [bothUnread, A.MAP.tryLater, A.MAP.noLandClass, A.MAP.monumentsUnreadable, A.WHERE.map, A.SAVE.cannotSave, A.SAVE.cannotRemember,
    A.SAVE.asIs, A.COPY.done, A.COPY.failed, A.MONUMENT.credit, A.MONUMENT.builtYear(""), "この地点の記録ではありません", "いつ陸になったかは、この資料では分かりません", A.humanMadeLabel()];
  if (texts.some((t) => typeof t !== "string" || t.length < 5)) failures.push(`字を読めていない: ${JSON.stringify(texts)}`);
  else for (const f of screenFiles) {
    const body = (await readFile(join(PUB, f), "utf8")).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, " ");
    // 見出しの字は text/ja.js が持つ。noLandClass は、「成り立ち」がまだ answer.js から引くので、両方に在る
    const moved = f === "text/ja.js" ? [bothUnread, A.MAP.noLandClass] : [];
    for (const t of moved) if (!body.includes(`"${t}"`)) failures.push(`${f} に「${t}」が無い（answer.js の字と違うか、見出しが引けない）`);
    for (const t of texts) if (!moved.includes(t) && body.includes(t.trim().replace(/ +年$/, ""))) failures.push(`${f} に直に書いてある: 「${t}」`);
  }
  for (const [absent, hasFailed] of [[A.MAP.noLandClass, bothUnread], [A.MAP.noLandClass, A.landformUnread(false)], [A.MAP.nothingNearby, A.MAP.monumentsUnreadable], [A.GROUND.absent.soil, A.GROUND.failed.soil],
    [A.meijiNone("absent"), A.meijiNone("unreachable")], [W.photo({ remaining: 0, failedCount: 0 }).heading, W.photo({ failedCount: null }).heading]])
    if (!absent || !hasFailed || absent === hasFailed || /ありません|残っていません|範囲の外/.test(hasFailed)) failures.push(`「無い」と「読めなかった」が混ざっている: 「${absent}」「${hasFailed}」`);
  failures.length ? bad(`画面をまたぐ字が、answer.js の 1 か所に無い: ${failures.join(" ／ ")}`)
              : ok(`画面をまたぐ ${texts.length} の字は answer.js の 1 か所（ほかの JS ${screenFiles.length} 本を見た）。「無い」と「読めなかった」は別の字`);
}

// 空中写真が残っているかを言う字は、words.js の 1 か所。
//   ほかのファイルに直に書くと、画面ごとに言い方が割れる（実際に 3 通りあった）。
{
  const failures = [];
  const { photo, photoRecord } = loadScript("text/words.js").KonjakuWords;
  const cannotDetermine = "うまく読み込めませんでした";
  const absent = "この場所には、昔の空中写真が残っていません", hasFailed = `昔の空中写真を、${cannotDetermine}`;
  for (const [provide, heading, others = ""] of [
    [{ remaining: 7, failedCount: 0, meiji: true }, "明治期の地図と、7 年代の空中写真が残っています"],
    [{ remaining: 7, failedCount: 0, meiji: false }, "7 年代の空中写真が残っています"],
    [{ remaining: 5, failedCount: 2, meiji: true }, `明治期の地図と、5 年代の空中写真が残っています。ほかの 2 年代は、${cannotDetermine}`, "ほかの 2 年代は、うまく読み込めませんでした"],
    [{ remaining: 5, failedCount: 2 }, `5 年代の空中写真が残っています。ほかの 2 年代は、${cannotDetermine}`, "ほかの 2 年代は、うまく読み込めませんでした"],
    // 1 つも残っていないと言えるのは、全部を確かめたときだけ。明治期の地図の有無では変わらない
    ...[true, false].flatMap((meiji) => [
      [{ remaining: 0, failedCount: 0, meiji }, absent], [{ remaining: 0, failedCount: 1, meiji }, hasFailed],
      [{ remaining: 0, failedCount: 7, meiji }, hasFailed], [{ remaining: 0, failedCount: null, meiji }, hasFailed]]),
    [{}, hasFailed],
  ]) {
    const r = photo(provide);
    if (r.heading !== heading || r.others !== others) failures.push(`${JSON.stringify(provide)} → ${JSON.stringify(r)}`);
  }
  for (const [provide, text] of [
    [{ remaining: 5, failedCount: 2, all: 7 }, "5 年代が残っていました（5 年代を確かめました）／ほかの 2 年代は、うまく読み込めませんでした"],
    [{ remaining: 0, failedCount: 0, all: 7 }, "0 年代が残っていました（7 年代を確かめました）"],
    [{ remaining: 0, failedCount: 7, all: 7 }, cannotDetermine],
  ]) if (photoRecord(provide).join("／") !== text) failures.push(`記録 ${JSON.stringify(provide)} → ${photoRecord(provide).join("／")}`);

  const hardcoded = [
    /空中写真[をはが、]*[^"'`<\n]{0,12}(読み込め|読め|残ってい)(ません|ない|ます)/,   // 残っている・いない・読めない
    /年代分?[はが、]*[^"'`<\n]{0,8}(読み込めません|残っていま)/,
    /(昔の|過去の)空中写真[をがは]/,
    /残っているかどうかは/,
  ];
  let seen = 0;
  for (const f of await readdir(PUB, { recursive: true })) {
    if (!/\.(js|html)$/.test(f) || /^(vendor|data)\//.test(f) || f === "text/words.js") continue;
    seen++;
    const text = (await readFile(join(PUB, f), "utf8")).replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, " ");
    for (const re of hardcoded) { const m = text.match(re); if (m) failures.push(`${f} に直に書いてある: 「${m[0]}」`); }
  }
  for (const [f, apiName] of [["pages/top.js", "photo"], ["pages/deep.js", "photo"], ["pages/deep.js", "photoRecord"], ["source/verify.js", "photo"], ["source/verify.js", "partialPhotos"]])
    if (!(await readFile(join(PUB, f), "utf8")).includes(`KonjakuWords.${apiName}(`)) failures.push(`${f} が words.js の ${apiName} を使っていない`);
  if (seen < 20) failures.push(`${seen} 個しか見ていない（この検査が何も見ていない）`);
  failures.length ? bad(`空中写真の字が、words.js の 1 か所に無い・形が違う: ${failures.join(" ／ ")}`)
              : ok(`空中写真が残っているかを言う字は、words.js の 1 か所（ほかの ${seen} 個には無い）`);
}
