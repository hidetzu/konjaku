// 静的検査 — 安全（**外へ何を出しているか。外から来たものをどう扱うか**）
//
// **走者から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 2 本目）。
//   **1 文字も変えていない。****主張を強くも弱くもしていない。**
//   **順番も変えていない**（節の並びは、そのまま判定の字の並びになる）。
//
// **なぜこの 4 節をひとまとめにしたか**:
//   **どれも「外との境目」を守っている。**
//
//     Referer の抑止        調べた場所が、外のサイトへ漏れないこと
//     計測の貯め先          何を貯めているか
//     計測の受け口（/t）    何を受け取るか（**実際に呼んで確かめる**）
//     外から来た文字列      外の文字列が HTML として実行されないこと（`esc()`）
//
// **元の節番号は 1.5 / 1.6 / 1.7 / 7 とバラバラだった。**
//   **番号は「いつ足したか」しか表していなかった**
//     （走者は 22 節あり、`6` のあとに `2.7 2.8 2.6` が来る）。
//
// **道具は共通の 1 か所から借りる**（ここで持ち直さない）。

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, PUB, ok, bad, head, htmlFiles, jsFiles, src , BLOCK_COMMENT, LINE_COMMENT, HEAD_COMMENT, scriptsOf } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";
import { dateString } from "../../public/domain/record-date.js";
import { SESSION_URL } from "../../scripts/private-rules.mjs";


