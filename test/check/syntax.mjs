// 静的検査 — スクリプトの構文（⚠ **壊れたまま本番へ出さない**）
//
// ⚠ **`test/check.mjs` の「1. スクリプトの構文」と「9. 画面の言葉」から逐語で移しただけ**
//   （2026-08-25。hidetzu/konjaku#232 の 29 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//
// ⚠ **元の「1. スクリプトの構文」301 行のうち、⚠ 構文そのものは 31 行だった**
//   （⚠ 実測 2026-08-25）。⚠ **残りは 土地の区分 ／ SW の棚 ／ 部品の境界。**
//   ⚠ **それらは別の 1 本で、⚠ 行き先へ配る。**
//
// ⚠ **ここが守っているもの**:
//     画面の中の script    ⚠ インラインが構文として通るか
//     `worker.js` ほか     ⚠ **public/ の外にも、⚠ 壊れると本番が止まるコードがある**
//     外出しした `.js`     ⚠ 壊れると HTML 側が丸ごと止まる
//     読み込み忘れ         ⚠ `<script src>` が実在するか
//     テンプレートリテラル ⚠ **中の HTML コメントにバッククォートを入れない**
//                          （⚠ **画面が丸ごと消える**。⚠ 3 回踏んでいる）
//
// ⚠ **どれも「落ちない不具合」ではない。**⚠ **落ちるほうの不具合。**
//   ⚠ **それでも素通りしていた**（⚠ `worker.js` は丸ごと無検査だった）。
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { ROOT, ok, bad, head, src, TOP, pageSrc, htmlFiles, jsFiles } from "./lib.mjs";

