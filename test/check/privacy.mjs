// 静的検査 — /privacy の文が、作りと合っているか
//
// 文と作りの、片方だけを変えると落ちるようにする。
//   何を記録するか・共有・期限は、ここで見る。
//   場所がだれに伝わるかは、画面が実際に話す相手と突き合わせる（test/render/privacy.mjs）。
// 節の数や、並びは固定しない。見るのは、1 つの文が、その約束を言っているか。

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ROOT, ok, bad, head, HTML_COMMENT, LINE_COMMENT, BLOCK_COMMENT } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";

head("/privacy の文と、作り");

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const H = read("public/privacy.html").replace(HTML_COMMENT, " ");
const content = H.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? "";
const textOf = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
const sections = [...content.matchAll(/<section[^>]*>([\s\S]*?)<\/section>/g)].map(([, h]) => ({
  query: textOf(h.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ""),
  beginning: h.match(/<\/h2>\s*<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "",
  sentence: textOf(h.replace(/<\/(h2|li|p)>/g, "。")).split("。").filter(Boolean),
}));
const section = (mark) => sections.find((s) => mark.test(s.query)) ?? { query: "", beginning: "", sentence: [] };
const say = (s, ...mark) => s.sentence.some((x) => mark.every((r) => r.test(x)));
const reportText = (missing, isGood) => missing.length ? bad(`/privacy: ${missing.join(" ／ ")}`) : ok(isGood);

// ---- 形 ----
{
  const failures = [], all = textOf(content);
  if (sections.length < 2) failures.push("節を読めない（この検査が何も見ていない）");
  for (const s of sections) {
    if (!s.query.endsWith("？")) failures.push(`見出しが問いでない: ${s.query}`);
    if (!/^\s*<b>[^<]+<\/b>/.test(s.beginning)) failures.push(`答えが先に来ていない: ${s.query}`);
  }
  if (/<details|<nav|about__sum/.test(content)) failures.push("畳んだ所か、目次か、要点の段がある");
  if (!all.includes("ここに書いていないことは、していません")) failures.push("「ここに書いていないことは、していません」が無い");
  // 硬い言い方と、だれのことか分からない言い方を出さない
  for (const word of ["ハッシュ", "保管庫", "削除ジョブ", "Cron", "cron", "当社", "本規約", "甲", "乙", "配信元"])
    if (all.includes(word)) failures.push(`硬いか、だれのことか分からない語: ${word}`);
  // 言い切れないことを、言い切らない（消えること、IP アドレスを割り出せないこと、押さなければ場所を送らないこと）
  for (const falsehood of [/分で消えます/, /自動で(削除|消え)/, /確実に削除/, /期限を過ぎると消えます/, /すぐ消します/, /割り出せません/,
    /元の合言葉は[^。]*分かりません/, /返信のためだけ/])
    if (falsehood.test(all)) failures.push(`言い切っている: ${all.match(falsehood)[0]}`);
  for (const sentence of sections.flatMap((s) => s.sentence))
    if (/保存した場所/.test(sentence) && /送りません|送らない|だけ.*送り|送るのは.*だけ/.test(sentence) || /サーバには送りません/.test(sentence))
      failures.push(`保存した場所を送らない、と言い切っている（1 件を開くと、場所が Cloudflare に届く）: ${sentence}`);
  const count = new Map();
  for (const sentence of sections.flatMap((s) => s.sentence)) if (sentence.length >= 12) count.set(sentence, (count.get(sentence) ?? 0) + 1);
  for (const [sentence, n] of count) if (n > 1) failures.push(`同じ文が ${n} 回ある: ${sentence}`);
  reportText(failures, `/privacy は、問い ${sections.length} つに、答えを先に書いている`);
}

// ---- 記録 ----
//   実際に送る・受け取る項目を、動かして集める。文に並べた項目と、過不足なく合うこと。
{
  const failures = [], sentence = section(/記録/);
  const M = loadScript("infra/measure/measure.js", { URL, crypto }).KonjakuMeasure, EV = await import(join(ROOT, "server/events.js"));
  const itemNames = new Set(), dateString = [];
  const accept = async (body) => {
    const sentText = JSON.stringify(body);
    let row = null;
    await EV.route(new Request("https://a.example/api/events", { method: "POST", body: sentText,
      headers: { Origin: "https://a.example", "Content-Length": String(new TextEncoder().encode(sentText).length) } }),
    { DB: { prepare: (sql) => ({ bind: (...value) => ({ run: async () => {
      const listItems = sql.match(/\(([^)]*)\)\s*VALUES/)[1].split(",").map((x) => x.trim());
      row = Object.fromEntries(listItems.map((c, i) => [c, value[i]]));
    } }) }) } });
    return row;
  };
  const open = (o) => { for (const [k, v] of Object.entries(o ?? {})) {
    if (v === null) continue;
    if (k === "event_type") itemNames.add(`出来事 ${v}`);
    else if (k === "metadata") for (const m of Object.keys(typeof v === "string" ? JSON.parse(v) : v)) itemNames.add(m);
    else itemNames.add(k);
  } };
  for (const event of M.EVENTS) for (const suffix of [{ page: "map" }, { border: "ok" }]) {
    // 場所と言葉を渡しても、送る本文に入らないこと（入れば、下の表に無い項目として落ちる）
    const b = M.body({ event, visitId: "a", referralSource: "direct", entry: "map", ...suffix, lat: 35.1, lon: 139.1, name: "町", q: "言葉" });
    open(b);
    const row = await accept({ ...b, lat: 35.1, lon: 139.1, name: "町", q: "言葉", user_agent: "x" });
    open(row); if (row) dateString.push(row.created_at);
  }
  // 送る・受け取る項目 → 文に並べた言い方
  const table = {
    created_at: /^日付$/, referrer: /^どのサイトから来たか$/, page: /^開いた画面$/, "出来事 page_load": /^開いた画面$/,
    "出来事 map_opened": /^場所を調べたこと/, entry_point: /選び方$/,
    "出来事 save_place": /「保存」.*押したこと$/, "出来事 shared": /「この場所を共有」.*押したこと$/,
    border: /^土地の境目を出せたか$/, "出来事 border_judged": /^土地の境目を出せたか$/,
  };
  const items = sentence.sentence.find((x) => /を記録し/.test(x))?.match(/(?:ために、)?(.*?)を記録し/)?.[1]
    .replace(/^.*ために、/, "").split("、") ?? [];
  if (itemNames.size < 8 || items.length < 3) failures.push(`項目を集められない（${itemNames.size}・${items.length}。この検査が何も見ていない）`);
  for (const k of itemNames) {
    if (k === "session_id") continue;   // 目印。下で見る
    if (!table[k]) failures.push(`文に無いものを記録している: ${k}`);
    else if (!items.some((x) => table[k].test(x))) failures.push(`記録しているのに、文に無い: ${k}`);
  }
  for (const x of items) if (![...itemNames].some((k) => table[k]?.test(x))) failures.push(`文に在るのに、記録していない: ${x}`);
  if (!dateString.length || dateString.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d))) failures.push(`日付のほかに、時刻も残している: ${dateString[0]}`);
  if (!say(sentence, /調べた場所/, /検索した言葉/, /入れません/)) failures.push("場所と言葉を記録に入れないと、言っていない");
  const sendingText = read("public/index.html").match(/id="shareText">([^<]+)</)?.[1];
  if (!items.some((x) => x.includes(`「${sendingText}」`))) failures.push(`共有のボタンの字が違う（画面は「${sendingText}」）`);

  // 目印: 端末に置き、記録と一緒に送り、毎日変わる
  const shelf = new Map(), storage = { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => shelf.set(k, v) };
  const day = 86400000, mark = [0, 1000, day].map((t) => M.visit(storage, { now: 1.8e12 + t }).id);
  const everyDay = mark[0] === mark[1] && mark[1] !== mark[2];
  if (!itemNames.has("session_id") || shelf.size !== 1 || !say(sentence, /端末に目印を置き/, /記録と一緒に送ります/)) failures.push("目印を端末に置いて送ることが、文と合わない");
  if (!everyDay || !say(sentence, /^目印は毎日変わります$/)) failures.push("目印が毎日変わることが、文と合わない");

  // 期限: 文に書いた月の数のとおりに、1 時間ごとの掃除が消すこと
  //   作りの字ではなく、本物の server/worker.js を手元の SQLite で動かして、残った日を見る。境の日は、文の数から別に数える。
  const monthCounts = sentence.sentence.map((x) => x.match(/^記録は、(\d+)か月を過ぎたものから消します$/)?.[1]).filter(Boolean).map(Number);
  if (monthCounts.length !== 1) failures.push("記録を何か月で消すかを、1 回だけ言っていない");
  else {
    const monthIndex = 2028 * 12 + 5 - monthCounts[0], boundary = `${Math.floor(monthIndex / 12)}-${String(monthIndex % 12 + 1).padStart(2, "0")}`;
    const table = new DatabaseSync(":memory:"), originalNow = Date.now;
    for (const f of ["0002_handoff.sql", "0003_events.sql"]) table.exec(read(`migrations/${f}`));
    for (const d of [`${boundary}-14`, `${boundary}-15`, "2028-06-15"]) table.prepare("INSERT INTO events_simple (created_at, event_type) VALUES (?, 'page_load')").run(d);
    const DB = { prepare: (sql) => ({ bind: (...value) => ({ run: async () => ({ meta: { changes: Number(table.prepare(sql).run(...value).changes) } }) }) }) };
    Date.now = () => Date.parse("2028-06-15T00:00:00+09:00");
    try { await (await import(join(ROOT, "server/worker.js"))).default.scheduled({}, { DB }); } finally { Date.now = originalNow; }
    const rest = table.prepare("SELECT created_at AS d FROM events_simple ORDER BY d").all().map((x) => x.d).join("・");
    if (rest !== `${boundary}-15・2028-06-15`) failures.push(`記録を残す期限が、文（${monthCounts[0]} か月）と合わない（2028-06-15 に残ったのは ${rest || "無し"}）`);
  }
  if (!say(sentence, /消せないと/, /長く残ります/)) failures.push("消すのに失敗すると、記録が残ることを言っていない");
  if (/期限を決めず|無期限|ずっと残/.test(sentence.sentence.join("。"))) failures.push("記録を消すのに、期限なしで残すとも言っている");

  if (!say(sentence, /Cloudflare/, /見られたページ/, /国/, /ブラウザや端末の種類/, /表示の速さ/, /集計しています/)) failures.push("Cloudflare の集計を言っていない");
  if (!say(sentence, /広告/, /ほかのサイトでの動き/, /していません/)) failures.push("広告と、ほかのサイトでの動きのことを言っていない");
  reportText(failures, `/privacy の記録の文は、実際に記録する ${itemNames.size} 項目と、過不足なく合う`);
}