// URL に地名と座標を載せているので、Referer で外へ出さないこと。
//   実測で /t への referer に ?q=豊洲&ll=35.65,139.79 が乗っていた。
//   画面に「地名も座標も送らない」と書いている以上、ここが外れたらその記述が嘘になる。
head("1.5 Referer の抑止");
{
  const hdr = await readFile(join(PUB, "_headers"), "utf8").catch(() => "");
  // **外へ 1 本も送らない方針であること**（2026-09-01 に字を 1 つに固定するのをやめた）。
  //   **`no-referrer` と `same-origin` は、どちらも外へ送らない。**
  //   **`same-origin` は、同じサイトの中では残る**（`/deep` の「ひとつ前へ」に要る）。
  //   **これ以外は許さない**（`origin` も `strict-origin` も、外へ出す）。
  const keepInside = ["no-referrer", "same-origin"];
  const policy = /Referrer-Policy:\s*([\w-]+)/.exec(hdr)?.[1] ?? "";
  keepInside.includes(policy)
    ? ok(`_headers に Referrer-Policy: ${policy}（⚠ 外へは 1 本も送らない）`)
    : bad(`_headers の Referrer-Policy が「${policy || "無い"}」`
        + `（⚠ 外へ送らないのは ${keepInside.join(" / ")} だけ）`);
  for (const f of htmlFiles) {
    const m = /<meta\s+name="referrer"\s+content="([\w-]+)">/.exec(src[f])?.[1] ?? "";
    !m
      ? bad(`${f}: meta referrer が無い（URL の地名・座標が Referer で漏れる）`)
      : !keepInside.includes(m)
        ? bad(`${f}: meta referrer が「${m}」（⚠ 外へ送らないのは ${keepInside.join(" / ")} だけ）`)
        : m !== policy
          ? bad(`${f}: meta referrer「${m}」が _headers「${policy}」と違う（⚠ 2 か所で割れている）`)
          : ok(`${f} に meta referrer（${m}）`);
  }

  // **計測の要求だけは、自分宛てでも Referer を付けないこと**（2026-12-19）。
  //   **上の `same-origin` は、自分宛てには付く。**`/api/events` は Worker を通るので、
  //     **場所つきの URL（`?ll=`）が、要求のヘッダーとして届いていた**（手元で実測）。
  //   **実際の通信は実描画が見る**。**ここが見るのは「送る口の全部」**
  //     （実描画は、開いた画面の口しか見られない）。
  const button = [];
  for (const f of jsFiles) {
    const text = src[f].replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
    for (const m of text.matchAll(/["'`]\/api\/events["'`]/g))
      // 口から次の `;` まで（ほかの fetch の指定を拾わない）
      button.push({ f, notAttached: /^[^;]*?referrerPolicy:\s*"no-referrer"/.test(text.slice(m.index)) });
  }
  const omissions = button.filter((x) => !x.notAttached).map((x) => x.f);
  !button.length ? bad("/api/events へ送る口が 1 つも見つからない（⚠ この検査が何も見ていない）")
    : omissions.length ? bad(`計測の要求に referrerPolicy: "no-referrer" が無い: ${omissions.join("、")}`
        + "（⚠ 場所つきの URL が Referer に載る）")
    : ok(`計測の要求は Referer を付けない（/api/events へ送る口 ${button.length} 箇所）`);
}

// D1 の database_id を埋め忘れるとデプロイが通らない。
//   wrangler d1 create konjaku で作った id を入れること。
head("1.6 計測の貯め先");
{
  const w = await readFile(join(ROOT, "wrangler.jsonc"), "utf8").catch(() => "");
  if (!w.includes("d1_databases")) bad("wrangler.jsonc に D1 の設定が無い（計測が貯まらない）");
  else if (w.includes("PLACEHOLDER"))
    bad("wrangler.jsonc の database_id が PLACEHOLDER のまま（`npx wrangler d1 create konjaku` で作った id を入れる）");
  else ok("D1 の設定がある");
  // **計測の表は 2026-09-06 に作り直した**（`docs/adr/0102`）。
  //   前の表（tick）を作る SQL は外した。本番に在る前の表とデータには触っていない。
  existsSync(join(ROOT, "migrations", "0003_events.sql"))
    ? ok("計測の表（migrations/0003_events.sql）がある")
    : bad("migrations/0003_events.sql が無い（⚠ 計測が貯まらない）");
}

// **実行ごとのログ（invocation logs）が止まっていること**（2026-12-19。Owner 判断）。
//   **既定は有効で、要求の URL とヘッダーが Cloudflare のログに入りうる**（文書では、一部が伏せられることがある。
//   `docs/adr/0123`）。**消すだけで元に戻る**ので、
//     **`false` と書いてあることを見る**（「`true` でない」では足りない）。
//   **見ているのは設定の字だけ。****本番に何が残っているかは、ここでは分からない。**
head("1.6-2 実行ごとのログ");
{
  const w = await readFile(join(ROOT, "wrangler.jsonc"), "utf8").catch(() => "");
  let o = null;
  try { o = JSON.parse(w.replace(HEAD_COMMENT, "").replace(/,(\s*[}\]])/g, "$1")).observability ?? {}; }
  catch (e) { bad(`wrangler.jsonc を読めない（⚠ この検査が何も見ていない）: ${e.message}`); }
  if (o) {
    o.logs?.invocation_logs === false
      ? ok("実行ごとのログは止めてある（⚠ 既定では、要求の URL とヘッダーが入りうる）")
      : bad(`observability.logs.invocation_logs が ${JSON.stringify(o.logs?.invocation_logs)}`
          + "（⚠ 既定は有効。⚠ 合言葉・接続元 IP・場所つき URL が Cloudflare のログに残りうる）");
    // **対で見る。****ログを丸ごと止めても、上だけなら緑になる。**
    o.enabled === true && o.logs?.enabled === true
      ? ok("Workers Logs そのものは残している（⚠ 計測の失敗 eventError を読むため）")
      : bad("Workers Logs が丸ごと止まっている（⚠ 計測の失敗を、どこからも読めない）");
    // **traces は、実行ごとの記録をもう 1 つ作る**（文書では属性に `url.full` がある）。
    o.traces?.enabled !== true
      ? ok("traces は有効にしていない")
      : bad("observability.traces が有効（⚠ 要求の URL が、⚠ 別の口から残る）");
  }
}

// ここまでサーバの入口は **構文しか見ていなかった**。
//   `npm run render` は `/t` を page.route で横取りするので、本物の Worker を
//   一度も通っていない（ブラウザが何を送るかは見ているが、受け側は見ていない）。
//   つまり「何を数えるか」の判定は、**どの検査からも実行されていなかった**。
//   読む前に落とす処理を入れたので、ここで実際に呼ぶ。
head("1.7 計測の受け口（/api/events を実際に呼ぶ）");
// **ここまでサーバの入口は構文しか見ていなかった。**
//   **実描画は計測の口を横取りするので、本物の Worker を一度も通らない。**
//   **つまり「何を数えるか」の判定は、どの検査からも実行されていなかった**（2026-08-15）。
//
// **2026-09-06 に、口を `/t` から `/api/events` へ作り直した**（`docs/adr/0102`）。
//   **主張は同じ**（列挙の外は数えない・読む前に落とす・よそから数えない）。
//   **足したのは 2 つ**: **座標を送りつけても入らないこと**と、
//     **画面側と受け側の一覧がずれていないこと。**
{
  const mod = await import(join(ROOT, "server/worker.js")).catch((e) => { bad(`server/worker.js を読めない: ${e.message}`); return null; });
  const EV = await import(join(ROOT, "server/events.js")).catch(() => null);
  if (!EV) bad("server/events.js を読めない（⚠ この検査が何も見ていない）");
  if (mod?.default?.fetch && EV) {
    const ORIGIN = "https://konjaku.hidetzu.work";
    // **D1 の代わり。****書き込もうとした中身をそのまま溜める。**
    const writes = [];
    const env = { DB: { prepare: (sql) => ({ bind: (...a) => ({ run: async () => { writes.push({ sql, a }); } }) }) } };
    const post = async (body, opt = {}) => {
      writes.length = 0;
      const headers = { Origin: opt.origin ?? ORIGIN };
      if (!opt.noLength) headers["Content-Length"] = String(opt.len ?? new TextEncoder().encode(body).length);
      const method = opt.method ?? "POST";
      const req = new Request(`${ORIGIN}/api/events`,
        method === "GET" || method === "HEAD" ? { method, headers } : { method, body, headers });
      const res = await mod.default.fetch(req, env);
      return { status: res.status, wrote: writes.length, rows: writes[0]?.a ?? null };
    };
    const body = (o) => JSON.stringify({ referrer: "direct", ...o });

    // **① 画面側と受け側の一覧が、同じであること。**
    //   **ずれると、画面が送っているのに 1 件も入らない**（β で実際に踏んだ形）。
    {
      const screen = (await readFile(join(ROOT, "public", "infra/measure/measure.js"), "utf8"))
        .replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
      const setOf = (name) => new Set([...(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`)
        .exec(screen)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]));
      const pairs = [["EVENTS", EV.EVENTS], ["SOURCES", EV.SOURCES], ["ENTRIES", EV.ENTRIES],
        ["PAGES", EV.PAGES], ["BORDERS", EV.BORDERS]];
      const mismatches = [];
      for (const [name, receivedItem] of pairs) {
        const sentItem = setOf(name);
        if (!sentItem.size) { mismatches.push(`${name}: measure.js から取り出せない`); continue; }
        const oneSide = [...sentItem].filter((x) => !receivedItem.has(x)).concat([...receivedItem].filter((x) => !sentItem.has(x)));
        if (oneSide.length) mismatches.push(`${name}: ${oneSide.join("、")}`);
      }
      mismatches.length
        ? bad(`画面と受け側で、⚠ 一覧がずれている: ${mismatches.join(" ／ ")}`)
        : ok(`画面（measure.js）と受け側（server/events.js）の一覧が同じ（⚠ ${pairs.map(([n, v]) => `${n} ${v.size}`).join(" / ")}）`);
    }

    // **② 列挙にある本文が、全部数えられること。**
    {
      const miss = [];
      for (const e of EV.EVENTS) {
        const r = await post(body({ event_type: e, session_id: "0123456789abcdef", metadata: { page: "map" } }));
        if (r.wrote !== 1) miss.push(e);
      }
      miss.length ? bad(`/api/events が数えていないイベントがある: ${miss.join("、")}`)
                  : ok(`/api/events が ${EV.EVENTS.size} 種すべてを数える`);
    }

    // **③ 座標を送りつけても、1 つも入らないこと**（ここが「案A」の本体）。
    {
      const r = await post(body({ event_type: "map_opened", latitude: 35.6553, longitude: 139.7967,
        prefecture: "東京都", user_agent: "Mozilla/5.0" }));
      const entered = JSON.stringify(r.rows ?? []);
      r.wrote === 1 && !/35\.6553|139\.7967|東京都|Mozilla/.test(entered)
        ? ok("座標・都道府県・user-agent を送りつけても、⚠ 表に入らない")
        : bad(`送りつけたものが表に入っている: ${entered}`);
    }

    // **④ 生の流入元は入らない**（列挙の名前だけ）
    {
      const r = await post(body({ event_type: "page_load", referrer: "https://example.com/secret" }));
      r.wrote === 0 ? ok("列挙に無い流入元は数えない（⚠ 生の URL は入らない）")
                    : bad("生の流入元を数えてしまう");
    }

    // **⑤ 大きい本文を、読まずに落とすこと**（ここが本体）。
    //   **「書き込みが 0 だった」では、この主張を検証できない**（読み切ってから捨てても 0）。
    //   **見るのは `req.text()` が呼ばれたかどうか。**
    {
      const big = JSON.stringify({ event_type: "page_load", referrer: "direct", pad: "A".repeat(100_000) });
      const real = new Request(`${ORIGIN}/api/events`, { method: "POST", body: big,
        headers: { Origin: ORIGIN, "Content-Length": String(new TextEncoder().encode(big).length) } });
      let readBody = false;
      const spy = new Proxy(real, {
        get(t, k) {
          if (k === "text" || k === "json" || k === "arrayBuffer" || k === "blob" || k === "formData") {
            readBody = true;
            return (...a) => Reflect.get(t, k).apply(t, a);
          }
          const v = Reflect.get(t, k);
          return typeof v === "function" ? v.bind(t) : v;
        },
      });
      writes.length = 0;
      const res = await mod.default.fetch(spy, env);
      !readBody && writes.length === 0 && res.status === 204
        ? ok(`大きい本文（${big.length} 文字）に手を付けずに落とす（204・書き込み 0）`)
        : bad(`大きい本文を読んでいる（req.text() を呼んだ: ${readBody} / status ${res.status} / 書き込み ${writes.length}）`);
    }

    // **⑥ 上限が、実際に送る本文より短くないこと**（短いと静かに数えなくなる）。
    {
      // **`metadata` は `page` か `border` のどちらか一方。****長いほうで数える**
      //   （2026-09-30。**判定は日本語なので、`足元が無い` 15 バイト > `privacy` 7 バイト**。
      //    **`page` だけで数えていた頃は、上限を 8 バイト低く見積もっていた**）。
      // **バイトで選ぶ**（文字数ではない。日本語は 1 文字 3 バイト）。
      const byteCount = (x) => new TextEncoder().encode(x).length;
      const long = (S) => [...S].reduce((a, b) => (byteCount(a) >= byteCount(b) ? a : b));
      const create = (metadata) => JSON.stringify({
        event_type: long(EV.EVENTS),
        session_id: "0".repeat(36), referrer: long(EV.SOURCES),
        entry_point: long(EV.ENTRIES),
        metadata,
      });
      const longest = [{ page: long(EV.PAGES) }, { border: long(EV.BORDERS) }]
        .map(create).reduce((a, b) => (byteCount(a) >= byteCount(b) ? a : b));
      const lengthOf = byteCount(longest);
      lengthOf <= EV.MAX_BODY
        ? ok(`いちばん長い本文は ${lengthOf} バイト（⚠ 上限 ${EV.MAX_BODY}）`)
        : bad(`上限（${EV.MAX_BODY}）より長い本文を送る形になっている（${lengthOf} バイト）`);
      const r = await post(longest);
      r.wrote === 1 ? ok("いちばん長い本文も数える") : bad("いちばん長い本文が数えられない");
    }

    // **境目の判定を、5 通りとも数えること**（2026-09-30。hidetzu/konjaku#481）。
    //   **出せたときだけ数えると、分母が作れない**（「何回中の何回か」が言えない）。
    //   **`読めなかった` を落とすと、分母が縮んで「出せた割合」が高く見える**（`CLAUDE.md` §1）。
    {
      const failures = [];
      for (const b of EV.BORDERS) {
        const r = await post(body({ event_type: "border_judged",
          session_id: "0123456789abcdef", metadata: { border: b } }));
        if (r.wrote !== 1) { failures.push(`${b} が入らない`); continue; }
        // **入った字が、送った字と同じであること**（入ったことだけを見ない）。
        const entered = JSON.parse(r.rows?.[5] ?? "null");   // bind の 6 番目が metadata
        if (entered?.border !== b) failures.push(`${b} が ${JSON.stringify(entered)} として入った`);
      }
      failures.length ? bad(`境目の判定: ${failures.join(" ／ ")}`)
                  : ok(`境目の判定を ${EV.BORDERS.size} 通りとも数える（⚠ 出せなかった分も）`);
    }

    // **`page` と `border` を、同時に入れないこと。**
    //   **混ざると、「どの画面が開かれたか」に判定が数え込まれる**
    //     （`docs/adr/0104` で踏んだのと同じ形）。**画面側でも弾いているが、ここでも弾く。**
    {
      const r = await post(body({ event_type: "border_judged", session_id: "0123456789abcdef",
        metadata: { page: "deep", border: "ok" } }));
      r.wrote === 0 ? ok("page と border が同時に来た本文は、⚠ 数えない")
                    : bad(`page と border が同時に入った（${r.rows?.[5]}）`);
    }

    // **列挙の外の判定は、入らないこと**（外から好きなラベルを増やせない）。
    {
      const r = await post(body({ event_type: "border_judged", session_id: "0123456789abcdef",
        metadata: { border: "でたらめ" } }));
      r.wrote === 1 && r.rows?.[5] === null
        ? ok("列挙の外の判定は、⚠ metadata に入らない（⚠ 行は残るが、⚠ 判定は空）")
        : r.wrote === 0 ? ok("列挙の外の判定は、⚠ 数えない")
        : bad(`列挙の外の判定が入った（${r.rows?.[5]}）`);
    }

    // **⑦ 既にある約束**（Content-Length・Origin・メソッド・列挙外）
    const r3 = await post(body({ event_type: "page_load" }), { noLength: true });
    r3.wrote === 0 ? ok("Content-Length が無い本文は落ちる")
                   : bad("Content-Length が無くても数えてしまう（ヘッダを付けなければ素通り）");
    const r4 = await post(body({ event_type: "page_load" }), { origin: "https://evil.example.com" });
    const r5 = await post(body({ event_type: "page_load" }), { method: "GET" });
    const r6 = await post(body({ event_type: "nope" }));
    r4.wrote === 0 && r4.status === 204 ? ok("よそのオリジンからは数えない（204）") : bad("よそのオリジンから数えてしまう");
    r5.status === 405 ? ok("POST 以外は 405") : bad(`POST 以外が ${r5.status}`);
    r6.wrote === 0 ? ok("列挙に無い本文は数えない") : bad("列挙に無い本文を数えてしまう");
  } else if (mod) bad("server/worker.js が default.fetch を出していない");
}

// ---------- 1.8 計測を読む口（npm run stats） ----------
// ---------- 1.7-2 流入元の畳み方（**実際に動かす**） ----------
head("1.7-2 流入元の畳み方");
// **`referralSource` は、来た相手のホスト名を列挙の名前へ畳む**。
//   **返すのは必ず列挙の中の 1 つ。****生の字は返さない**（`docs/adr/0008`）。
//
// **ここまで、この関数を動かす検査が 1 つも無かった**（2026-10-10 に気づいた）。
//   **見ていたのは「画面側と受け側の列挙が同じか」だけ。**
//   **畳み方を丸ごと壊しても、列挙は同じままなので素通りする。**
//
// **`search` を足したので、とくに「広く合わせすぎていないか」を見る。**
//   **`docs.google.com` を検索に数えると、書類の共有リンクが「検索から来た」になる。**
//   **それは `npm run gate` の判断材料を汚す**（何が効いたかを読めなくする）。
{
  const failures = [];
  // **classic script なので、別の器を作って評価する**（保存の検査と同じ形）。
  //   **器に渡すのは、ブラウザにも Node にも在るものだけ。**
  //   **計測の部品が使ってよいのは、ここに書いたものだけ**という宣言でもある。
  const M = loadScript("infra/measure/measure.js", { URL, crypto }).KonjakuMeasure;
  if (!M?.referralSource) failures.push("measure.js から 流入元 を取り出せない（⚠ この検査が何も見ていない）");
  else {
    const f = (referrer, from = null) => M.referralSource({ from, referrer });
    // **左が入り、右が出るはずの名前。****「検索ではないもの」を必ず混ぜる。**
    const pairs = [
      ["https://www.google.com/search?q=%E8%B1%8A%E6%B4%B2", "search"],
      ["https://google.co.jp/", "search"],
      ["https://www.google.co.uk/", "search"],
      ["https://www.bing.com/search?q=x", "search"],
      ["https://search.yahoo.co.jp/search", "search"],
      ["https://duckduckgo.com/", "search"],
      ["https://lite.duckduckgo.com/", "search"],
      // **ここから下は検索ではない。****広く合わせると、ここが search に化ける。**
      ["https://docs.google.com/document/d/1", "other"],
      ["https://drive.google.com/file/d/1", "other"],
      ["https://mail.google.com/mail/u/0", "other"],
      ["https://news.yahoo.co.jp/articles/abc", "other"],
      ["https://notgoogle.com/", "other"],
      ["https://example.com/", "other"],
      // **既にあった顔ぶれが、変わっていないこと**（足したせいで動いていないか）
      ["https://www.app-village.jp/apps", "app-village"],
      ["https://tsukutta.app/apps/1", "tsukutta.app"],
      ["https://konjaku.hidetzu.work/about", "konjaku"],
      // **読めない字・空**（例外を外へ出さない）
      ["これは URL ではない", "other"],
      ["", "direct"],
    ];
    for (const [input, output] of pairs) {
      const r = f(input);
      if (r !== output) failures.push(`${input || "(空)"} → ${r}（⚠ ${output} のはず）`);
      if (!M.SOURCES.has(r)) failures.push(`${input || "(空)"} → ${r} は列挙の外`);
    }
    // **`?from=` の印が、ホスト名より先に効くこと**（こちらが貼ったリンクの印）
    if (f("https://www.google.com/", "tsukutta") !== "tsukutta.app")
      failures.push("?from= の印が、⚠ ホスト名に負けている");
    // **共有の印が、`share` として読まれること**（2026-10-10。`docs/adr/0116`）。
    //   **実測（2026-10-09・npm run gate）**: **共有を押した 10 件に対し、
    //     場所つき URL で始まった訪問 13 件のうち 12 件が `direct`。**
    //   **SNS のアプリ内ブラウザは Referer を送らないことが多い。****印が無いと direct に落ちる。**
    //   **`direct` は gate が数えない**（こちらの作業と区別できない）。**だから読めなかった。**
    if (f("", "share") !== "share") failures.push("共有の印（?from=share）が share として読まれない");
    // **Referer があっても、印が勝つこと**（共有先のホスト名ではなく、共有だと読む）
    if (f("https://t.co/abc", "share") !== "share")
      failures.push("共有の印が、⚠ 共有先のホスト名に負けている");
    // **知らない印を、`direct` に落とさないこと**（2026-10-10 に足した）。
    //
    // **`direct` は「どこからも来ていない」の意味で、`npm run gate` は数えない**
    //   （こちらの作業と区別できないので）。**落とすと、その訪問は流入に数えられない。**
    // **新しい置き場へリンクを貼ったとき**（`?from=note` など。まだ列挙に無い）、
    //   **その先が Referer を落とす造りだと、流入そのものが見えなくなる。**
    // **`?from=` が在ること自体が観測。****知らないのは「どこから」だけ**（`CLAUDE.md` §1）。
    for (const hasUnknownToken of ["note", "x", "newsletter"]) {
      const r = f("", hasUnknownToken);
      if (r !== "other")
        failures.push(`?from=${hasUnknownToken}（列挙の外）が ${r} になる（⚠ other のはず）`);
    }
    // **順番は変えない**（印 → ホスト名 → どちらも無い）。
    //   **知らない印でも、ホスト名が読めるならそちらが正しい。**
    if (f("https://www.google.com/", "note") !== "search")
      failures.push("知らない印が、⚠ 読めるホスト名を押しのけている（⚠ 検索から来たのに読めない）");
    // **印が無いときは `direct`**（ここを other にすると、こちらの作業が流入に化ける）
    for (const NONE of [null, ""]) {
      const r = f("", NONE);
      if (r !== "direct") failures.push(`?from= が ${JSON.stringify(NONE)} のとき ${r}（⚠ direct のはず）`);
    }
    // **検索へ畳めたものが、ちゃんと在ること**（一覧を空にしても、上は全部 other になるだけ）
    const searchCount = pairs.filter(([input, output]) => output === "search" && f(input) === "search").length;
    if (searchCount < 5) failures.push(`検索へ畳めたのが ${searchCount} 件（⚠ この検査が何も見ていない）`);
  }
  failures.length ? bad(failures.join(" ／ "))
              : ok("流入元は、⚠ 列挙の名前へだけ畳む（⚠ 検索の入口だけを search に。⚠ 書類や記事は other）");
}

// ---------- 計測を読む道具が、書き込まないこと ----------
const withoutNotes = (text) => text.replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
// 大文字の語は、1 語で断る。小文字とまぜた形は、変数名やふつうの文と分けるため、SQL の語の並びで断る。
//   語の間は、空白と改行がいくつ続いてもよい。字の中の \n・\r・\t は、空白として読む。
//   字を + でつないだ所は、そのままと、1 つにまとめた字の両方で見る。まとめるだけだと、前の字の終わりとくっついて、語の頭が見えなくなる。
const WRITE_WORDS = /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE)\b|(?<![\w-])--file\b/g;
const WRITE_PHRASES = [
  "(?:insert(?: or \\w+)?|replace) into\\b",
  "delete from\\b",
  // 後ろに「列 =」か、差し込む字が続くときだけ。「update was set」のような文と分ける
  "update(?: or \\w+)? (?:\\$\\{[^}]*\\}|[\\w\"'`[\\\\]\\S*)(?: as \\S+)? set (?:\\(|\\$\\{|[\"'`]|[^\\s=]+\\s*=)",
  "drop (?:table|index|view|trigger)\\b",
  "alter table\\b",
  "create (?:temp |temporary |unique |virtual )?(?:table|index|view|trigger)\\b",
].map((words) => new RegExp(`\\b${words.replaceAll(" ", "\\s+")}`, "gi"));
const findWriteProblems = (name, text) => {
  const plain = withoutNotes(text).replace(/\\[nrt]/g, " "), joined = plain.replace(/(["'`])\s*\+\s*(["'`])/g, "");
  if (!/\bexecFileSync\b|\bSELECT\b/.test(plain)) return [`${name} に、SQL も叩く所も無い（⚠ この検査が何も見ていない）`];
  return [...new Set([WRITE_WORDS, ...WRITE_PHRASES].flatMap((pattern) => [plain, joined].flatMap((form) => form.match(pattern) ?? [])))]
    .map((found) => `${name} が ${found.replace(/\s+/g, " ")} を持っている（⚠ 読むだけの口）`);
};
head("計測を読む道具は、書き込まない");
{ // 本物の 3 つに 1 行ずつ足して、断る物と断らない物を確かめる
  const writes = ["INSERT INTO t VALUES (1)", "insert into t values (1)", "Insert Into t values (1)", "insert or ignore into t values (1)", "replace into t values (1)",
    "DELETE FROM t", "delete from t", "Delete From t", "UPDATE t SET a = 1", "update t set a = 1", "Update t Set a = 1", "update or ignore t as x set a = 1", "update ${table} set a = 1", "update ${names[ 0 ]} set ${columns}", "update t set (a, b) = (1, 2)",
    "drop table t", "Drop Index i", "alter table t add a", "create table t (a)", "Create Unique Index i on t (a)", "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "REPLACE", "--file"];
  const lines = writes.map((sql) => `const sql = \`${sql}\`;`).concat(
    "const sql = `insert\n\n      into t`;", "const sql = `delete \t from\n t`;", "const sql = `update t\n      set a = 1`;", 'const sql = "insert\\n into t";', 'const sql = "delete " + "from t";', 'const sql = "update t set " + columns;', "const sql = `insert /* 足す */ into t`;",
    // つないだ所と、字の中の改行。前の字が、改行で終わる・英字で終わる・語の途中で切れる
    ...["DELETE FROM t", "delete from t", "Insert Into t values (1)", "update t set a = 1", "--file"].flatMap((sql) =>
      [`"SELECT 1;\\n" + "${sql}"`, `"SELECT a FROM t" + "${sql}"`, `"SELECT 1;\\n${sql}"`, `"\\t${sql}"`].map((made) => `const sql = ${made};`)),
    'const sql = "DEL" + "ETE FROM t";', 'const sql = "del" + "ete from t";', 'const sql = "--fi" + "le";');
  const ordinary = ["let updated = 0;", "deleteAt(3); insertInto(list); createTable(); dropped.push(1);", 't.replace(/a/g, "b"); map.delete(from); new Set().delete(1);',
    "const update = set; update(settings); const created = dropTable;", 'import { a } from "./delete.mjs"; import { update } from "./set.mjs";',
    '"the last update was set aside; insert it, delete it, create a new one";', "// insert into t と書くと断られる", "/* delete from t */"];
  const failures = [];
  for (const name of ["stats.mjs", "usage-db.mjs", "gate.mjs"]) {
    const text = await readFile(join(ROOT, "scripts", name), "utf8");
    const found = findWriteProblems(name, text);
    if (found.length) { failures.push(...found); continue; }
    for (const line of lines) if (!findWriteProblems(name, `${text}\n${line}\n`).length) failures.push(`${name} に足した「${line}」を断らない`);
    for (const line of ordinary) { const [hit] = findWriteProblems(name, `${text}\n${line}\n`); if (hit) failures.push(`ふつうの「${line}」を断る: ${hit}`); }
  }
  if (!findWriteProblems("空", "").length) failures.push("空のファイルを、書き込まないと読む（⚠ この検査が何も見ていない）");
  failures.length ? bad(failures.join(" ／ ")) : ok(`stats・usage-db・gate は書き込まない（足した ${lines.length} 通りを断り、ふつうの字 ${ordinary.length} 通りは断らない）`);
}

head("1.8 計測を読む口（npm run stats）");
// **ダッシュボードは作らないと決めた**（2026-09-06。Owner 判断。`docs/adr/0102`）。
//   **本番の Worker に読み出しの口を足すと、攻撃面と Runtime 依存が増える。**
//   **かわりに、手元から wrangler を叩く 1 本だけを持つ。**
//
// **ここが見るのは 3 つ。****叩いた結果は見ない**（認証が要るし、本番の DB を検査が触らない）。
{
  const failures = [];
  const P = join(ROOT, "scripts", "stats.mjs"), USAGE_DB = join(ROOT, "scripts", "usage-db.mjs");
  if (!existsSync(P)) failures.push("scripts/stats.mjs が無い");
  else {
    // **コメントを先に落とす**（`CLAUDE.md` §5）。**落とさないと、説明の字を拾う。**
    const src = withoutNotes(await readFile(P, "utf8"));
    const usageSrc = withoutNotes(await readFile(USAGE_DB, "utf8"));
    const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));

    // **① `npm run stats` で呼べること**
    if (pkg.scripts?.stats !== "node scripts/stats.mjs")
      failures.push(`package.json の stats が違う: ${JSON.stringify(pkg.scripts?.stats)}`);

    // **② 書き込まないこと**（読む口が、黙って表を変えない）。叩く所と数え方は別のファイルに在るので、そちらも見る
    failures.push(...findWriteProblems("stats.mjs", src), ...findWriteProblems("usage-db.mjs", usageSrc));

    // **③ 測っていないものを出さないこと**（`CLAUDE.md` §1）。
    //   **訪問の印は 1 日で消えるので、リピーター率は出せない。**
    //   **「出していないもの」を、出力そのものが名乗ること。**
    if (/リピーター率/.test(src) && !/出していないもの/.test(src))
      failures.push("リピーター率に触れているのに、⚠ 出せないことを名乗っていない");
    if (!/リピーター率/.test(src))
      failures.push("⚠ 出せないもの（リピーター率）を、⚠ どこにも書いていない");

    // **④ git に数字を残さないこと**（既定の書き出し先を持たない）
    if (/writeFileSync\([^)]*(docs|public|test)\//.test(src))
      failures.push("stats.mjs が、⚠ 追跡される場所へ書き出している");
    if (/\b(?:write|append)File|node:fs/.test(usageSrc)) failures.push("usage-db.mjs が、ファイルに触っている（⚠ 読むだけの所）");
  }
    // **⑤ 表の幅が、見た目で揃うこと**（2026-09-06。実際にずれた）。
    //   **字数で数えると、日本語の見出しだけ短く見積もる。**
    //   **目でしか分からない不具合なので、数で固定する。**
    //   **`import` しても本体が走らないこと**も、ここで一緒に確かめる
    //     （走ると、検査が本番の DB を叩きに行く。実際に踏んだ）。
    // **`import` しても本体が走らないこと。**
    //   **走ると、検査が本番の D1 を叩きに行く**（`.claude/rules/testing.md`
    //     「演習が、世界を変えてはいけない」）。**実際に踏んだ**（2026-09-06）。
    //   **「読めた」では見えない。****走ったかどうかを見る**（何か出力したか）。
    //   **一度この主張を持たずに壊して、素通りさせた。****落ちなかったので足した。**
    const actual = [];
    const original = console.log;
    console.log = (...a) => { actual.push(a.join(" ")); };
    const M = await import(P).catch((e) => { failures.push(`stats.mjs を読めない: ${e.message}`); return null; });
    console.log = original;
    if (actual.length)
      failures.push(`import しただけで本体が走った（⚠ ${actual.length} 行出した。⚠ 本番の D1 を叩きに行く）`);
    const D = await import(USAGE_DB).catch((e) => { failures.push(`usage-db.mjs を読めない: ${e.message}`); return null; });
    if (M && !M.__test) failures.push("stats.mjs が __test を出していない（⚠ 幅を確かめられない）");
    else if (M && D) {
      const { displayWidth, formatTable } = M.__test;
      if (displayWidth("出来事") !== 6) failures.push(`日本語を 2 幅で数えていない: 出来事 → ${displayWidth("出来事")}`);
      if (displayWidth("page_load") !== 9) failures.push(`半角を 1 幅で数えていない: page_load → ${displayWidth("page_load")}`);
      // **見出しと罫線と中身の 3 行が、同じ見た目の幅であること**
      // **末尾の余白は落とさない。****落とすと、最後の列だけ短く見える**
      //   （見出し `n` が 1 幅・中身 `14` が 2 幅。見た目はずれていない）。
      //   **一度そう書いて、この検査が嘘の不具合を報告した**（2026-09-06）。
      const rowList = formatTable([{ day: "2026-09-06", event: "page_load", n: 14 }]).split("\n");
      const widths = [...new Set(rowList.map(displayWidth))];
      if (rowList.length !== 3) failures.push(`表が 3 行になっていない（${rowList.length} 行）`);
      else if (widths.length !== 1) failures.push(`表の幅が揃っていない: ${rowList.map(displayWidth).join(" / ")}`);
      if (!/（0 件）/.test(formatTable([]))) failures.push("0 件のときに、⚠ そう言っていない");

      // **⑥ 読めなかったときに、理由が出ること**（2026-09-08。実際に踏んだ）。
      //   **`e.message` は `Command failed: … --command <SQL 全文>` で始まる。**
      //   **前から切ると、SQL が字数を食い、理由が押し出される。**
      //   **「読めなかった」とだけ出ると、こちらの不具合か相手の都合かを分けられない**
      //     （`CLAUDE.md` §9。**落ちた ≠ 狙った理由で落ちた**）。
      const reason = D.readFailureReason;
      if (typeof reason !== "function") failures.push("usage-db.mjs が 読めなかった理由 を出していない");
      else {
        const longSql = "SELECT " + "created_at AS 日, ".repeat(30) + "1";
        const header = `Command failed: npx --yes wrangler d1 execute konjaku --remote --json --command ${longSql}`;
        const output = reason(Object.assign(new Error(header), { stderr: "✘ [ERROR] Authentication error [code: 10000]" }));
        if (!/Authentication error/.test(output))
          failures.push(`読めなかった理由に、⚠ 相手が言ったことが出ていない: 「${output.slice(0, 60)}」`);
        if (/created_at AS 日, created_at AS 日/.test(output))
          failures.push(`読めなかった理由が、⚠ SQL で埋まっている: 「${output.slice(0, 60)}」`);
        // **理由そのものが返っていないときに、黙らないこと**
        //   （空だと、落ちていないように読める）。
        const stripped = reason(new Error(header));
        if (!stripped.trim()) failures.push("理由が返っていないときに、⚠ 何も言っていない");
        else if (!/理由が返っていない/.test(stripped))
          failures.push(`理由が無いことを、⚠ そう名乗っていない: 「${stripped.slice(0, 60)}」`);

        // **相手が黙っていても、走らせた側の印は残る**（2026-09-14。実際に踏んだ。2 回目）。
        //   **6 本のうち 1 本目だけ落ち、`stderr` が空で、「理由が返っていない」とだけ出た。**
        //   **同じ SQL を直に叩くと通った。****返っていなかったのではなく、見ていない場所に在った**
        //     （`CLAUDE.md` §1）。**終了コードが分かれば、こちらの不具合か走らせ方かを分けられる。**
        {
          const mark = reason(Object.assign(new Error(header), { status: 1, stderr: "", stdout: "" }));
          if (!/終了コード=1/.test(mark))
            failures.push(`相手が黙っているとき、⚠ 終了コードを出していない: 「${mark.slice(0, 60)}」`);
          if (/created_at AS 日|SELECT /.test(mark))
            failures.push(`相手が黙っているとき、⚠ SQL を出している: 「${mark.slice(0, 60)}」`);
        }
        // **1 回だけやり直すこと**（2026-10-10。**5 回続けて 1 本目が落ちた**）。
        //   **黙ってやり直さない。****名乗らないと、どれくらい起きているか分からなくなる。**
        //   **何度も叩かない**（相手が落ちているときに迷惑をかける）。
        //   **字面ではなく、実際に走らせて回数を数える。**
        {
          const runState = [];
          const create = (failTimes) => {
            let n = 0;
            return () => { n++; runState.push(n);
              if (n <= failTimes) { const e = new Error("Command failed: npx"); e.status = 1; throw e; }
              return ["ok"]; };
          };
          // **`run` と同じ形を、ここで組み立て直さない。****本体から借りる。**
          const run = D.createRunner?.(create(1), () => "code=1");
          if (typeof run !== "function") failures.push("usage-db.mjs が createRunner を出していない（⚠ やり直しを確かめられない）");
          else {
            runState.length = 0;
            // **投げてきたら、それ自体が「やり直していない」**（検査ごと止めない）。
            //   **try で受けないと、節が丸ごと落ちて、素通りに見える**（`CLAUDE.md` §9）。
            let r = null, thrown = null;
            try { r = run("SELECT 1", "1. 日ごとの本数"); } catch (e) { thrown = String(e?.message ?? e).slice(0, 60); }
            if (thrown) failures.push(`1 回落ちただけで投げている（⚠ やり直していない）: ${thrown}`);
            else if (JSON.stringify(r) !== JSON.stringify(["ok"])) failures.push(`やり直しても通っていない: ${JSON.stringify(r)}`);
            if (!thrown && runState.length !== 2) failures.push(`叩いた回数が ${runState.length}（⚠ 2 のはず。⚠ 1 回だけやり直す）`);
          }
          // **2 回とも落ちたら、投げること**（握りつぶさない）
          const run2 = D.createRunner?.(create(9), () => "code=1");
          if (typeof run2 === "function") {
            runState.length = 0;
            let thrown = false;
            try { run2("SELECT 1", "x"); } catch { thrown = true; }
            if (!thrown) failures.push("2 回とも落ちたのに、⚠ 投げていない（⚠ 読めなかったと言えない）");
            if (runState.length > 2) failures.push(`落ち続けているのに ${runState.length} 回叩いた（⚠ 2 回まで）`);
          }
        }

        // **wrangler は、`stdout` に字を返すことがある**（JSON とは限らない）。
        {
          const output = reason(Object.assign(new Error(header), { stdout: "Error: D1_ERROR: no such table" }));
          if (!/no such table/.test(output))
            failures.push(`stdout に返った理由を見ていない: 「${output.slice(0, 60)}」`);
        }

        // **⑦ 本当に、出すところで使っていること。**
        //   **上の 3 つは「関数がどう答えるか」しか見ていない。**
        //   **実際に確かめた（2026-09-08）: 関数を残したまま呼び出し側を元へ戻したら、
        //     上の 3 つは緑のままだった。****切り出しただけでは、何も直っていない。**
        // **コメントを先に落とす**（`CLAUDE.md` §5。**落とさないと、説明の字を拾う**）。
        const codeText = (await readFile(P, "utf8")).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
        const used = (codeText.match(/readFailureReason\s*\(/g) ?? []).length;
        if (used < 1) failures.push("readFailureReason を、⚠ 定義しただけで、⚠ 出すところで使っていない");
        if (/String\(\s*e\.message\s*\)\s*\.slice|e\.message\s*\)\s*\.slice\(\s*0/.test(codeText + await readFile(USAGE_DB, "utf8")))
          failures.push("エラーの本文を、⚠ 前から切っている（⚠ コマンド行に理由が押し出される）");
      }
    }

  failures.length
    ? bad(`計測を読む口が決めたとおりでない: ${failures.join(" ／ ")}`)
    : ok("計測を読む口は npm run stats の 1 本"
        + "（⚠ 読むだけ・⚠ 出せないものを名乗る・⚠ git に数字を残さない・⚠ 表の幅が揃う）");
}

// ---------- 1.9 計測の集計が、訪問の入口で結ぶこと ----------
head("1.9 計測の集計（訪問の入口）");
// **これは実際に踏んだ**（2026-09-08。`docs/adr/0103`）。
//
// **流入元は画面ごとに読み込み時 1 回決まり、サイト内リンクは `?from=` を運ばない。**
//   **`about?from=app-village` → 地図 → 深掘り は `app-village / konjaku / konjaku` になる。**
//   **行のまま `referrer` で束ねると、`app-village` は「訪問 1・調べた 0・深掘り 0」に見える。**
//   **「app-village から来た人は誰も地図を使っていない」と読める**（`CLAUDE.md` §1）。
//
// **字面では見えない**（`session_id` を含む SQL かどうかを見ても、意味は分からない）。
//   **だから、実物のスキーマと実物の SQL を、実際に走らせて答えを見る。**
//   **本番の D1 は触らない**（手元の `:memory:`。`.claude/rules/testing.md`「演習が、世界を変えてはいけない」）。
//
// **子プロセスで走らせる。****`node:sqlite` は Node 22 ではフラグ越しだから**
//   （CI は Node 22・手元は 25。**「手元に入っているものを、CI にもあると思わない」**）。
{
  const day = dateString();   // 表と同じ日付
  const P = join(ROOT, "scripts", "stats.mjs");
  const journey = [
    // **1 人が about（app-village）→ 地図 → 深掘り と進んだ形。****2 行目から konjaku になる。**
    [day, "app-village", "s1", "page_load", null, JSON.stringify({ page: "about" })],
    [day, "konjaku", "s1", "page_load", null, JSON.stringify({ page: "map" })],
    [day, "konjaku", "s1", "map_opened", "default", null],
    [day, "konjaku", "s1", "page_load", "link", JSON.stringify({ page: "deep" })],
    // **2026-09-08 より前の形**（`docs/adr/0104`）。**既にある行を読めなくしない。**
    [day, "tsukutta.app", "s3", "page_load", null, JSON.stringify({ page: "about" })],
    [day, "konjaku", "s3", "deep_accessed", "link", JSON.stringify({ page: "deep" })],
    // 数えるのをやめる前の行（やめたのは 2026-12-30 の決め）。これも読めなくしない
    [day, "konjaku", "s3", "detail_view", null, null],
    // **もう 1 人は直接来て、地図まで**（入口が混ざらないことを見る）
    [day, "direct", "s2", "page_load", null, JSON.stringify({ page: "map" })],
    [day, "direct", "s2", "map_opened", "here", null],
    // **印を置けなかった 1 本**（訪問として結べない。黙って消えないこと）
    [day, "app-village", null, "page_load", null, JSON.stringify({ page: "about" })],
  ];

  const codeText = `
    const { DatabaseSync } = require("node:sqlite");
    const { readFileSync } = require("node:fs");
    (async () => {
      const [statsURL, schemaPath, row] = process.argv.slice(-3);
      process.argv = [process.argv[0]];   // 読み込んだだけで本体が走らないように（本番の D1 を叩きに行く）
      const { __test } = await import(statsURL);
      const d = new DatabaseSync(":memory:");
      d.exec(readFileSync(schemaPath, "utf8"));
      const ins = d.prepare("INSERT INTO events_simple"
        + " (created_at, referrer, session_id, event_type, entry_point, metadata)"
        + " VALUES (?, ?, ?, ?, ?, ?)");
      for (const r of JSON.parse(row)) ins.run(...r);
      const output = [];
      for (const q of __test.query) output.push({ heading: q.heading, rows: d.prepare(q.sql.replace(/\\s+/g, " ")).all() });
      process.stdout.write(JSON.stringify(output));
    })().catch((e) => { process.stderr.write(String((e && e.stack) || e)); process.exit(1); });
  `;
  const args = [P.startsWith("/") ? "file://" + P : P, join(ROOT, "migrations", "0003_events.sql"), JSON.stringify(journey)];
  const runs = (flags) => spawnSync(process.execPath, [...flags, "-e", codeText, ...args],
    { encoding: "utf8", maxBuffer: 1 << 24 });
  let r = runs(["--experimental-sqlite"]);
  // **フラグが要らない版では、未知の option として弾かれることがある。****そのときは無しで。**
  if (r.status !== 0 && /bad option|not allowed|Error: unknown/i.test(String(r.stderr))) r = runs([]);

  if (r.status !== 0) {
    // **落ちた理由を、主張の失敗にすり替えない**（`CLAUDE.md` §9）。**そのまま出す。**
    bad(`集計の SQL を走らせられなかった: ${String(r.stderr).slice(0, 300)}`);
  } else {
    const output = JSON.parse(r.stdout);
    const lookUp = (number) => output.find((x) => x.heading.startsWith(number + "."))?.rows ?? null;

    // **① 道のりが、入口（app-village）のまま数えられること**
    const progress = lookUp(3);
    const av = progress?.find((x) => x["流入元"] === "app-village");
    if (!progress) bad("問い 3（どこまで進んだか）が見つからない");
    else if (!av) bad(`app-village の行が出ていない: ${JSON.stringify(progress)}`);
    else if (av["訪問"] === 1 && av["調べた"] === 1 && av["深掘り"] === 1)
      ok("about?from=app-village から地図・深掘りへ進んだ 1 訪問が、⚠ app-village のまま数えられる");
    else bad(`入口で結べていない（app-village: 訪問 ${av["訪問"]} / 調べた ${av["調べた"]} / 深掘り ${av["深掘り"]}）`
      + "（⚠ 2 行目から konjaku に化けた分が、⚠ 別の流入元として割れている）");

    // **② 途中で化けた `konjaku` が、別の訪問として立たないこと**
    //   **①だけだと、「両方に数える」形でも通ってしまう**（訪問が二重になる）。
    const kon = progress?.find((x) => x["流入元"] === "konjaku");
    kon ? bad(`サイト内から来た行が、⚠ 別の訪問として立っている（konjaku: 訪問 ${kon["訪問"]}）`)
        : ok("サイト内で開いた 2 行目以降は、⚠ 別の流入元として立たない（⚠ 訪問が二重にならない）");

    // **③ 直接来た人が、app-village に混ざらないこと**（全部を 1 つの入口へ寄せていない）
    const dir = progress?.find((x) => x["流入元"] === "direct");
    dir && dir["訪問"] === 1 && dir["調べた"] === 1 && dir["深掘り"] === 0
      ? ok("直接来た訪問は direct のまま（⚠ 入口が混ざらない）")
      : bad(`direct の行がおかしい: ${JSON.stringify(dir ?? null)}`);

    // **④ 印を置けなかった行が、黙って消えないこと**（`CLAUDE.md` §1）。
    //   **結べないものを 0 として出すと、全体がその分だけ小さく見える。**
    const withoutToken = lookUp(6);
    withoutToken?.length === 1 && withoutToken[0]["本数"] === 1
      ? ok("印を置けなかった行は、⚠ 訪問の表から外し、⚠ 本数として別に名乗る")
      : bad(`印の無い行を名乗っていない: ${JSON.stringify(withoutToken)}`);

    // **⑤ 画面の名が、どの記録から来たか分かること**（2026-09-08。実際に踏んだ）。
    //   **「page_load の metadata から」と説明していたが、SQL は `event_type` で絞っていなかった。**
    //   **説明で補わず、表に出す**（`CLAUDE.md` §1。**どこから来た数字かを偽らない**）。
    //   **いまは `/deep` も `page_load`。****前の形（`deep_accessed`）の行も残っている**
    //     （`docs/adr/0104`）。**どちらの行も、出どころを名乗ること。**
    {
      const screen = lookUp(5);
      const deep = (screen ?? []).filter((x) => x["画面"] === "deep");
      const entrySource = new Set(deep.map((x) => x["出来事"]));
      if (!screen) bad("問い 5（どの画面が開かれたか）が見つからない");
      else if (!deep.length) bad(`deep の行が出ていない: ${JSON.stringify(screen)}`);
      else if (deep.some((x) => !("出来事" in x)))
        bad("画面の名が、⚠ どの記録から来たかを名乗っていない（⚠ 出来事の列が無い）");
      else if (!entrySource.has("page_load") || !entrySource.has("deep_accessed"))
        bad(`deep の出どころが割れて見えない: ${[...entrySource].join(" / ")}`
          + "（⚠ いまの page_load と、⚠ 前の deep_accessed の両方が出るはず）");
      else ok(`画面の名は、⚠ どの記録から来たかを名乗る（⚠ deep は ${[...entrySource].sort().join(" と ")}）`);
    }

    // **⑥ 前の形（`deep_accessed`）でも、深掘りとして数えること**（`docs/adr/0104`）。
    //   **片方だけにすると、2026-09-08 を境に深掘りが 0 になる。**
    //   **起きたことが消える**（`CLAUDE.md` §1）。
    {
      const progress2 = lookUp(3);
      const oldValue = progress2?.find((x) => x["流入元"] === "tsukutta.app");
      oldValue && oldValue["深掘り"] === 1
        ? ok("前の形（deep_accessed）の行も、⚠ 深掘りとして数える")
        : bad(`前の形の深掘りを数えていない: ${JSON.stringify(oldValue ?? null)}`);
    }

    // **⑦ 日ごとの本数は、印の有無に関わらず全部数えること**（結べない行も、起きたことは起きた）
    const requestCount = lookUp(1);
    const sum = (requestCount ?? []).reduce((n, x) => n + x.n, 0);
    sum === journey.length
      ? ok(`日ごとの本数は、⚠ 印の無い行も含めて全部数える（${sum} 本）`)
      : bad(`日ごとの本数が合わない: ${sum} ／ 入れたのは ${journey.length}`);

    // **⑧ 幅で既定が変わる操作を、訪問の段に並べないこと**（2026-09-11。`docs/adr/0105`）。
    //   **`.fold` は広い画面だと最初から開いている**ので、**押す行為が起きない。**
    //   **`detail_view` は押したときだけ飛んでいた。****広い画面では 1 本も飛ばなかった。**
    //   いまはどの幅でも送らない（⑨）。前の行は残っているので、段に戻すと同じ読み違いが起きる。
    //   **訪問を分母にして他の段と並べると、「読まれなかった」に読める**（`CLAUDE.md` §1）。
    //   **見るのは実際に返った列**（字面ではない。コメントに書いた語を拾わないため）。
    //   **CSS が幅で既定を変えなくなったら、根拠のほうが消える。****そのときは落ちる。**
    {
      const css = (await readFile(join(PUB, "pages/top-card.css"), "utf8")).replace(BLOCK_COMMENT, " ");
      const defaultsByWidth = css.split("\n").map((x) => x.trim()).some((l) =>
        /^@media/.test(l) && /min-width/.test(l) && /\.fold::before/.test(l) && /content\s*:/.test(l));
      const level = Object.keys(lookUp(3)?.[0] ?? {});
      if (!defaultsByWidth)
        bad("top-card.css が、⚠ 幅で .fold の既定を変えていない"
          + "（⚠ そうなっていることを根拠に くわしく を段から降ろしてある。⚠ 根拠ごと見直す）");
      else if (!level.length) bad("問い 3 が 1 行も返していない（⚠ 段を確かめられない）");
      else if (level.includes("くわしく"))
        bad(`⚠ くわしく が訪問の段に並んでいる: ${level.join(" / ")}`
          + "（⚠ 広い画面では detail_view が 1 本も飛ばなかった。⚠ いまはどの幅でも送らない。⚠ 押されなかったのではない）");
      else ok(`幅で既定が変わる操作は、⚠ 訪問の段に並べない（⚠ いまの段: ${level.join(" / ")}）`);
    }

    // ⑨ detail_view は、送らない・受けない。前の行は出し、0 を「使われなくなった」と読ませない（2026-12-30）
    {
      const { EVENTS } = await import(join(ROOT, "server/events.js"));
      const stripComments = async (...p) => (await readFile(join(ROOT, ...p), "utf8")).replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "$1");
      const failures = [];
      if (EVENTS.has("detail_view")) failures.push("受け側がまだ数える");
      for (const f of ["pages/top.js", "infra/measure/measure.js"])
        if (/detail_view/.test(await stripComments("public", f))) failures.push(`public/${f} がまだ持っている`);
      if (!requestCount?.some((x) => x["出来事"] === "detail_view" && x.n === 1)) failures.push("やめる前の行が、日ごとの本数に出ない");
      const aggregate = await stripComments("scripts", "stats.mjs");
      if (!/heading: "1\. [^\n]*\n\s*description: "[^"\n]*detail_view は数えるのをやめた/.test(aggregate)
        || !/くわしくの率 [^\n]*detail_view は数えるのをやめた/.test(aggregate)) failures.push("集計が、数えるのをやめたことを言っていない");
      failures.length ? bad(`detail_view のやめ方が欠けている: ${failures.join(" ／ ")}`)
        : ok("detail_view は送らず、受けない。前の行は出て、0 は「やめたから」と名乗る");
    }
  }
}

// ---------- 1.9 成長と健康を判定する口（npm run gate） ----------
head("1.9 成長と健康を判定する口（npm run gate）");
// **`stats` と責務が違う**（2026-10-10。`docs/adr/0112`）。
//   **あちらは「何が起きたか」。****ここは「何が言えるか」。**
// **分母が足りなければ「まだ言えない」と言うこと**（`CLAUDE.md` §1）。
//   **実際に踏んだ**: 直近 14 日だけを見て「共有ループが回っていない」と繰り返したが、
//     **全期間では 1 件の共有から 2.3 人が開いていた。**
// **叩く側は呼ばない**（本番の DB を検査が触らない。`stats` と同じ）。
{
  const failures = [];
  const P = join(ROOT, "scripts", "gate.mjs");
  if (!existsSync(P)) failures.push("scripts/gate.mjs が無い");
  else {
    const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
    if (pkg.scripts?.gate !== "node scripts/gate.mjs")
      failures.push(`package.json の gate が "${pkg.scripts?.gate}"`);
    const src = await readFile(P, "utf8");
    // **書き込む口を持たないこと**（読むだけ）
    failures.push(...findWriteProblems("gate.mjs", src));
    if (/(?<![\w-])--local\b/.test(withoutNotes(src))) failures.push("gate.mjs が --local を持っている（⚠ 読むだけの口）");
    // **叩き方を、stats と同じ所から借りていること**（同じ問いに答える実装を 2 つ持たない）
    if (!/createRunner/.test(src)) failures.push("gate.mjs が、⚠ usage-db の createRunner を使っていない（⚠ やり直しが効かない）");

    const M = await import(P).catch((e) => { failures.push(`gate.mjs を読めない: ${e.message}`); return null; });
    const G = M?.__gate;
    if (!G) failures.push("gate.mjs が __gate を出していない（⚠ この検査が何も見ていない）");
    else {
      // **分母が足りないときは「まだ言えない」**（ここが本体）
      const few = G.judge({ visit: 3, searchedVisits: 2, selfChosenVisits: 1, verdict: 5,
                                  deepVisits: 1, share: 0, save: 0 });
      if (few.some((x) => x.verdict !== "まだ言えない"))
        failures.push(`分母が足りないのに読んでいる: ${few.filter((x) => x.verdict !== "まだ言えない").map((x) => x.name).join("、")}`);
      // **足りていれば読める**
      const tooMany = G.judge({ visit: 79, searchedVisits: 59, selfChosenVisits: 32, verdict: 455,
                                deepVisits: 14, share: 10, save: 3 });
      if (tooMany.some((x) => x.verdict !== "読める"))
        failures.push(`分母が足りているのに読めていない: ${tooMany.filter((x) => x.verdict !== "読める").map((x) => x.name).join("、")}`);
      // **「調べた率」と「自分で選んだ率」を、別の率として出すこと**（2026-10-10 に足した）。
      //
      // **実際に取り違えた**: **「調べた率 73.8%」を「人が調べた率」として読んでいた。**
      //   **地図は読み込んだだけで既定の地点の答えを出し、そこで `map_opened` が飛ぶ**
      //     （地図画面の `出どころ = "default"`）。**ほぼ全員が数えられる。**
      //   **実測（2026-09-06〜10-08・79 訪問）**: **調べた 59（74.7%）／自分で選んだ 32（40.5%）。**
      //   **1.8 倍ちがう。****混ぜると「次の場所を見に行ったか」が読めない。**
      {
        const nameEntries = tooMany.map((x) => x.name);
        for (const needed of ["調べた率", "自分で選んだ率"])
          if (!nameEntries.includes(needed)) failures.push(`健康に ${needed} が無い`);
        // **同じ分子を 2 つの率に使っていないこと**（名前だけ変えても意味が無い）
        const searchedItem = tooMany.find((x) => x.name === "調べた率");
        const selfItem = tooMany.find((x) => x.name === "自分で選んだ率");
        if (searchedItem && selfItem && searchedItem.numerator === selfItem.numerator)
          failures.push(`調べた率と自分で選んだ率が同じ分子（${searchedItem.numerator}）を使っている`);
      }
      // **数える入口が 3 つであること**（`default` と `link` は人が選んでいない）。
      //   **画面の計測の `ENTRIES` の部分集合であること**（列挙の外の字を数えない）。
      {
        const entry = G.SELF_CHOSEN_ENTRIES;
        if (!Array.isArray(entry)) failures.push("gate.mjs が 自分で選んだ入口 を出していない");
        else {
          for (const needed of ["map", "search", "here"])
            if (!entry.includes(needed)) failures.push(`自分で選んだ入口に ${needed} が無い`);
          for (const malformedTokens of ["default", "link"])
            if (entry.includes(malformedTokens)) failures.push(`自分で選んだ入口に ${malformedTokens} が入っている（⚠ 人が選んでいない）`);
          // **列挙は受け側（サーバー）から借りる**（ここで書き写さない）
          const enumeration = await import(join(ROOT, "server/events.js")).catch(() => null);
          if (!enumeration?.ENTRIES) failures.push("server/events.js の ENTRIES を読めない（⚠ 突き合わせられない）");
          else {
            const outside = entry.filter((x) => !enumeration.ENTRIES.has(x));
            if (outside.length) failures.push(`自分で選んだ入口が列挙の外を含む: ${outside.join("、")}`);
          }
          // **SQL も同じ 3 つを数えていること**（一覧だけ直して SQL を忘れると、黙ってずれる）
          for (const e of entry)
            if (!new RegExp(`'${e}'`).test(G.SQL ?? ""))
              failures.push(`gate.mjs の SQL が 入口 ${e} を数えていない`);
        }
      }
      // **`docs/adr/0010` の 100 を踏襲していること**（勝手に緩めない）
      if (G.MIN_DENOMINATOR?.["判定"] !== 100) failures.push(`判定の最小の分母が ${G.MIN_DENOMINATOR?.["判定"]}（⚠ 決めたのは 100）`);
      // **成長の線を持っていること**
      if (typeof G.stalledLines !== "number") failures.push("成長の線（止まっている線）を持っていない");
      // **成長の判定にも、最小の分子が在ること**（2026-10-10 に足した）。
      //
      // **実際に踏んだ**: **直近 14 日の外からの訪問が 1 件のとき、
      //   1 ÷ 14 = 0.07 を線（0.5）と比べて「止まっている」と断じ、
      //   そこから「流入を増やす手だけを採る」という唯一の行動指示を出していた。**
      // **健康側には最小の分母があるのに、成長側には無かった。**
      //   **`docs/adr/0010` が「小さい分母で次の判断を決めない」と書いている。**
      // **見るのは、分子を動かしたときに判定が変わる形**（字の有無だけでは見えない）。
      if (typeof G.judgeGrowth !== "function")
        failures.push("gate.mjs が 成長を判定する を出していない（⚠ 成長の判定を外から試せない）");
      else {
        const tryCase = (recentCount) =>
          G.judgeGrowth({ externalVisits: 33, elapsedDays: 34, recentCount, recentDays: 14 });
        // **線の件数は、線から出していること**（書き写した定数だと、線を変えてもずれる）
        const countOnLine = Math.ceil(G.stalledLines * 14);
        if (tryCase(0).countOnLine !== countOnLine)
          failures.push(`成長の最小の分子が線から出ていない（線 ${G.stalledLines} × 14 = ${countOnLine} ／ 出たのは ${tryCase(0).countOnLine}）`);
        if (countOnLine < 2)
          failures.push(`成長の最小の分子が ${countOnLine} 件（⚠ 1 件で向きを決めることになる）`);
        // **0 件は観測なので言える**
        if (!/1 件も無い/.test(tryCase(0).verdict))
          failures.push(`外から 0 件のときに、⚠ そう言っていない: ${tryCase(0).verdict}`);
        // **ここが本体。****線に届かない分子で、向きを断じないこと**
        for (const n of [1, countOnLine - 1]) {
          const t = tryCase(n);
          if (t.verdict === "動いている")
            failures.push(`外から ${n} 件（線 ${countOnLine} 件の下）なのに「動いている」と言っている`);
          if (/止まって/.test(t.verdict))
            failures.push(`外から ${n} 件で「⚠ 止まっている」と断じている（⚠ 小さい分子で向きを決めない）: ${t.verdict}`);
          if (!/読めない/.test(t.verdict))
            failures.push(`外から ${n} 件なのに、⚠ 読めないと言っていない: ${t.verdict}`);
          if (t.insufficient !== countOnLine - n)
            failures.push(`あと何件かが合わない（${n} 件 → あと ${t.insufficient} ／ 正は ${countOnLine - n}）`);
        }
        // **届いたら動いていると言うこと**（でないと、何件でも読めないになる）
        if (tryCase(countOnLine).verdict !== "動いている")
          failures.push(`線（${countOnLine} 件）に届いたのに「動いている」と言わない: ${tryCase(countOnLine).verdict}`);
        if (tryCase(countOnLine).insufficient !== 0)
          failures.push("線に届いたのに、⚠ まだ足りないと言っている");
      }
      // **1 日あたりの分母が「経過した日数」であること**（2026-10-10 に直した）。
      //   **記録がある日だけを分母にすると、1 日あたりが過大に出る**
      //     （実測 2026-10-09: 33 ÷ 26 = 1.27 と出ていたが、経過は 34 日で 0.97）。
      if (!/elapsedDays/.test(G.SQL ?? ""))
        failures.push("gate.mjs の SQL が elapsedDays を取っていない（⚠ 1 日あたりの分母が、記録のある日になる）");
      // **共有のループを、倍率で出さないこと**（2026-10-10 に足した）。
      //
      // **実際に踏んだ**: **「共有された 10 件 ／ 共有リンクで開かれた 23 件（2.3 倍）」と
      //   出していた。****23 は `entry_point='link'` の本数で、開かれた数ではない。**
      //   **`link` は「URL に場所が入っていた」だけ**（サイト内で深掘りへ進むたび付く）。
      //   **実測（2026-10-10・全期間 80 訪問）**: **`link` で始まった訪問は 2 件。**
      //   **この「2.3 倍」を根拠に「共有のループは回っている」と、実際に判断していた。**
      if (typeof G.readShares !== "function")
        failures.push("gate.mjs が 共有を読む を出していない（⚠ 共有の読み方を外から試せない）");
      else {
        // **倍率を返さないこと**（鍵の名前で見る。割った数を 1 つも持たない）
        const r = G.readShares({ share: 10, withPlaceInternal: 1, withPlaceDirect: 1, withPlaceExternal: 0 });
        const fontScale = Object.keys(r).filter((k) => /倍|率|ratio|times|multiple|rate$/i.test(k));
        if (fontScale.length) failures.push(`共有を読む が倍率を返している（${fontScale.join("、")}）`);
        // **外から 0 件で direct が在るときは、「読めない」と言うこと**
        if (!/読めない/.test(r.verdict))
          failures.push(`外から 0 件・direct 1 件なのに、⚠ 読めないと言っていない: ${r.verdict}`);
        if (/回っている|届いている/.test(r.verdict))
          failures.push(`共有のループが回っていると言っている: ${r.verdict}`);
        // **どちらも 0 件なら、1 件も無いと言うこと**（これは観測なので言える）
        const noneAtAll = G.readShares({ share: 10, withPlaceInternal: 5, withPlaceDirect: 0, withPlaceExternal: 0 });
        if (!/1 件も無い/.test(noneAtAll.verdict))
          failures.push(`外から 0 件・direct 0 件のときに、⚠ そう言っていない: ${noneAtAll.verdict}`);
        // **外から在るときは、件数を言うこと**
        const present = G.readShares({ share: 10, withPlaceInternal: 1, withPlaceDirect: 2, withPlaceExternal: 3 });
        if (!/3 件/.test(present.verdict)) failures.push(`外から 3 件なのに、⚠ 件数を言っていない: ${present.verdict}`);
        // **サイト内の移動を、外から開かれた件数に混ぜていないこと**
        if (present.openedExternally !== 3 || present.internalMoves !== 1)
          failures.push(`サイト内の移動と、⚠ 外から開かれた件数が混ざっている（${JSON.stringify(present)}）`);
      }
      // **「場所つき URL で始まった訪問」は、訪問の最初の入口で見ること。**
      //   **行の `entry_point` をそのまま数えると、訪問の中で何度も数える**（23 本の正体）。
      if (!/訪問の最初の入口/.test(G.SQL ?? ""))
        failures.push("gate.mjs の SQL が 訪問の最初の入口 で結んでいない（⚠ 行のまま数えると本数になる）");
      // **`stats` と同じ所から借りていること**（定義を 2 つ持たない）
      if (!/buildEntry/.test(src))
        failures.push("gate.mjs が、⚠ usage-db の buildEntry を使っていない（⚠ 定義が 2 つになる）");
      // **窓（`--since`）を、黙って既定に落とさないこと**（2026-10-10 に足した）。
      //   **渡し方を間違えたまま既定の 14 日で数えると、違う窓の数字を出す**（`CLAUDE.md` §6）。
      //   **線は窓の長さに合わせて伸びること**（固定の 7 件だと、短い窓で必ず「届かない」）。
      if (typeof G.parseWindow !== "function")
        failures.push("gate.mjs が 窓を読む を出していない（⚠ 窓の決め方を外から試せない）");
      else {
        const today = new Date("2026-10-10T00:00:00Z");
        const defaults = G.parseWindow([], today);
        if (defaults.days !== 14) failures.push(`窓の既定が ${defaults.days} 日（⚠ 14 日のはず）`);
        if (defaults.error) failures.push(`何も渡していないのに誤りと言う: ${defaults.error}`);
        // **始めの日も入れて数えること**（当日に打ったなら 1 日）
        const sameDay = G.parseWindow(["--since=2026-10-10"], today);
        if (sameDay.days !== 1) failures.push(`当日の窓が ${sameDay.days} 日（⚠ 1 日のはず）`);
        const tenDays = G.parseWindow(["--since=2026-10-01"], today);
        if (tenDays.days !== 10) failures.push(`2026-10-01 からの窓が ${tenDays.days} 日（⚠ 10 日のはず）`);
        if (!/2026-10-01/.test(tenDays.SQL ?? "")) failures.push(`窓の SQL がその日を指していない: ${tenDays.SQL}`);
        // **渡し方が違うものは、誤りと言うこと**（既定に落とさない）
        for (const offenders of ["--since=2026/10/01", "--since=10-01", "--since=2026-13-45", "--since=2099-01-01"]) {
          const w = G.parseWindow([offenders], today);
          if (!w.error) failures.push(`${offenders} を受け入れている（⚠ 窓 ${w.name}）`);
        }
        // **先の日と言うときは、今日が何日かを添えること**（2026-10-10 に足した）。
        //   **自分で躓いた**: **出した日を渡して「先の日」と言われ、理由が分からなかった。**
        const linkTarget = G.parseWindow(["--since=2026-10-11"], today);
        if (!/2026-10-10/.test(linkTarget.error ?? ""))
          failures.push(`先の日のとき、⚠ 今日が何日かを言っていない: ${linkTarget.error}`);
        // **線が窓の長さに合わせて伸びること**
        const short = G.judgeGrowth({ externalVisits: 33, elapsedDays: 34, recentCount: 0, recentDays: 10 });
        if (short.countOnLine !== Math.ceil(G.stalledLines * 10))
          failures.push(`10 日の窓の線が ${short.countOnLine} 件（⚠ ${Math.ceil(G.stalledLines * 10)} 件のはず）`);
      }
      // 入口の値から数える行のそばで、思い出しただけの訪問も入りうると断っていること。いつからかも言う（数をその日をまたいで比べないため）。
      //   本物を走らせて、出た字で見る。npx は偽物で、PATH にはそれしか無い（本番の DB へは届かない）。
      //   node は実体（execPath）で起こす。版を切り替える道具の中継だと、PATH に本物の npx の場所を足す。
      //   それでも本物に当たったときのために、鍵の無い HOME と、外へ出ない設定を渡す。
      {
        const provisional = await mkdtemp(join(tmpdir(), "konjaku-gate-"));
        try {
          const row = { visit: 79, searchedVisits: 59, selfChosenVisits: 32, verdict: 455, deepVisits: 14, share: 10, save: 3,
            visitsWithPlace: 2, withPlaceInternal: 1, withPlaceDirect: 1, withPlaceExternal: 0, visitsWithoutEntry: 18,
            externalVisits: 33, firstDay: "2026-09-06", elapsedDays: 34, recordedDays: 26, recentExternalVisits: 1 };
          await writeFile(join(provisional, "npx"), `#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify([{ results: [row] }]))});\n`, { mode: 0o755 });
          const r = spawnSync(process.execPath, [P], { env: { PATH: provisional, HOME: provisional, npm_config_offline: "true" }, encoding: "utf8", timeout: 20000 });
          const actual = (r.stdout ?? "").split("\n");
          const note = actual.filter((x) => /^\s*※/.test(x));
          if (r.status !== 0) failures.push(`用意した入力で gate が終わらない: ${r.stdout}${r.stderr}`);
          else {
            if (note.length !== 1 || !/思い出しただけの訪問も入る/.test(note[0]) || !/2026-12-29 から/.test(note[0]))
              failures.push(`入口の値の断りが、1 回だけ出ていない（${note.length} 回）: ${note.join(" ／ ")}`);
            // 印が付くのは、入口の値から数える 2 行だけ。数も用意した入力のまま出ること
            const mark = actual.filter((x) => /※/.test(x) && !/^\s*※/.test(x));
            if (mark.length !== 2 || !/自分で選んだ率\s+32\/79\s+40\.5%/.test(mark[0]) || !/場所つき URL で始まった訪問\s+2 件 \/ 訪問 79 件/.test(mark[1]))
              failures.push(`※ の付く行か、その数が違う: ${mark.map((x) => x.trim()).join(" ／ ")}`);
          }
        } finally { await rm(provisional, { recursive: true, force: true }); }
      }
    }
  }
  failures.length ? bad(failures.join(" ／ "))
              : ok("成長と健康を、⚠ 分母と閾値に照らして判定する（⚠ 足りなければ、まだ言えないと言う）");
}

// ---------- 計測が読めなかったとき、読めたことにしない ----------
head("計測が読めなかったとき");
// 実際に踏んだ（2026-12-30）。ログインしていない端末で 7 本とも読めなかったのに、「やり直して通った」と 7 回出た。
//   本物の stats と gate を走らせて、出た字と、叩いた回数で見る。
//   npx は偽物で、PATH にはそれしか無い（本番の DB へは届かない）。偽物は、呼ばれるたびに控えを 1 行足し、台本の順に返す。
{
  const failures = [];
  const goodValue = { output: JSON.stringify([{ results: [{ visit: 79, searchedVisits: 59, selfChosenVisits: 32, verdict: 455, deepVisits: 14,
    share: 10, save: 3, visitsWithPlace: 2, withPlaceInternal: 1, withPlaceDirect: 1, withPlaceExternal: 0, visitsWithoutEntry: 18,
    externalVisits: 33, firstDay: "2026-09-06", elapsedDays: 34, recordedDays: 26, recentExternalVisits: 1 }] }]) };
  const malformedTokens = { wrongValue: "偽の通信の失敗", last: 1 };
  const notLoggedIn = { wrongValue: "In a non-interactive environment, it's necessary to set a CLOUDFLARE_API_TOKEN environment variable for wrangler to work.", last: 1 };
  const noResult = { output: JSON.stringify([{ success: false }]) };

  // 台本が尽きたら、最後の 1 つを返し続ける
  const execute = async (tools, script) => {
    const provisional = await mkdtemp(join(tmpdir(), "konjaku-stats-"));
    try {
      const callLog = join(provisional, "calls");
      await writeFile(join(provisional, "npx"), `#!${process.execPath}
const fs = require("node:fs"), cache = ${JSON.stringify(callLog)}, script = ${JSON.stringify(script)};
const n = fs.existsSync(cache) ? fs.readFileSync(cache, "utf8").length : 0;
fs.appendFileSync(cache, "x");
const 返 = script[Math.min(n, script.length - 1)];
if (返.output) console.log(返.output);
if (返.wrongValue) console.error(返.wrongValue);
process.exitCode = 返.last ?? 0;
`, { mode: 0o755 });
      const r = spawnSync(process.execPath, [join(ROOT, "scripts", tools)],
        { env: { PATH: provisional, HOME: provisional, npm_config_offline: "true" }, encoding: "utf8", timeout: 30000 });
      return { text: `${r.stdout ?? ""}${r.stderr ?? ""}`, last: r.status,
               times: existsSync(callLog) ? (await readFile(callLog, "utf8")).length : 0 };
    } finally { await rm(provisional, { recursive: true, force: true }); }
  };

  const requestCount = (await import(join(ROOT, "scripts", "stats.mjs"))).__test.query.length;
  // [道具, 場面, 台本, 叩く回数, 終了コード, { 字: 出る回数 }]
  const passed = "やり直して通った", lacking = "本を読めなかった", needed = "ログインが要る", zero = "（0 件）";
  const scene = [
    ["stats.mjs", "全部通る", [goodValue], requestCount, 0, { [passed]: 0, [lacking]: 0, [needed]: 0 }],
    ["stats.mjs", "全部失敗", [malformedTokens], requestCount * 2, 1, { [passed]: 0, [`${requestCount} 本のうち ${requestCount} ${lacking}`]: 1, "偽の通信の失敗": requestCount, [zero]: 0 }],
    ["stats.mjs", "1 本目だけ、やり直しで通る", [malformedTokens, goodValue], requestCount + 1, 0, { [`${passed}: 1.`]: 1, [passed]: 1, [lacking]: 0 }],
    ["stats.mjs", "1 本目はやり直しで通り、2 本目は 2 回とも失敗", [malformedTokens, goodValue, malformedTokens, malformedTokens, goodValue], requestCount + 2, 1,
      { [`${passed}: 1.`]: 1, [passed]: 1, [`${requestCount} 本のうち 1 ${lacking}`]: 1, [zero]: 0 }],
    ["stats.mjs", "ログインしていない", [notLoggedIn], 1, 1, { [needed]: 1, [passed]: 0, [zero]: 0 }],
    ["stats.mjs", "返りに結果が無い", [noResult], requestCount * 2, 1, { [`${requestCount} 本のうち ${requestCount} ${lacking}`]: 1, [passed]: 0, [zero]: 0 }],
    ["gate.mjs", "全部通る", [goodValue], 1, 0, { [passed]: 0, "読めなかった": 0 }],
    ["gate.mjs", "全部失敗", [malformedTokens], 2, 1, { [passed]: 0, "読めなかった": 1, "偽の通信の失敗": 1 }],
    ["gate.mjs", "やり直しで通る", [malformedTokens, goodValue], 2, 0, { [passed]: 1, "読めなかった": 0 }],
    ["gate.mjs", "ログインしていない", [notLoggedIn], 1, 1, { [needed]: 1, [passed]: 0 }],
    ["gate.mjs", "返りに結果が無い", [noResult], 2, 1, { "読めなかった": 1, [passed]: 0 }],
  ];
  for (const [tools, name, script, times, last, texts] of scene) {
    const r = await execute(tools, script);
    const differences = [];
    if (r.times !== times) differences.push(`叩いた回数が ${r.times}（${times} のはず）`);
    if (r.last !== last) differences.push(`終了コードが ${r.last}（${last} のはず）`);
    for (const [text, n] of Object.entries(texts)) {
      const actual = r.text.split(text).length - 1;
      if (actual !== n) differences.push(`「${text}」が ${actual} 回（${n} 回のはず）`);
    }
    if (differences.length) failures.push(`${tools}「${name}」: ${differences.join("、")}`);
  }
  failures.length ? bad(`計測が読めなかったときの言い方が違う: ${failures.join(" ／ ")}`)
    : ok(`計測が読めなかったら、読めたとも 0 件とも言わない（偽の wrangler で ${scene.length} 場面。ログインは 1 回だけ言う）`);
}

// ---------- 7. 外部から来た文字列を HTML として実行させない ----------
head("7. 外部から来た文字列");
// 実際に踏んだ（2026-08-15）。配信物は一切変えず、応答だけ差し替えて広島を開くと、
// ev タイル1枚のラベル `<img src=x onerror="...">` が一覧で 8 回・寄せた先（#fx）で 2 回、
// 合計 10 回発火した。Wikidata のラベルは誰でも編集できる CC0 の第三者データで、
// 地理院の住所検索の応答も、OSM のタグ（種別・建設年）も、こちらが中身を保証できない。
//
// ここで見られることには限りがある。
//   `const l=x.label` のように一度変数へ写してから埋める形は、この検査を素通りする。
//   静的に外部由来を追い切ることはできないので、**「漏れが無いことを確かめた」とは言わない**。
//   実際の担保は、実描画の4件（応答を差し替えて発火 0 を見る）。
//   ここが見るのは「外部の応答が最初に入る受け皿を、HTML の中に生で書いていないか」だけ。
{
  // ---- JS を舐めて、テンプレート文字列と その ${…} を拾う ----
  // 文字列・コメント・正規表現リテラルを飛ばす。飛ばさないと `/"/g` の " から先を
  //   文字列と読んで、テンプレートの範囲がずれる（試作で実際にずれた）。
  const REGEX_OK = /[(,=:[!&|?{};+\-*%~^<>]$/;
  function templates(src) {
    const out = [];
    const skipStr = (k) => {
      const q = src[k]; k++;
      while (k < src.length) {
        if (src[k] === "\\") { k += 2; continue; }
        if (src[k] === q) return k;
        k++;
      }
      return k;
    };
    const skipRe = (k) => {                       // k は "/" の位置
      let j = k + 1, cls = false;
      while (j < src.length) {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        else if (src[j] === "\n") return k;       // 改行まで閉じなければ、割り算だった
        else if (src[j] === "/" && !cls) return j;
        j++;
      }
      return k;
    };
    function scanTemplate(start) {                // src[start] === "`"
      let j = start + 1;
      const holes = [];
      while (j < src.length) {
        const c = src[j];
        if (c === "\\") { j += 2; continue; }
        if (c === "`") return { start, end: j, holes };
        if (c === "$" && src[j + 1] === "{") {
          const end = scanHole(j + 2);
          holes.push({ at: j + 2, text: src.slice(j + 2, end) });
          j = end + 1; continue;
        }
        j++;
      }
      return { start, end: src.length - 1, holes };
    }
    function scanHole(k) {                        // ${ の中身の終わり（対応する }）を返す
      let depth = 1, prev = "{";
      while (k < src.length) {
        const c = src[k];
        if (c === "`") { k = scanTemplate(k).end + 1; prev = "s"; continue; }
        if (c === '"' || c === "'") { k = skipStr(k) + 1; prev = "s"; continue; }
        if (c === "/" && REGEX_OK.test(prev)) { const e = skipRe(k); if (e > k) { k = e + 1; prev = "s"; continue; } }
        if (c === "{") depth++;
        else if (c === "}") { depth--; if (!depth) return k; }
        if (!/\s/.test(c)) prev = c;
        k++;
      }
      return k;
    }
    let i = 0, prev = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i) + 2; continue; }
      if (c === '"' || c === "'") { i = skipStr(i) + 1; prev = "s"; continue; }
      if (c === "`") { const t = scanTemplate(i); out.push(t); i = t.end + 1; prev = "s"; continue; }
      if (c === "/" && REGEX_OK.test(prev)) { const e = skipRe(i); if (e > i) { i = e + 1; prev = "s"; continue; } }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
    return out;
  }

  // ---- 外部の応答が最初に入る受け皿 ----
  // ここに無い名前は見ていない。新しい外部データを描くときは、受け皿をここに足す。
  // **2026-09-01 に v0.1.0 の実態へ書き直した**（`docs/adr/0080`）。
  //   **3D の画面は本番から消えた。****かわりに保存一覧画面が受け皿を持つ。**
  //   **くわしく画面はここに入れない。****あれは `textContent` で組んでいる**
  //     （碑の名・災害名・種別。HTML を組み立てていないので、esc() の対象外）。
  //     **`innerHTML` へ移したら、ここに足すこと。**
  const DOORS = {
    "pages/top.js": {
      nm: "地形分類の区分名（地理院の応答）",
      v:  "町名（地理院の逆ジオコーディングの応答）",
    },
    "pages/saved-page.js": {
      r: "保存した記録（地名が入る。⚠ 別の端末から受け取ったものも通る）",
    },
  };
  const TAG = /<[a-zA-Z/!]/;                       // このテンプレートは HTML を組み立てている
  // esc( / escUrl( の引数の中にいるか
  const escSpans = (t) => {
    const out = [];
    for (const m of t.matchAll(/\besc(?:Url)?\(/g)) {
      let k = m.index + m[0].length, depth = 1;
      while (k < t.length && depth > 0) {
        if (t[k] === "(") depth++;
        else if (t[k] === ")") depth--;
        k++;
      }
      out.push([m.index + m[0].length, k]);
    }
    return out;
  };

  for (const [file, doors] of Object.entries(DOORS)) {
    if (!src[file]) { bad(`${file} が読めない（外部由来の検査が何も見ていない）`); continue; }
    const blocks = file.endsWith(".html")
      ? [...src[file].matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])
      : [src[file]];
    const raws = [], names = Object.keys(doors);
    const re = new RegExp(`(^|[^\\w$.])(${names.join("|")})\\.`, "g");
    let holes = 0;
    for (const code of blocks) {
      for (const t of templates(code)) {
        if (!TAG.test(code.slice(t.start, t.end + 1))) continue;   // HTML でないものは対象外
        for (const h of t.holes) {
          holes++;
          const spans = escSpans(h.text);
          for (const m of h.text.matchAll(re)) {
            const at = m.index + m[1].length;
            if (spans.some(([s, e]) => at >= s && at < e)) continue;
            raws.push(`${file}:${code.slice(0, h.at + at).split("\n").length} ${m[2]}.…（${doors[m[2]]}）`);
          }
        }
      }
    }
    // 0 件で緑にしない。走査が壊れて何も見つけられなくなったとき、
    //   「esc() を通っている」と報告するのがいちばん危ない。
    if (!holes)
      bad(`${file}: HTML を組み立てている場所が1つも見つからない（この検査が何も見ていない）`);
    else raws.length
      ? bad(`外部から来た文字列が、esc() を通らずに HTML に入っている: ${raws.join(" / ")}`)
      : ok(`${file}: HTML を組み立てる ${holes} 箇所で、外部の受け皿（${names.join(" / ")}）は esc() を通っている`);
  }

  // esc() は1か所にしかない（掟: 同じ問いに答える実装を2つ持たない）。
  // 読み込み忘れは「起動時に丸ごと落ちる」形で出る。ページごとに見る。
  // **外から来た字を描く画面だけ**（2026-09-01。`docs/adr/0080`）。
  //   **前は index / peel の 2 枚を名指ししていた。****`/peel` は本番から消えた。**
  //   **名指しをやめ、「esc() を呼ぶ JavaScript を読む画面」から求める**
  //     （名指しは、画面が増えたときに黙って見落とす）。
  {
    const needed = htmlFiles.filter((f) => {
      const js = scriptsOf(src[f]);
      return js.some((n) => n !== "text/escape-html.js" && /\besc\s*\(/.test(src[n] ?? ""));
    });
    needed.length === 0 && bad("esc() を使う画面が 1 枚も見つからない（⚠ この検査が何も見ていない）");
    for (const f of needed)
      scriptsOf(src[f]).includes("text/escape-html.js")
        ? ok(`${f} → escape-html.js`)
        : bad(`${f}: esc() を使う JavaScript を読むのに、⚠ escape-html.js を読み込んでいない`);
  }
  {
    // 手で書いた部分的なエスケープを増やさない。
    //   当時の 3D の画面は `replace(/"/g,"&quot;")` を持っていて、" だけを直し `<` は素通ししていた。
    //   同じ問いに答える実装が2つあると、片方だけが直る（掟: 同じ問いに答える実装を2つ持たない）。
    //   scripts/ も見る。" を替えない写しが在り、属性に入れると破れる形だった。
    const written = { ...src, ...Object.fromEntries(readdirSync(join(ROOT, "scripts")).filter((f) => f.endsWith(".mjs"))
      .map((f) => [`scripts/${f}`, readFileSync(join(ROOT, "scripts", f), "utf8")])) };
    const hand = Object.keys(written)
      .filter((f) => f !== "text/escape-html.js" && /replace(?:All)?\([^)]{0,40}&(?:[a-z]+|\#\d+);|["'][<>&"]["']\s*:\s*["']&/.test(written[f]));
    hand.length
      ? bad(`手書きのエスケープが残っている: ${hand.join(", ")}（escape-html.js の esc() に寄せること）`)
      : ok("エスケープの実装は escape-html.js の1か所だけ");
  }

  // **外から来た字を、HTML として解釈させていないか**（2026-09-02）。
  //   **微地形区分（J-SHIS の JNAME）を画面に描く。****`textContent` でしか描かない。**
  //   **`esc()` を通すより強い**（そもそも解釈させない）。**崩したら落ちる。**
  {
    const t = src["pages/deep.js"] ?? "";
    const i = t.indexOf("async function drawGround");
    const j = t.indexOf("\n  }", i);
    const inside = i < 0 ? "" : t.slice(i, j);
    i < 0
      ? bad("drawGround が無い（⚠ この検査が何も見ていない）")
      // **空にするだけ（`= ""`）は許す。****止めたいのは、字を HTML として入れること。**
      : [...inside.matchAll(/\.innerHTML\s*=\s*([^;\n]+)/g)].some((m) => m[1].trim() !== '""')
        ? bad("地盤と揺れの描画が innerHTML を使っている（⚠ textContent で描くこと）")
        : ok("地盤と揺れは textContent でしか描かない（⚠ 外から来た字を HTML にしない）");
  }

  // 外部の相手が増えたら、この節を見直させる。
  //   応答の文字列を描く相手が増えたのに、エスケープを通さずに足すのが、実際に踏んだ型だった。
  // **2026-09-01 に v0.1.0 の実態へ合わせた**（`docs/adr/0080`）。
  //   **消したのは、β 版だけが話していた相手**（Wikidata ／ Overpass ／ 検索エンジン）。
  //   **足したのは `mreversegeocoder.gsi.go.jp`**（逆ジオコーディング。町名を描く → esc）。
  const HOSTS = [
    "cyberjapandata.gsi.go.jp",       // タイル（画素だけ。文字列は描かない）
    "msearch.gsi.go.jp",              // 住所検索（地名を描く → esc）
    "mreversegeocoder.gsi.go.jp",     // 逆ジオコーディング（町名を描く → esc）
    // ↓ こちらから開くだけの相手（応答を描かない）
    "maps.gsi.go.jp", "www.gsi.go.jp", "disaportal.gsi.go.jp",
    "github.com", "konjaku.hidetzu.work",
    // **配信元の資料**（2026-09-02）。**プライバシーポリシーが根拠として指している。**
    //   **こちらから開くだけ。****応答は描かない。**
    //   **画面に差し込まれる集計の本体は `static.cloudflareinsights.com` だが、
    //     それは配信側が入れるもので、この repo には無い**（だから表に載らない）。
    "developers.cloudflare.com",
    // **地盤と揺れ**（2026-09-02。`docs/adr/0088`）。**微地形区分の字を描く。**
    //   **`textContent` でしか描かない**（`innerHTML` を使わない）。
    //   **`esc()` を通すのではなく、そもそも HTML として解釈させない。**
    "www.j-shis.bosai.go.jp",
  ];
  {
    const seen = new Set();
    for (const f of [...htmlFiles, ...jsFiles])
      for (const m of src[f].matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) seen.add(m[1]);
    const extra = [...seen].filter((h) => !HOSTS.includes(h));
    extra.length
      ? bad(`公開物に、表に無い外部の相手が増えている: ${extra.join(", ")}`
          + `（応答の文字列を描くなら esc() を通したうえで、上の表に足すこと）`)
      : ok(`公開物が名指ししている外部の相手は ${seen.size} 件（表のとおり）`);
  }
}

// **外に出す文に、作業環境のことを書いていないか**（2026-08-26。`.claude/rules/git.md`）。
//
// **このリポジトリは公開されている。****コミット本文も PR も Issue も、誰でも読める。**
// 実際に踏んだ（2026-08-26）: **AI の作業セッションの URL が、
//   コミット本文 85 件・PR 本文 84 件・Issue 本文 3 件・コメント 14 件に入っていた**
//   （7 セッションぶん）。**道具の既定がそう書くようになっていたため、誰も止めなかった。**
// **消すのに履歴の書き換えと force push が要った。****それでも、古い commit は
//   SHA を知っていれば読めるまま残る**（実測: 認証なしで status=200）。**出す前に止める。**
//
// **見るのは 2 か所。****片方だけでは足りない**（消すときも 2 か所だった）:
//     追跡ファイルの中身   `git ls-files`
//     コミット本文         `git log`
//
// **`CLAUDE.md` の規則そのものを拾わない。**あちらは伏せ字で書いてある。
//   **ここが見るのは、本物の ID が続いている形だけ**（`session_` ＋ 英数 8 文字以上）。
//   形の決まりは、commit と push の前に止める道具と同じ物を読む。ここは、すり抜けた物の警報。
head("外に出す文");
{
  const { execFileSync: exS } = await import("node:child_process");
  const git = (args) => exS("git", args, { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });

  // ---- 追跡ファイルの中身 ----
  {
    let files = [];
    try { files = git(["ls-files"]).split("\n").filter(Boolean); }
    catch { bad("git ls-files が使えない（⚠ この検査が何も見ていない）"); }
    const hit = [];
    for (const f of files) {
      let buf; try { buf = await readFile(join(ROOT, f)); } catch { continue; }
      if (buf.includes(0)) continue;                       // バイナリは読まない
      if (SESSION_URL.test(buf.toString("utf8"))) hit.push(f);
    }
    if (!files.length) bad("追跡ファイルが 1 つも無い（⚠ この検査が何も見ていない）");
    else if (hit.length)
      bad(`作業セッションの URL が、配るファイルに入っている: ${hit.join("、")}`
        + `（⚠ 公開リポジトリ。⚠ .claude/rules/git.md）`);
    else ok(`追跡ファイルに作業セッションの URL は無い（${files.length} ファイルを見た）`);
  }

  // ---- コミット本文 ----
  // **浅い clone では、全部を見ていない。****そのときは「無い」と言わない**
  //   （`CLAUDE.md`「いちばん上の原則」: **確認できないことを「検査済み」と呼ばない**）。
  //   CI の静的検査は `fetch-depth: 0` で全部取っている。
  {
    let shallow = "false";
    try { shallow = git(["rev-parse", "--is-shallow-repository"]).trim(); } catch { /* 下で出る */ }
    let msgs = null;
    try { msgs = git(["log", "--all", "--format=%B%x00"]); } catch { /* 下で出る */ }
    // **件名だけでは足りない。****URL は本文の末尾に付いていた**ので、本文ごと見る
    const bodies = msgs === null ? [] : msgs.split("\0").filter((m) => m.trim());
    const leaked = bodies.filter((m) => SESSION_URL.test(m)).length;
    if (msgs === null) bad("git log が使えない（⚠ コミット本文を 1 つも見ていない）");
    else if (leaked)
      bad(`作業セッションの URL が、コミット本文に残っている（${leaked} 件 / ${bodies.length} 件中）`
        + `（⚠ 消すには履歴の書き換えが要る。⚠ .claude/rules/git.md）`);
    else if (shallow === "true")
      bad(`浅い clone なので、⚠ コミット本文を全部見ていない（見たのは ${bodies.length} 件だけ）`
        + `（⚠ fetch-depth: 0 で取り直す。⚠ ここで「無い」と言わない）`);
    else ok(`コミット本文に作業セッションの URL は無い（${bodies.length} 件を見た・浅い clone ではない）`);
  }
}