// ---------- 1. スクリプトの構文 ----------
head("1. スクリプトの構文");
for (const f of htmlFiles) {
  const blocks = [...src[f].matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  let bads = 0;
  for (const [, code] of blocks) {
    try { new (async () => {}).constructor(code); }
    catch (e) { bads++; bad(`${f}: ${e.message}`); }
  }
  if (!bads) ok(`${f}（${blocks.length} ブロック）`);
}
// ⚠ public/ の外にも、壊れると本番が止まるコードがある。
//   worker.js（計測の受け口）に構文エラーを入れても「問題なし」で通っていた。
//   あとから足したサーバ側が、丸ごと無検査だった。
// ⚠ **`serve.js` は `scripts/serve.mjs` へ移した**（2026-08-22。Owner 判断）。
for (const f of ["worker.js", "scripts/serve.mjs"]) {
  // ESM も import も含むので、Function で包むのではなく node 自身に読ませる
  try { execFileSync(process.execPath, ["--check", join(ROOT, f)], { stdio: "pipe" }); ok(f); }
  catch (e) { bad(`${f}: ${String(e.stderr ?? e.message).split("\n").slice(0, 3).join(" ")}`); }
}
// 外出しした .js（verify.js / places.js）。壊れると HTML 側が丸ごと止まるのに、
// インラインしか見ていなかったので素通りしていた
for (const f of jsFiles) {
  try { new (async () => {}).constructor(src[f]); ok(f); }
  catch (e) { bad(`${f}: ${e.message}`); }
}
// 読み込み忘れの検知。places.js は index.html の検索が依存している
for (const f of htmlFiles) {
  const needs = [...pageSrc(f).matchAll(/\b(KonjakuPlaces|Konjaku)\./g)].map((m) => m[1]);
  const wants = new Set(needs.map((n) => (n === "KonjakuPlaces" ? "places.js" : "verify.js")));
  for (const w of wants)
    src[f].includes(`src="./${w}"`) ? ok(`${f} → ${w}`) : bad(`${f}: ${w} を読み込んでいない`);
}

{
  // ⚠ **テンプレートリテラルの中に書いた HTML コメントに、バッククォートを入れない。**
  //   バッククォートはそこで文字列を終わらせるので、続きが JS として読まれる。
  //   3 回踏んでいる（2026-08-17 に 2 回）。最後は「⚠ 中身は 〈backtick〉<i>〈backtick〉 だけ
  //   差し替える」というコメントで `i is not defined` になり、帯・判定・写真が丸ごと消えた。
  //   ⚠ 実描画は捕まえるが、それは画面を開いてからで、しかも**全部が落ちる**ので原因が遠い。
  //     ここで、書いた瞬間に落とす。
  // ⚠ **生の中身を見る。** `seen` は HTML コメントを落としたあとなので、
  //   そこを見ても一生見つからない（最初そう書いて、わざと壊しても緑のままだった）。
  const raw = TOP;
  // ⚠ <script> の中だけを見る。CSS や本文の HTML コメントは、
  //   バッククォートがあっても壊れない（文字列の中にいない）。
  const scripts = [...raw.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
  const bad2 = [...scripts.matchAll(/<!--[\s\S]*?-->/g)]
    .filter((m) => m[0].includes("`"))
    .map((m) => m[0].replace(/\s+/g, " ").slice(0, 70));
  bad2.length === 0
    ? ok("テンプレートリテラル内の HTML コメントに、バッククォートが無い")
    : bad(`HTML コメントにバッククォートがある（文字列がそこで切れる）: ${bad2.join(" ／ ")}`);
}

// ---------- ⚠ 見て決める材料を作る道具 ----------
// ⚠ **`scripts/visual-decision.mjs` は落ちない道具**（⚠ 検査ではない。ADR 0042）。
//   ⚠ **落ちないぶん、⚠ 引数の読み方が壊れても気づけない。**
//   ⚠ **実際に一度壊している**（⚠ `--size` を足す前、⚠ 一覧の先頭しか撮れなかった）。
//   ⚠ **道具自身の自己検査を、⚠ ここから呼ぶ**（⚠ ブラウザは立てない。⚠ 実測 40ms）。
//   ⚠ **4 幅は `.claude/skills/ui-ux-review` §0 が決めたもの。**⚠ **道具側で増やしていないことも見る。**
{
  const p = join(ROOT, "scripts/visual-decision.mjs");
  if (!existsSync(p)) bad("scripts/visual-decision.mjs が無い（見え方を絵で決める道具）");
  else {
    try {
      const out = execFileSync(process.execPath, [p, "--selftest"], { encoding: "utf8", timeout: 20000 });
      ok(`見て決める材料の道具は、引数を正しく読む（${out.trim().replace(/^✓ /, "")}）`);
    } catch (e) {
      // ⚠ **理由を出す。**⚠ **`stdout` だけ見て空になった**（2026-08-28。⚠ CI で実際に踏んだ）。
      //   ⚠ **読み込みで落ちると、⚠ 中身は `stderr` に出る**（⚠ `playwright` が無いジョブがある）。
      // ⚠ **手元の絶対パスを出さない**（⚠ CI のログは誰でも読める。`CLAUDE.md` §8-1）
      const why = [e.stdout, e.stderr, e.message].map((x) => String(x ?? "").trim())
        .filter(Boolean).join(" ／ ").replace(/\s+/g, " ")
        .replaceAll(ROOT, "<repo>").replace(/\/(home|Users)\/[^\s"']+/g, "<path>")
        .slice(0, 220);
      bad(`見て決める材料の道具の自己検査が落ちた: ${why || "（理由が出ていない）"}`);
    }
  }
}

// ---------- ⚠ 改善候補を出す道具 ----------
// ⚠ **`.claude/tools/improvement.mjs` も落ちない道具**（⚠ 検査ではない。ADR 0044）。
//   ⚠ **落ちないぶん、⚠ 判定が壊れても気づけない。**
//   ⚠ **判定は道具の中で 1 つの関数になっており、⚠ 自己検査はそれを呼ぶ**
//     （⚠ **写すと素通りする。**⚠ **実際に踏んだ**: 2026-08-28。⚠ 本体を壊しても緑だった）。
//   ⚠ **`gh` を叩かない。**⚠ **ネットに触らない**（⚠ 実測 21ms）。
{
  const p = join(ROOT, ".claude/tools/improvement.mjs");
  if (!existsSync(p)) bad(".claude/tools/improvement.mjs が無い（作業の記録を振り返る道具）");
  else {
    try {
      const out = execFileSync(process.execPath, [p, "--selftest"], { encoding: "utf8", timeout: 20000 });
      ok(`改善候補を出す道具の判定は生きている（${out.trim().replace(/^✓ /, "")}）`);
    } catch (e) {
      // ⚠ **手元の絶対パスを出さない**（`CLAUDE.md` §8-1）
      const why = [e.stdout, e.stderr, e.message].map((x) => String(x ?? "").trim())
        .filter(Boolean).join(" ／ ").replace(/\s+/g, " ")
        .replaceAll(ROOT, "<repo>").replace(/\/(home|Users)\/[^\s"']+/g, "<path>")
        .slice(0, 220);
      bad(`改善候補を出す道具の自己検査が落ちた: ${why || "（理由が出ていない）"}`);
    }
  }
}

// ---------- ⚠ 端末をまたぐときの大きさを測る走者 ----------
// ⚠ **`scripts/handoff-size.mjs` は落ちない走者**（⚠ 検査ではない。ADR 0048）。
//   ⚠ **ADR 0048 が、⚠ この走者の出力を根拠にしている**
//     （⚠ 「50 件までは URL に収まる」＝ ⚠ **サーバも識別子も要らない**、という判断）。
//   ⚠ **壊れたら、⚠ ADR の根拠が黙って変わる。**
//   ⚠ **数字は ADR に書き写していない。**⚠ **走らせて出す**（`CLAUDE.md` §6）。
//   ⚠ **最初、⚠ 同じ記録を 50 件並べて測っていた**（⚠ 圧縮が効きすぎて 170 文字になった）。
//     ⚠ **自己検査は、⚠ そこも見る。**
{
  const p = join(ROOT, "scripts/handoff-size.mjs");
  if (!existsSync(p)) bad("scripts/handoff-size.mjs が無い（合言葉の荷物の大きさを測る走者）");
  else {
    try {
      const out = execFileSync(process.execPath, [p, "--selftest"], { encoding: "utf8", timeout: 20000 });
      ok(`端末をまたぐ大きさの走者は生きている（${out.trim().replace(/^✓ /, "")}）`);
    } catch (e) {
      // ⚠ **手元の絶対パスを出さない**（`CLAUDE.md` §8-1）
      const why = [e.stdout, e.stderr, e.message].map((x) => String(x ?? "").trim())
        .filter(Boolean).join(" ／ ").replace(/\s+/g, " ")
        .replaceAll(ROOT, "<repo>").replace(/\/(home|Users)\/[^\s"']+/g, "<path>")
        .slice(0, 220);
      bad(`端末をまたぐ大きさの走者の自己検査が落ちた: ${why || "（理由が出ていない）"}`);
    }
  }
}

// ⚠ **「点をどれだけ配っているか」の走者は落とした**（2026-09-01。`docs/adr/0080`）。
//   ⚠ **数えていたのは β 版の事物（Wikidata の `ev/`）。**⚠ **本番から消えた。**
//   ⚠ **ADR 0049 の前提（情報がある場所にピンを出す）も、⚠ β 版の画面の話。**

// ---------- ⚠ 手元で配るサーバ ----------
// ⚠ **`/%` を 1 回受けただけで、⚠ `scripts/serve.mjs` がプロセスごと落ちていた**（2026-12-29）。
//   ⚠ **住所を読む行が、⚠ 失敗を受ける所の外にあった。**
// ⚠ **本物を起こして送る。**⚠ **1 通りごとに、⚠ 次のふつうの要求にも答えることを見る。**
//   ⚠ **配る先は、⚠ その場で作った仮の場所**（⚠ `public/` の中身に左右されない）。
//   ⚠ **外へは出ない。**⚠ **ポートは空きを取る。**⚠ **起こしたものは必ず止める。**
{
  const 仮 = mkdtempSync(join(tmpdir(), "konjaku-serve-"));
  mkdirSync(join(仮, "public"));
  writeFileSync(join(仮, "public", "index.html"), "入口");
  writeFileSync(join(仮, "public", "場所.html"), "場所の頁");
  writeFileSync(join(仮, "outside.html"), "外の頁");
  const port = await new Promise((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const n = s.address().port;
      s.close(() => done(n));
    });
  });
  // ⚠ **`fetch` を使わない**（⚠ 送る前に住所を直すので、⚠ `//` や `/../` がそのまま届かない）
  const 送る = (path, host = "127.0.0.1") => new Promise((done) => {
    const q = request({ host, port, path, agent: false, timeout: 5000 }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (d) => { body += d; })
        .on("end", () => done(`${res.statusCode} ${body}`));
    });
    q.on("timeout", () => q.destroy(new Error("待っても返らない")));
    q.on("error", (e) => done(`答えない（${e.code ?? e.message}）`));
    q.end();
  });
  const server = spawn(process.execPath, [join(ROOT, "scripts/serve.mjs")], {
    env: { ...process.env, PORT: String(port), SERVE_ROOT: relative(ROOT, join(仮, "public")) },
    stdio: "ignore",
  });
  const 終わり = new Promise((done) => server.once("close", done));
  try {
    let 起きた = "";
    for (let i = 0; i < 100 && 起きた !== "200 入口" && server.exitCode === null; i++) {
      起きた = await 送る("/");
      if (起きた !== "200 入口") await new Promise((r) => setTimeout(r, 50));
    }
    if (起きた !== "200 入口") bad(`手元のサーバが起きない: ${起きた}`);
    else {
      // ⚠ **先に、⚠ 働いているものを見る**（⚠ 落ちたあとだと、⚠ 何が壊れたか分からない）
      const 頁 = await 送る(`/${encodeURIComponent("場所")}`);
      頁 === "200 場所の頁"
        ? ok("手元のサーバは、⚠ 正しい % 表記（日本語の名前）を配る")
        : bad(`手元のサーバが、⚠ 正しい % 表記の頁を配らない: ${頁}`);

      const 外 = [];
      for (const p of ["/../outside.html", "/..%2foutside.html", "/%2e%2e%2foutside.html"]) {
        const r = await 送る(p);
        if (r !== "404 not found") 外.push(`${p} → ${r}`);
      }
      外.length
        ? bad(`手元のサーバが、⚠ 配る先の外へ答えている: ${外.join(" ／ ")}`)
        : ok("手元のサーバは、⚠ 配る先の外へ出ない（3 通り）");

      const 違う = [], 読めない = ["/%", "/%zz", "/%E3%81", "//"];
      for (const p of 読めない) {
        const r = await 送る(p), 次 = await 送る("/");
        if (r !== "404 not found" || 次 !== "200 入口") 違う.push(`${p} → ${r}・次の / → ${次}`);
      }
      違う.length
        ? bad(`手元のサーバが、⚠ 読めない住所で止まる: ${違う.join(" ／ ")}`)
        : ok(`手元のサーバは、⚠ 読めない住所に 404 を返し、⚠ 次の要求にも答える（${読めない.length} 通り）`);

      // この PC からだけ開けること。自分の外向きのアドレスへ送るので、通信は機械の外へ出ない。
      //   外向きのアドレスが無い機械でも見られるように、127.0.0.2 も試す
      //   （Linux では、相手を絞らないサーバがここでも答える）。
      const 全部 = Object.values(networkInterfaces()).flat();
      const 外向き = 全部.filter((a) => !a.internal && !a.address.startsWith("fe80:")).map((a) => a.address);
      const 開いた = [];
      for (const h of [...外向き, "127.0.0.2"]) if (/^\d/.test(await 送る("/", h))) 開いた.push(h.includes(":") ? "IPv6" : "IPv4");
      開いた.length
        ? bad(`手元のサーバが、この PC の外から開けるアドレスで答えている（${開いた.join("・")}）`)
        : ok(`手元のサーバは、この PC の中からだけ開ける（外向きのアドレス ${外向き.length} 個と 127.0.0.2 では答えない）`);

      // localhost は ::1 にも引かれる。IPv6 が在る機械では、そちらでも開けること
      if (全部.some((a) => a.address === "::1")) {
        const 六 = await 送る("/", "::1");
        六 === "200 入口"
          ? ok("手元のサーバは、IPv6 の localhost（::1）でも開ける")
          : bad(`手元のサーバが、IPv6 の localhost（::1）で開けない: ${六}`);
      }
    }
  } finally {
    server.kill();
    await 終わり;
    rmSync(仮, { recursive: true, force: true });
  }
}
