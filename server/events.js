// 計測を受ける口。何を残して、何を残さないかは docs/SPEC.md 6 節と /privacy が約束している。
//
// 受け取るのは、列挙した名前だけ。ほかは黙って捨てる。
//   どんな字でも通すと、外から好きな名前を増やせて、表が信用できなくなる。
// 座標も user-agent も受け取らない。本文に入っていても読まない。
//   /privacy が「ここに書いていないことは、していません」と言っている。
// 残しても、捨てても、失敗しても、同じ 204 を返す（POST でないものだけ 405）。受け取らなかったことを教えると、探る手がかりになる。

import { dateString, monthsBefore } from "../public/domain/record-date.js";

// 画面（public/source/measure/measure.js）と同じ一覧を、こちらでも持つ。画面のコードは書き換えられるので、片方だけに頼らない。
//   ずれたら検査が落とす（test/check/safety.mjs）。
export const EVENTS = new Set([
  // detail_view は受け取らない（理由は scripts/stats.mjs の問い 3）。前の版の画面が開いたまま送ってきても数えない。
  //   混ざると、やめた 2026-12-30 の後にも本数が出て、いつやめたのか読めなくなる。前の行は、13 か月たつまで残る。
  "page_load", "map_opened", "save_place", "shared",
  // 土地の境目の判定。出せなかったときも受け取る。出せたときだけだと、何回のうちの何回かが言えない
  "border_judged",
]);
export const SOURCES = new Set(["app-village", "tsukutta.app", "konjaku", "search", "share", "other", "direct"]);
export const ENTRIES = new Set(["default", "link", "map", "search", "here"]);
export const PAGES = new Set(["about", "map", "deep", "saved", "take", "privacy", "terms"]);
// 境目の判定の結果。public/domain/nearby/border.js の state をそのまま。
//   場所の性質だが、残るのは 5 通りのどれか、だけ。座標も、境目までの距離も、区分の名前も受け取らない。
export const BORDERS = new Set(["ok", "遠い", "見えない", "足元が無い", "読めなかった"]);

// 本文の上限（バイト）。読む前に落とす。大きな本文を、一度でもメモリに載せないため。
//   画面が送るいちばん長い本文より大きいことは、検査が数えて見る（test/check/safety.mjs）。
export const MAX_BODY = 512;

const endSilently = () => new Response(null, { status: 204 });

// 訪問の印は、端末が作ったもの。形だけを見て、意味は問わない。形が違うか長すぎる印は残さない（表が膨らむ）。
const isWellFormedToken = (v) =>
  typeof v === "string" && v.length > 0 && v.length <= 64 && /^[\w-]+$/.test(v);

export async function route(req, env, now = Date.now()) {
  if (req.method !== "POST") return new Response(null, { status: 405 });

  // 自分のページから来たものだけを数える。Origin が無いものも落とす。
  //   Origin は偽れるので完全には防げないが、巡回や誤りの要求はこれで落ちる。
  const origin = req.headers.get("Origin");
  if (!origin || new URL(req.url).origin !== origin) return endSilently();

  // 長さが分からないもの（chunked）も、読む前に落とす。
  //   Number(null) は 0 なので、字として取れたことを先に確かめる。
  const raw = req.headers.get("Content-Length");
  const len = raw === null || raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(len) || len > MAX_BODY) return endSilently();

  let body = null;
  try { body = JSON.parse(await req.text()); } catch { return endSilently(); }
  if (!body || typeof body !== "object") return endSilently();

  if (!EVENTS.has(body.event_type)) return endSilently();
  if (!SOURCES.has(body.referrer)) return endSilently();
  const entry = body.entry_point ?? null;
  if (entry !== null && !ENTRIES.has(entry)) return endSilently();
  const sid = isWellFormedToken(body.session_id) ? body.session_id : null;

  // metadata は、画面の名前と境目の判定だけ。来た形のまま入れると、何でも入る器になる
  const page = body.metadata && PAGES.has(body.metadata.page) ? body.metadata.page : null;
  const border = body.metadata && BORDERS.has(body.metadata.border) ? body.metadata.border : null;
  // page と border が両方あるものは捨てる。画面を開いた数に、境目の判定が混ざる。
  //   画面の側でも弾いているが、画面のコードは書き換えられる。
  if (page && border) return endSilently();


  // 残すのは日付まで。何時に見たかは残さない
  const day = dateString(now);

  try {
    await env.DB.prepare(
      "INSERT INTO events_simple (created_at, referrer, session_id, event_type, entry_point, metadata) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
    ).bind(day, body.referrer, sid, body.event_type, entry,
           page ? JSON.stringify({ page })
                : border ? JSON.stringify({ border }) : null).run();
  } catch (e) {
    // 残せなかったことは、サーバのログ（Workers Logs）にだけ書く。利用者には何も知らせない
    console.log(JSON.stringify({ eventError: String(e).slice(0, 200) }));
  }
  return endSilently();
}

// ---- 古い記録を消す ----
//
// 残すのは 13 か月。日付が、日本時間の今日の 13 か月前より前の行だけを消す。ちょうど 13 か月前の日は、まだ残す。
//   消した行は戻せない。境で迷う日は、残す側に倒す（同じ日が無い月の扱いは public/domain/record-date.js の monthsBefore）。
//   この月の数は /privacy も言っている。ずれたら検査が落とす（test/check/privacy.mjs）。
export const EVENTS_KEEP_MONTHS = 13;
// 1 回に消す行の上限。残りは、1 時間後の次の回が消す。
//   1 行消すと、表と索引 4 本で 5 行の書き込みになる。毎時 500 行で 1 日 6 万行になり、
//   無料枠（1 日 10 万行。計測を書く分も同じ枠）に収まる。
//   https://developers.cloudflare.com/d1/platform/pricing/（2026-12-31 に確認）
export const EVENTS_DELETE_ROWS = 500;

// 呼ぶのは worker.js の scheduled（1 時間に 1 回）。
export async function deleteOldEvents(env, now = Date.now()) {
  try {
    await env.DB.prepare(
      "DELETE FROM events_simple WHERE id IN"
      + " (SELECT id FROM events_simple WHERE created_at < ?1 ORDER BY created_at LIMIT ?2)",
    ).bind(monthsBefore(EVENTS_KEEP_MONTHS, now), EVENTS_DELETE_ROWS).run();
  } catch {
    // 失敗したことだけを書く。DB が返した字は書かない（中身が混ざりうる）
    console.error(JSON.stringify({ eventsCleanup: "failed" }));
  }
}
