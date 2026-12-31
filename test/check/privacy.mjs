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

const 読む = (f) => readFileSync(join(ROOT, f), "utf8");
const H = 読む("public/privacy.html").replace(HTML_COMMENT, " ");
const 中身 = H.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? "";
const 字 = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
const 節たち = [...中身.matchAll(/<section[^>]*>([\s\S]*?)<\/section>/g)].map(([, h]) => ({
  問い: 字(h.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ""),
  はじめ: h.match(/<\/h2>\s*<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "",
  文: 字(h.replace(/<\/(h2|li|p)>/g, "。")).split("。").filter(Boolean),
}));
const 節 = (印) => 節たち.find((s) => 印.test(s.問い)) ?? { 問い: "", はじめ: "", 文: [] };
const 言う = (s, ...印) => s.文.some((x) => 印.every((r) => r.test(x)));
const 報告 = (欠け, 良い) => 欠け.length ? bad(`/privacy: ${欠け.join(" ／ ")}`) : ok(良い);

// ---- 形 ----
{
  const 欠け = [], 全部 = 字(中身);
  if (節たち.length < 2) 欠け.push("節を読めない（この検査が何も見ていない）");
  for (const s of 節たち) {
    if (!s.問い.endsWith("？")) 欠け.push(`見出しが問いでない: ${s.問い}`);
    if (!/^\s*<b>[^<]+<\/b>/.test(s.はじめ)) 欠け.push(`答えが先に来ていない: ${s.問い}`);
  }
  if (/<details|<nav|about__sum/.test(中身)) 欠け.push("畳んだ所か、目次か、要点の段がある");
  if (!全部.includes("ここに書いていないことは、していません")) 欠け.push("「ここに書いていないことは、していません」が無い");
  // 硬い言い方と、だれのことか分からない言い方を出さない
  for (const 語 of ["ハッシュ", "保管庫", "削除ジョブ", "Cron", "cron", "当社", "本規約", "甲", "乙", "配信元"])
    if (全部.includes(語)) 欠け.push(`硬いか、だれのことか分からない語: ${語}`);
  // 言い切れないことを、言い切らない（消えること、IP アドレスを割り出せないこと、押さなければ場所を送らないこと）
  for (const 嘘 of [/分で消えます/, /自動で(削除|消え)/, /確実に削除/, /期限を過ぎると消えます/, /すぐ消します/, /割り出せません/,
    /元の合言葉は[^。]*分かりません/, /返信のためだけ/])
    if (嘘.test(全部)) 欠け.push(`言い切っている: ${全部.match(嘘)[0]}`);
  for (const 文 of 節たち.flatMap((s) => s.文))
    if (/保存した場所/.test(文) && /送りません|送らない|だけ.*送り|送るのは.*だけ/.test(文) || /サーバには送りません/.test(文))
      欠け.push(`保存した場所を送らない、と言い切っている（1 件を開くと、場所が Cloudflare に届く）: ${文}`);
  const 数 = new Map();
  for (const 文 of 節たち.flatMap((s) => s.文)) if (文.length >= 12) 数.set(文, (数.get(文) ?? 0) + 1);
  for (const [文, n] of 数) if (n > 1) 欠け.push(`同じ文が ${n} 回ある: ${文}`);
  報告(欠け, `/privacy は、問い ${節たち.length} つに、答えを先に書いている`);
}

// ---- 記録 ----
//   実際に送る・受け取る項目を、動かして集める。文に並べた項目と、過不足なく合うこと。
{
  const 欠け = [], 文 = 節(/記録/);
  const M = loadScript("measure.js", { URL, crypto }).KonjakuMeasure, EV = await import(join(ROOT, "events.js"));
  const 項目 = new Set(), 日付 = [];
  const 受ける = async (body) => {
    const 送る字 = JSON.stringify(body);
    let 行 = null;
    await EV.route(new Request("https://a.example/api/events", { method: "POST", body: 送る字,
      headers: { Origin: "https://a.example", "Content-Length": String(new TextEncoder().encode(送る字).length) } }),
    { DB: { prepare: (sql) => ({ bind: (...値) => ({ run: async () => {
      const 列 = sql.match(/\(([^)]*)\)\s*VALUES/)[1].split(",").map((x) => x.trim());
      行 = Object.fromEntries(列.map((c, i) => [c, 値[i]]));
    } }) }) } });
    return 行;
  };
  const 開く = (o) => { for (const [k, v] of Object.entries(o ?? {})) {
    if (v === null) continue;
    if (k === "event_type") 項目.add(`出来事 ${v}`);
    else if (k === "metadata") for (const m of Object.keys(typeof v === "string" ? JSON.parse(v) : v)) 項目.add(m);
    else 項目.add(k);
  } };
  for (const event of M.EVENTS) for (const 添え of [{ page: "map" }, { 境目: "ok" }]) {
    // 場所と言葉を渡しても、送る本文に入らないこと（入れば、下の表に無い項目として落ちる）
    const b = M.本文({ event, 訪問ID: "a", 流入元: "direct", 入口: "map", ...添え, lat: 35.1, lon: 139.1, name: "町", q: "言葉" });
    開く(b);
    const 行 = await 受ける({ ...b, lat: 35.1, lon: 139.1, name: "町", q: "言葉", user_agent: "x" });
    開く(行); if (行) 日付.push(行.created_at);
  }
  // 送る・受け取る項目 → 文に並べた言い方
  const 表 = {
    created_at: /^日付$/, referrer: /^どのサイトから来たか$/, page: /^開いた画面$/, "出来事 page_load": /^開いた画面$/,
    "出来事 map_opened": /^場所を調べたこと/, entry_point: /選び方$/,
    "出来事 save_place": /「保存」.*押したこと$/, "出来事 shared": /「この場所を共有」.*押したこと$/,
    border: /^土地の境目を出せたか$/, "出来事 border_judged": /^土地の境目を出せたか$/,
  };
  const 並び = 文.文.find((x) => /を記録し/.test(x))?.match(/(?:ために、)?(.*?)を記録し/)?.[1]
    .replace(/^.*ために、/, "").split("、") ?? [];
  if (項目.size < 8 || 並び.length < 3) 欠け.push(`項目を集められない（${項目.size}・${並び.length}。この検査が何も見ていない）`);
  for (const k of 項目) {
    if (k === "session_id") continue;   // 目印。下で見る
    if (!表[k]) 欠け.push(`文に無いものを記録している: ${k}`);
    else if (!並び.some((x) => 表[k].test(x))) 欠け.push(`記録しているのに、文に無い: ${k}`);
  }
  for (const x of 並び) if (![...項目].some((k) => 表[k]?.test(x))) 欠け.push(`文に在るのに、記録していない: ${x}`);
  if (!日付.length || 日付.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d))) 欠け.push(`日付のほかに、時刻も残している: ${日付[0]}`);
  if (!言う(文, /調べた場所/, /検索した言葉/, /入れません/)) 欠け.push("場所と言葉を記録に入れないと、言っていない");
  const 送るの字 = 読む("public/index.html").match(/id="shareText">([^<]+)</)?.[1];
  if (!並び.some((x) => x.includes(`「${送るの字}」`))) 欠け.push(`共有のボタンの字が違う（画面は「${送るの字}」）`);

  // 目印: 端末に置き、記録と一緒に送り、毎日変わる
  const 棚 = new Map(), 置き場 = { getItem: (k) => 棚.get(k) ?? null, setItem: (k, v) => 棚.set(k, v) };
  const 日 = 86400000, 印 = [0, 1000, 日].map((t) => M.訪問(置き場, { now: 1.8e12 + t }).id);
  const 毎日 = 印[0] === 印[1] && 印[1] !== 印[2];
  if (!項目.has("session_id") || 棚.size !== 1 || !言う(文, /端末に目印を置き/, /記録と一緒に送ります/)) 欠け.push("目印を端末に置いて送ることが、文と合わない");
  if (!毎日 || !言う(文, /^目印は毎日変わります$/)) 欠け.push("目印が毎日変わることが、文と合わない");

  // 期限: 文に書いた月の数のとおりに、1 時間ごとの掃除が消すこと
  //   作りの字ではなく、本物の worker.js を手元の SQLite で動かして、残った日を見る。境の日は、文の数から別に数える。
  const 月数 = 文.文.map((x) => x.match(/^記録は、(\d+)か月を過ぎたものから消します$/)?.[1]).filter(Boolean).map(Number);
  if (月数.length !== 1) 欠け.push("記録を何か月で消すかを、1 回だけ言っていない");
  else {
    const 月 = 2028 * 12 + 5 - 月数[0], 境 = `${Math.floor(月 / 12)}-${String(月 % 12 + 1).padStart(2, "0")}`;
    const 表 = new DatabaseSync(":memory:"), 元の時計 = Date.now;
    for (const f of ["0002_handoff.sql", "0003_events.sql"]) 表.exec(読む(`migrations/${f}`));
    for (const d of [`${境}-14`, `${境}-15`, "2028-06-15"]) 表.prepare("INSERT INTO events_simple (created_at, event_type) VALUES (?, 'page_load')").run(d);
    const DB = { prepare: (sql) => ({ bind: (...値) => ({ run: async () => ({ meta: { changes: Number(表.prepare(sql).run(...値).changes) } }) }) }) };
    Date.now = () => Date.parse("2028-06-15T00:00:00+09:00");
    try { await (await import(join(ROOT, "worker.js"))).default.scheduled({}, { DB }); } finally { Date.now = 元の時計; }
    const 残り = 表.prepare("SELECT created_at AS d FROM events_simple ORDER BY d").all().map((x) => x.d).join("・");
    if (残り !== `${境}-15・2028-06-15`) 欠け.push(`記録を残す期限が、文（${月数[0]} か月）と合わない（2028-06-15 に残ったのは ${残り || "無し"}）`);
  }
  if (!言う(文, /消せないと/, /長く残ります/)) 欠け.push("消すのに失敗すると、記録が残ることを言っていない");
  if (/期限を決めず|無期限|ずっと残/.test(文.文.join("。"))) 欠け.push("記録を消すのに、期限なしで残すとも言っている");

  if (!言う(文, /Cloudflare/, /見られたページ/, /国/, /ブラウザや端末の種類/, /表示の速さ/, /集計しています/)) 欠け.push("Cloudflare の集計を言っていない");
  if (!言う(文, /広告/, /ほかのサイトでの動き/, /していません/)) 欠け.push("広告と、ほかのサイトでの動きのことを言っていない");
  報告(欠け, `/privacy の記録の文は、実際に記録する ${項目.size} 項目と、過不足なく合う`);
}

