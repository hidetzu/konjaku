// 出した v0.1.0 が、⚠ **本当にその内容で配られているか**を見る（`docs/adr/0070`）。
//
// ⚠ **「デプロイが成功した」は、⚠ 「出ている」ではない**（`CLAUDE.md` §1）。
//   ⚠ **配った実体を取り直して、⚠ 手元と突き合わせる。**
//
// ⚠ **`/version.json` は使えない。**⚠ あれは β 版の仕組みで、⚠ `public/` は持たない
//   （`docs/adr/0050`「引き継がない」）。⚠ **だから中身そのものを見る。**
//
// ⚠ **判定は `judge()` の 1 か所**。⚠ **静的検査がここを直に呼ぶ**ので、
//   ⚠ **「robots.txt は前に足されてよい」の主張が、⚠ 実際に効いているかを機械で見られる**
//   （⚠ ワークフローの中に bash で書いていたときは、⚠ 誰も確かめられなかった）。
//
// 待ち方は `次の手()` の 1 か所（2026-12-29 に変えた。`docs/adr/0070` の追記）。
//   出した直後は、新しい版と古い版が混ざって返る。一致したファイルが、次に古いほうへ戻ることもある。
//   だから回数で切らず、「全部のファイルが、続けて 2 回一致した」で通し、締め切りを過ぎたら落とす。
//
// 使い方:
//   node scripts/check-deploy.mjs --origin=https://… --cb=<commit>

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = join(ROOT, "public");

// ⚠ **配られないもの。**⚠ **Cloudflare が読み取って消費するので、⚠ URL としては 404 になる**
//   （⚠ 実測 2026-08-29: `konjaku.hidetzu.work/_headers` は 404）。
//   ⚠ **取れないことを「届いていない」と読むと、⚠ 嘘になる**（`CLAUDE.md` §1）。
export const NOT_SERVED = new Set(["_headers", "_redirects"]);

// ⚠ **前に足されることを許すもの。**⚠ **理由を必ず添える**（⚠ 空の許可を作らない）。
export const PREPENDED = new Map([
  ["robots.txt",
    "⚠ Cloudflare の Managed robots.txt が前に挿入される（zone 全体の設定で、こちらからは外せない）。"
    + "⚠ 検索よけは 2026-09-01 に外した"],
]);

/**
 * 1 ファイル分の判定。
 * ⚠ **`served` が `null` は「取れなかった」。**⚠ **「無い」と区別する**（`CLAUDE.md` §1）。
 * ⚠ 中身は latin1 で持つ（⚠ 1 バイト単位で比べるため）。
 */
export function judge(rel, local, served) {
  if (served === null) {
    return { ok: false, why: "⚠ 取れなかった（⚠ これは「配られていない」の証明ではない）" };
  }
  const allow = PREPENDED.get(rel);
  if (allow) {
    return served.includes(local)
      ? { ok: true, why: `手元の中身が丸ごと入っている（前に足されたぶんは許す。${allow}）` }
      : { ok: false, why: "⚠ 手元の中身が、配られたものの中に無い" };
  }
  return local === served
    ? { ok: true, why: "1 バイトも違わない" }
    : { ok: false, why: "⚠ 中身が違う" };
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p));
    else out.push(relative(DIR, p).split("\\").join("/"));
  }
  return out.sort();
}

// 待ち方の数。5 分は測って決めた数ではない（`docs/adr/0070` の追記）。
export const 要る続き = 2;                  // 全部一致した回が、続けて何回要るか
export const 間ms = 15_000;                 // 取り直すまでの間
export const 締め切りms = 5 * 60_000;       // 始めてから、ここまでに通らなければ落とす
export const 一件ms = 10_000;               // 1 つの取得が返らないとき、ここで切る

/**
 * 続けるか、通すか、赤にするか。通信も時計も持たない（静的検査が直に呼ぶ）。
 * @param total   照合するファイルの数
 * @param 回     これまでの各回が「全部一致したか」（古い順の true / false）
 * @param 経過ms 始めてから、いちばん新しい回が終わるまで
 */
export function 次の手({ total, 回, 経過ms }) {
  if (!total) return "赤";                          // 何も見ていないのに通さない
  if (経過ms >= 締め切りms) return "赤";
  const 終わり = 回.slice(-要る続き);
  if (終わり.length === 要る続き && 終わり.every((x) => x === true)) return "通す";
  return 経過ms + 間ms >= 締め切りms ? "赤" : "続ける";   // 次の回を始められないなら、待たない
}

const 短い = (latin1) => createHash("sha256").update(Buffer.from(latin1, "latin1")).digest("hex").slice(0, 12);

/**
 * 1 つ取ってくる。取れなければ `body` は `null` で、`why` に分かることを書く。
 * 本文を読み終わるまでを `一件` で切る。`止める` は全体の締め切り。
 */
