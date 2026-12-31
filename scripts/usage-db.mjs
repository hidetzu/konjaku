// 本番の計測（D1）を読む所。手元の wrangler を 1 回ずつ叩き、書き込まない。集計と判定の道具が、ここだけから借りる。
//   訪問の入口と深掘りの数え方も、ここ 1 か所。
import { execFileSync } from "node:child_process";
import { daysAgo } from "../public/domain/record-date.js";

const DB = "konjaku";

// ---- 数え方 ----

// 訪問の入口。訪問（`session_id`）の最初の行の `referrer` を、その訪問の入口とする。
//
// `referrer` 列は「その画面を開いた直前の出どころ」で、訪問の入口ではない。サイト内のリンクは `?from=` を運ばないので、
//   `about?from=app-village` から地図へ進むと、2 行目からは `konjaku` になる。
//   行のまま束ねると、同じ訪問が 2 つに割れて、「app-village から来た人は誰も地図を使っていない」と読めてしまう。
// 記録の側では畳まない。同じ列に 2 つの意味が混ざる期間ができる。
//
// 印を置けなかった行（`session_id` が無い）は結べない。黙って落とすと全体が小さく見えるので、集計の問い 6 が本数を名乗る。
//   下の `IS NOT NULL` は、消しても答えは変わらない（`NULL` は `JOIN` で結ばれない）。意図を書いてあるだけ。
//
// SQL の中に `--` のコメントを書かない。叩く前に 1 行へ潰すので、`--` から後ろが全部消える。
//
// 日数を渡さなければ全期間。判定の道具（`npm run gate`）が全期間で読む。
const dayCondition = (days) => (days === null ? "" : `created_at >= '${daysAgo(days)}' AND `);

const entryCte = (days) => `訪問の入口 AS (
                 SELECT session_id, referrer FROM (
                   SELECT session_id, referrer,
                          ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY id) AS 番
                   FROM events_simple
                   WHERE ${dayCondition(days)}session_id IS NOT NULL
                 ) WHERE 番 = 1
               )`;

// 訪問の最初の入口。見るのは、先頭の行ではなく、最初に入口を名乗った行。
//   `entry_point` を持つのは、地図を開いた行と深掘りの行だけ。先頭の行を見ると、ほぼ全部が「入口なし」になる。
const firstEntryCte = (days) => `訪問の最初の入口 AS (
                 SELECT session_id, entry_point FROM (
                   SELECT session_id, entry_point,
                          ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY id) AS 番
                   FROM events_simple
                   WHERE ${dayCondition(days)}session_id IS NOT NULL AND entry_point IS NOT NULL
                 ) WHERE 番 = 1
               )`;

export const buildEntry = (days = null, { shouldIncludeFirstEntry = false } = {}) =>
  `WITH ${[entryCte(days), ...(shouldIncludeFirstEntry ? [firstEntryCte(days)] : [])].join(",\n               ")}`;

// 深掘りを開いた記録か（events_simple を e と呼ぶ SQL の中で使う）。いまは `page_load`（page: deep）、2026-09-08 より前は `deep_accessed`。
//   片方だけにすると、その日を境に深掘りが 0 になる。
export const DEEP_OPENED = `(e.event_type='deep_accessed'
  OR (e.event_type='page_load' AND json_extract(e.metadata, '$.page')='deep'))`;

// ---- 叩く ----

// 読めなかったときは、理由を先に出す。
//
// `execFileSync` の `e.message` は `Command failed: <コマンド全文>` の 1 行で、ほとんどを SQL が占める。切っても末尾を取っても、理由は出ない。
// 理由は 3 か所に散るので、全部見る。
//
//   stderr                  wrangler が書く。いつも書くとは限らない
//   stdout                  JSON ではなく字を返すことがある
//   status / signal / code  走らせた側しか持っていない。こちらの不具合か、走らせ方かを分けられる
//
// 「読めなかった」と「理由が返っていない」を混ぜない。
export const readFailureReason = (e, limit = 300) => {
  const textOf = (x) => String(x ?? "").split("\n").map((t) => t.trim())
    .filter((t) => t && !/^Command failed:/.test(t));
  const statedLines = [...new Set([...textOf(e?.stderr), ...textOf(e?.stdout), ...textOf(e?.message)])];
  // 走らせた側しか持っていない印。相手が黙っていても、これは残る。
  const failureMarks = [
    e?.code && `code=${e.code}`,
    Number.isInteger(e?.status) && `終了コード=${e.status}`,
    e?.signal && `signal=${e.signal}`,
  ].filter(Boolean);
  const sentence = [...statedLines, ...failureMarks].join(" ／ ");
  return sentence ? sentence.slice(0, limit)
    : "理由が返っていない（⚠ stderr も stdout も終了コードも空。⚠ 走らせ方のほうを疑う）";
};

// ログインが要る、と wrangler が言っているか。言い方は版で違うので、いくつか見る。
//   認証のサーバに届かなかっただけのときは、ログインし直しても直らないので、含めない。
export const needsLogin = (e) => {
  const statedLines = [e?.stderr, e?.stdout, e?.message].map((x) => String(x ?? "")).join("\n")
    .split("\n").filter((t) => !/^Command failed:/.test(t.trim())).join("\n");
  return /necessary to set a CLOUDFLARE_API_TOKEN|Not logged in|Did not login|No credentials (were )?found|auth token has expired/i.test(statedLines)
    && !/could not be reached/i.test(statedLines);
};
export const loginGuidance = "Cloudflare へのログインが要る。`npx wrangler login` のあとに、もう一度流す";

export const runOnce = (sql) => {
  const out = execFileSync("npx", ["--yes", "wrangler", "d1", "execute", DB, "--remote", "--json",
    "--command", sql.replace(/\s+/g, " ")],
    // stderr を画面へ流さない。流すと、同じ理由が何度も出る（理由は、readFailureReason() が 1 回だけ出す）。
    { encoding: "utf8", maxBuffer: 1 << 24, stdio: ["pipe", "pipe", "pipe"] });
  // `--json` でも前後に飾りが混じることがある。`[` から後ろだけ読む。
  const i = out.indexOf("[");
  if (i < 0) throw new Error(`wrangler の返りを読めない: ${out.slice(0, 200)}`);
  // results が無い返りを空の表にしない。読めなかったものが「0 件」になる。
  const row = JSON.parse(out.slice(i))[0]?.results;
  if (!Array.isArray(row)) throw new Error(`wrangler の返りに結果が無い: ${out.slice(i, i + 200)}`);
  return row;
};

// 1 回だけやり直す。1 本目だけが落ちることがあり、同じ SQL を叩き直すと通る。なぜかは分かっていない。
//   何度も叩くと、相手が落ちているときに迷惑をかける。
// 黙ってやり直さない。名乗らないと、どれくらい起きているかが見えなくなる。
// 叩く側と理由の作り手は差せる。検査が、本番の D1 抜きで回数を数えるため。
export const createRunner = (execute, reason, cache = []) => (sql, heading = "") => {
  try { return execute(sql); }
  catch (e) {
    if (needsLogin(e)) throw e;   // やり直しても通らない
    const answer = execute(sql);   // ここで落ちたら、呼ぶ側が「読めなかった」を出す
    cache.push({ heading, reason: reason(e) });   // 通ってから控える。先に控えると、落ちた分まで「通った」になる
    return answer;
  }
};