// ---- 保存・共有・メール ----
{
  const 欠け = [], 保存 = 節(/保存した場所は/), 共有 = 節(/共有/), メール = 節(/メール/), ある = (s, 何, ...印) => 言う(s, ...印) || 欠け.push(`${何}を言っていない`);
  ある(保存, "端末の中に在ること", /スマホやPCの中/);
  ある(保存, "押さないかぎり送らないこと", /「合言葉で共有」を押さないかぎり/, /一覧/, /サーバに送ることはありません/);
  ある(保存, "ブラウザのデータと一緒に消えること", /ブラウザのデータを消すと/, /消えます/);
  ある(保存, "最後に見ていた場所と、調べた結果と、明るさも、端末に残すこと", /最後に見ていた場所と調べた結果、選んだ明るさも/, /端末に残します/);
  ある(共有, "全部を送ることと、一緒に送る物", /保存した場所を全部/, /町の名前、土地の区分、保存した時刻と一緒に/, /サーバに送ります/);
  ある(共有, "期限のあとにすぐ消えるとは限らないこと", /期限が過ぎても/, /すぐに消えるとは限りません/);
  ある(共有, "試した回数と、IP アドレスから作った値を残すこと", /試した回数/, /IPアドレスから作った値/, /残します/);
  ある(共有, "その値を、ふだんはいつ消すか", /この値は/, /ふだんは1時間ほどで消します/);
  ある(共有, "消すのに失敗すると、残ること", /消すのに失敗すると/, /もっと残ることがあります/);
  ある(メール, "何に使うか", /お返事と、不具合を直すためだけ/);
  ある(メール, "ほかの目的で渡さないこと", /ほかの目的で/, /渡すことはありません/);
  ある(メール, "消してほしいときの頼み先", /消してほしいときは/, /同じアドレス/);
  ある(メール, "受け取りに Cloudflare を使うこと", /メールの受け取りには/, /Cloudflare/);
  if (!/改定日：\d{4}年\d{1,2}月\d{1,2}日/.test(字(中身))) 欠け.push("改定日が無い");
  if (!/href="mailto:contact@konjaku\.hidetzu\.work/.test(H)) 欠け.push("メールの宛先へ行けない");
  報告(欠け, "/privacy は、保存・共有・メールの約束を言っている");
}

// ---- 端末に残す物 ----
//   残す口を、コードから数える。増えたら、文を直してから、ここに足す。
//   take.js の 1 つは、受け取った件数。一覧がすぐ読んで消すので、残る物ではない（消えることは test/render/next.mjs が見る）。
//   何が残るかは、画面を動かして見る（test/render/privacy.mjs）。
{
  const 欠け = [], 口 = {}, 残す口 = { "land.js": 1, "measure.js": 1, "saved.js": 1, "take.js": 1, "theme.js": 1, "top.js": 1 };
  const 素 = (f) => 読む(`public/${f}`).replace(HTML_COMMENT, " ").replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
  const 全部 = readdirSync(join(ROOT, "public"), { recursive: true }).map(String).filter((f) => /\.(js|html)$/.test(f));
  for (const f of 全部) {
    const 字 = 素(f), 数 = 字.match(/\bsetItem\(/g)?.length ?? 0;
    if (数) 口[f] = 数;
    const ほか = 字.match(/document\.cookie|cookieStore|indexedDB|caches\.open|cache\.put|serviceWorker\.register|navigator\.storage|(?:local|session)Storage(?:\.(?!getItem|setItem|removeItem)\w+|\[[^\]]*\])\s*=[^=]/);
    if (ほか) 欠け.push(`${f} が、文に無い置き方で端末に残している: ${ほか[0]}`);
  }
  if (JSON.stringify(Object.entries(口).sort()) !== JSON.stringify(Object.entries(残す口).sort())) 欠け.push(`端末に残す口が違う: ${JSON.stringify(口)}`);
  報告(欠け, `/privacy の言う物のほかに、端末に残す口は無い（${全部.length} ファイル）`);
}