export async function fetchFile(url, { 一件 = 一件ms, 止める } = {}) {
  const 時間切れ = AbortSignal.timeout(一件);
  let place = "不明", status = null;
  try {
    const res = await fetch(url, { redirect: "follow",
      signal: 止める ? AbortSignal.any([時間切れ, 止める]) : 時間切れ });
    // `cf-ray` の終わりが、返した Cloudflare の場所（例: …-NRT）
    place = /-([A-Z]{3})$/.exec(res.headers.get("cf-ray") ?? "")?.[1] ?? "不明";
    status = res.status;
    // ⚠ `/index.html` は `/` へ送られる。⚠ **追わないと本文が空で返る**
    //   （⚠ 実測 2026-08-29: ⚠ 空文字を「本番の中身」として読んでいた）
    if (!res.ok) { await res.body?.cancel(); return { body: null, place, why: `HTTP ${status}` }; }
    return { body: Buffer.from(await res.arrayBuffer()).toString("latin1"), place };
  } catch (e) {
    const partwayNote = status === null ? "" : `HTTP ${status} の本文の途中で、`;
    const why = 止める?.aborted ? "締め切りで切った"
      : 時間切れ.aborted ? `${一件 / 1000} 秒返らない`
      : `通信の失敗 ${e?.cause?.code ?? e?.code ?? e?.name ?? "不明"}`;
    return { body: null, place, why: partwayNote + why };
  }
}

/**
 * 通るか、締め切りまで取り直す。通れば true。
 * @param files `[名前, 手元の中身（latin1）]` の並び
 * ⚠ **毎回、全部のファイルを取り直す。**一致したものも、次に古いほうへ戻ることがある。
 * 取り方・時計・待ち方は差し替えられる（静的検査が、外へ出ずに回すため）。
 */
export async function 照合する(files, url, {
  取り方 = fetchFile, now = () => performance.now(),
  waitFor = (ms) => new Promise((r) => setTimeout(r, ms)), 記す = console.log,
} = {}) {
  const startedAt = now(), 回 = [];
  const total = files.length;
  // 1 回の取り直しが長引いても、締め切りで切る
  const 止め役 = new AbortController();
  const timer = setTimeout(() => 止め役.abort(), 締め切りms);
  try {
    for (;;) {
      const 手 = 次の手({ total, 回, 経過ms: now() - startedAt });
      if (手 !== "続ける") return 手 === "通す";
      if (回.length) await waitFor(間ms);
      const ng = [];
      let 見た = 0;
      for (const [rel, local] of files) {
        if (now() - startedAt >= 締め切りms) break;
        const g = await 取り方(url(rel), { 止める: 止め役.signal });
        見た++;
        const v = judge(rel, local, g.body);
        if (!v.ok) ng.push(`${rel}: ${v.why}`
          + (g.body === null ? `（${g.why}` : `（返ってきた ${短い(g.body)} ／ 手元 ${短い(local)}`)
          + ` ／ 場所 ${g.place}）`);
      }
      回.push(見た === total && !ng.length);
      const seconds = Math.round((now() - startedAt) / 1000);
      記す(回.at(-1) ? `${回.length} 回目（${seconds} 秒）: ${total} ファイルとも一致`
        : `⚠ ${回.length} 回目（${seconds} 秒）で通らなかったもの（${ng.length} 件）:`);
      for (const l of ng) 記す(`    ${l}`);
      if (見た < total) 記す(`    ⚠ 締め切りで切った。残り ${total - 見た} ファイルは見ていない`);
    }
  } finally { clearTimeout(timer); }
}

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const origin = (arg("origin") ?? "").replace(/\/+$/, "");
  // 古い写しを避けるつもりで付けている。⚠ **効いているとは言えない**（2026-12-29 に見た。
  //   初めて使う値でも `cf-cache-status: HIT` で、etag もクエリなしと同じ。`docs/adr/0070` の追記）。
  //   だから、この印には頼らない。混ざりは `次の手()` の「続けて 2 回」で見る。
  const cb = arg("cb") ?? String(Date.now());
  if (!origin) {
    console.error("⚠ --origin=https://… が要る");
    process.exit(2);
  }

  const all = await walk(DIR);
  const targets = all.filter((f) => !NOT_SERVED.has(f));
  const skipped = all.filter((f) => NOT_SERVED.has(f));
  // ⚠ **走者が 1 行目で名乗る**（`CLAUDE.md` §9。⚠ 数は走者が出す）
  console.log(`出したものの照合: ${targets.length} ファイル（${origin}）`
    + (skipped.length ? ` ／ 配られない ${skipped.length}: ${skipped.join(" ")}` : ""));
  if (!targets.length)
    console.error("⚠ 照合するファイルが 1 つも無い（⚠ この検査は何も見ていない）");

  const files = [];
  for (const rel of targets) files.push([rel, (await readFile(join(DIR, rel))).toString("latin1")]);
  if (await 照合する(files, (rel) => `${origin}/${rel}?cb=${cb}`)) {
    console.log(`${targets.length} ファイルとも、続けて ${要る続き} 回通った（${origin} は、この commit の public/ と同じ）`);
    return;
  }
  console.log(`⚠ ${締め切りms / 60_000} 分のうちに、続けて ${要る続き} 回はそろわなかった。⚠ **出したはずのものが、⚠ 届いていない**`);
  console.log("⚠ 返ってきた中身が前の版なら、反映の遅れ。⚠ 知らない中身なら、Cloudflare 側で中身を足す・書き換える設定が");
  console.log("⚠ 増えていないかを見る（⚠ robots.txt では実際にそれが起きた）");
  process.exit(1);
}

// ⚠ **静的検査は、ここの関数を借りる。**⚠ **読み込んだだけで外へ出ないようにする。**
if (process.argv[1] && process.argv[1].endsWith("check-deploy.mjs")) await main();