// ---- 保存・共有・メール ----
{
  const failures = [], save = section(/保存した場所は/), share = section(/共有/), mail = section(/メール/), exists = (s, caseName, ...mark) => say(s, ...mark) || failures.push(`${caseName}を言っていない`);
  exists(save, "端末の中に在ること", /スマホやPCの中/);
  exists(save, "押さないかぎり送らないこと", /「合言葉で共有」を押さないかぎり/, /一覧/, /サーバに送ることはありません/);
  exists(save, "ブラウザのデータと一緒に消えること", /ブラウザのデータを消すと/, /消えます/);
  exists(save, "最後に見ていた場所と、調べた結果と、明るさも、端末に残すこと", /最後に見ていた場所と調べた結果、選んだ明るさも/, /端末に残します/);
  exists(share, "全部を送ることと、一緒に送る物", /保存した場所を全部/, /町の名前、土地の区分、保存した時刻と一緒に/, /サーバに送ります/);
  exists(share, "期限のあとにすぐ消えるとは限らないこと", /期限が過ぎても/, /すぐに消えるとは限りません/);
  exists(share, "試した回数と、IP アドレスから作った値を残すこと", /試した回数/, /IPアドレスから作った値/, /残します/);
  exists(share, "その値を、ふだんはいつ消すか", /この値は/, /ふだんは1時間ほどで消します/);
  exists(share, "消すのに失敗すると、残ること", /消すのに失敗すると/, /もっと残ることがあります/);
  exists(mail, "何に使うか", /お返事と、不具合を直すためだけ/);
  exists(mail, "ほかの目的で渡さないこと", /ほかの目的で/, /渡すことはありません/);
  exists(mail, "消してほしいときの頼み先", /消してほしいときは/, /同じアドレス/);
  exists(mail, "受け取りに Cloudflare を使うこと", /メールの受け取りには/, /Cloudflare/);
  if (!/改定日：\d{4}年\d{1,2}月\d{1,2}日/.test(textOf(content))) failures.push("改定日が無い");
  if (!/href="mailto:contact@konjaku\.hidetzu\.work/.test(H)) failures.push("メールの宛先へ行けない");
  reportText(failures, "/privacy は、保存・共有・メールの約束を言っている");
}

// ---- 端末に残す物と、外へ頼む物 ----
//   下の 3 つの表（残す口・頼む口・相手）を変えるときは、/privacy の文も直す。
const SAME_TIME = "この表を変えるときは、/privacy の文も直す。";
const stripComments = (f) => read(`public/${f}`).replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
const shipped = readdirSync(join(ROOT, "public"), { recursive: true }).map(String).filter((f) => /\.(js|html|css)$/.test(f)).map((f) => [f, stripComments(f)]);
// 表と、いま在る物の違い。どのファイルが、いくつのはずで、いくつ在るか
const differ = (table, found) => [...new Set([...Object.keys(table), ...Object.keys(found)])].sort().filter((k) => table[k] !== found[k])
  .map((k) => `${k} は、表では ${table[k] ?? 0}、実際は ${found[k] ?? 0}`);

//   残す口を、コードから数える。増えたら、文を直してから、ここに足す。
//   received-memory.js の 1 つは、受け取った件数。一覧がすぐ読んで消すので、残る物ではない。
//   タブの控えは、いま 2 か所。地形と明治期は新しいほう、標高と写真と一帯の割合は前のほう。残す物は同じ（場所ごとの読んだ結果。このタブだけ）。
//   使われ方の印を置く口は、いまの画面の物と、つなぐ前の新しい部品の 2 つ。置く物は同じ。つないだら、前のほうを消す。
//   何が残るかは、計算の検査が、全部の口を動かして見る。
{
  const failures = [], found = {}, keepingApi = { "infra/land.js": 1, "infra/measure/measure.js": 1, "infra/place/place-memory.js": 1, "infra/saved/received-memory.js": 1, "infra/saved/saved-places.js": 1, "infra/tab-cache.js": 1, "infra/usage/usage-sender.js": 1, "pages/theme.js": 1 };
  for (const [f, text] of shipped) {
    const count = text.match(/\bsetItem\(/g)?.length ?? 0;
    if (count) found[f] = count;
    const others = text.match(/document\.cookie|cookieStore|indexedDB|caches\.open|cache\.put|serviceWorker\.register|navigator\.storage|(?:local|session)Storage(?:\.(?!getItem|setItem|removeItem)\w+|\[[^\]]*\])\s*=[^=]/);
    if (others) failures.push(`${f} が、文に無い置き方で端末に残している: ${others[0]}`);
  }
  const wrong = differ(keepingApi, found);
  if (wrong.length) failures.push(`端末に残す口が違う: ${wrong.join("、")}。${SAME_TIME}`);
  reportText(failures, `/privacy の言う物のほかに、端末に残す口は無い（${shipped.length} ファイル）`);
}

//   頼む口（通信する書き方）を数える。自分のサイトへの物も入る。1 つのファイルの中で相手だけを替えた形は、下の相手の表が見る。
//   HTML の img などは、自分のサイトの物（「./」や「/」で始まる）を数えない。
{
  const failures = [], found = {}, sendingApi = {
    "deep.html": 2, "index.html": 2, "saved.html": 2, "take.html": 2,   // 部品を頼み直す所。相手は、そのページに書いてある自分の部品
    "infra/measure/measure-send.js": 1, "infra/usage/usage-sender.js": 2, "infra/saved/handoff-api.js": 2, "infra/static-json.js": 4, "pages/read-wide.js": 1, "map/near-late.js": 1,   // 自分のサイト
    "infra/outside-reader.js": 2, "infra/verify.js": 4, "map/basemap-vector.js": 1, "map/basemap.js": 2, "pages/deep.js": 1,   // 国土地理院と防災科学技術研究所
    "vendor/vector-tile-reader.js": 6,   // 借りた部品。いまの使い方では、ここから頼まない
  };
  const EXIT = new RegExp([
    /\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket|WebSocketStream|WebTransport|EventSource|RTCPeerConnection|Image|Audio|Worker|SharedWorker|FontFace|importScripts)\b/,
    /\bimport\(|\.src(?:set)?\b|setAttribute(?:NS)?\([^)]*["'`](?:src|srcset)["'`]|createElement\(\s*["'`](?:img|iframe|form|script|link|video|audio|object|embed)\b/,
    /<(?:img|iframe|video|audio|object|embed|source|script|form)\b[^>]*?\s(?:src|srcset|data|action)\s*=(?!\s*["']?\.{0,2}\/(?!\/))/,
    /\burl\(\s*["']?(?:\$|https?:|\/\/)|@import(?!\s+(?:url\(\s*)?["']?\.{0,2}\/(?!\/))/,
  ].map((r) => r.source).join("|"), "g");
  for (const [f, text] of shipped) { const count = text.match(EXIT)?.length ?? 0; if (count) found[f] = count; }
  const wrong = differ(sendingApi, found);
  if (wrong.length) failures.push(`外へ頼む口が違う: ${wrong.join("、")}。${SAME_TIME}`);
  reportText(failures, `外へ頼む口は、表に在る ${Object.keys(sendingApi).length} ファイルだけ`);
}

//   相手の住所は、決めたファイルにだけ書く。頼む相手（場所を渡す）と、押すと開くだけの相手を分ける。開くだけの相手へ、場所を送らない。
//   応答の字を描く相手を足すときは、esc() を通すか textContent で描く。
//   見えないのは、字をつなげて作った住所。
{
  const failures = [], found = {}, asked = {
    "cyberjapandata.gsi.go.jp": ["infra/gsi-tiles.js", "map/basemap-vector.js"],   // 地図と写真
    "maps.gsi.go.jp": ["infra/land/gsi-landform.js"],                            // 地形の区分
    "msearch.gsi.go.jp": ["infra/place/gsi-address-search.js"],                  // 住所の検索
    "mreversegeocoder.gsi.go.jp": ["infra/place/gsi-place-name.js"],             // 町の名前
    "www.j-shis.bosai.go.jp": ["infra/land/ground.js"],                          // 地盤と揺れ
  }, opened = {
    "maps.gsi.go.jp": ["about.html", "index.html", "pages/deep.js"],             // 出典
    "www.j-shis.bosai.go.jp": ["about.html"],                                    // 出典
    "disaportal.gsi.go.jp": ["text/answer.js"],                                  // 重ねるハザードマップ。押すと、場所を渡す
    "konjaku.hidetzu.work": ["about.html", "deep.html", "index.html", "privacy.html", "saved.html", "take.html", "terms.html"],   // 自分
    "github.com": ["vendor/vector-tile-reader.js"],                              // 借りた部品の中の、説明の字
  };
  const table = Object.fromEntries([asked, opened].flatMap((one) => Object.entries(one).flatMap(([host, files]) => files.map((f) => [`${host}（${f}）`, 1]))));
  for (const [f, text] of shipped) for (const [, host] of text.matchAll(/(?:https?:|["'`(=])\/\/([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)/g)) found[`${host}（${f}）`] = 1;
  const wrong = differ(table, found);
  if (wrong.length) failures.push(`相手の住所が違う: ${wrong.join("、")}。${SAME_TIME}`);
  reportText(failures, `公開物が名指ししている外部の相手は、表のとおり（頼む ${Object.keys(asked).length}・開くだけ ${Object.keys(opened).length}）`);
}
