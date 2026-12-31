// 合言葉で、保存した場所をほかの端末へ渡すサーバの側（何を約束しているかは docs/SPEC.md 6 節）。
//
// payload は、端末が 1 本の字に詰めた一覧。ここでは開かない。
//   「同じ場所か（50m）」「どう混ぜるか」は、端末の saved-places.js だけが決める。ここにも書くと、
//   端末では 1 件なのにサーバでは 2 件、というずれが起き、どちらが正しいか画面から分からない。
// 開かないことを、安全の説明に使わない。期限のあとも、消えるまでは、保存した場所がこのサーバに在る。
//
// ここへ来るのは、worker.js が渡す /api/handoff だけ。

// ---- 合言葉の字 ----
//
// Crockford Base32。人が読んで打つための 32 文字で、I L O U を使わない。
//   読み違えは、打たれたときに直す（normalizeCode）。
// 32 文字の 8 桁で、約 1.1 兆通り（40 ビット）。1 万回試して当たるのは 0.001% ほど
//   （1,000 本が生きているときの計算）。字の数か桁を減らすと、この見込みが崩れる。
//   見込みは、試す回数を止めること（countAttempt）が前提。
export const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 8;

// 既定値。環境変数（wrangler.jsonc の vars）で変えられる。
//   画面は、返した ttl_sec から「あと何分」を作る。
export const DEFAULTS = {
  ttlSec: 300,            // 5 分。PC を開いてから押す使い方なので、短くてよい
  maxPayload: 20000,      // 端末が圧縮した字で、500 件が 9,172 字、700 件が 12,829 字だった（2026-08-29 に測った。場所の名前や区分で変わる）
  attemptLimit: 30,       // 1 つの窓で試せる回数
  attemptWindowSec: 60,
  cleanupRows: 50,        // 1 文で消す行数の上限
};

const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

export const settingsOf = (env = {}) => ({
  ttlSec: num(env.HANDOFF_TTL_SEC, DEFAULTS.ttlSec),
  maxPayload: num(env.HANDOFF_MAX_PAYLOAD, DEFAULTS.maxPayload),
  attemptLimit: num(env.HANDOFF_ATTEMPT_LIMIT, DEFAULTS.attemptLimit),
  attemptWindowSec: num(env.HANDOFF_ATTEMPT_WINDOW_SEC, DEFAULTS.attemptWindowSec),
  cleanupRows: num(env.HANDOFF_CLEANUP_ROWS, DEFAULTS.cleanupRows),
});

// 打たれた合言葉を、照合できる形に直す。大文字と小文字、区切り、読み違えやすい字（O と 0、I L と 1）の違いは通す。
export function normalizeCode(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

// URL に載ってきた合言葉を、字に戻す。
//   % の書き方が壊れていると decodeURIComponent が投げる。空の字にして、形の違う合言葉と同じ道へ通す。
//   ここで返すと、試した回数に入らない要求ができる。
export function codeFromPath(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

export const isCodeShaped = (code) =>
  code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c));

// 乱数から作る。通し番号や時刻から作ると、次の合言葉を当てられる。
//   256 は 32 で割り切れるので、& 31 で偏らない。
export function newCode(random = crypto) {
  const bytes = new Uint8Array(CODE_LENGTH);
  random.getRandomValues(bytes);
  return [...bytes].map((b) => ALPHABET[b & 31]).join("");
}

// 合言葉そのものは置かず、これを置く。
export async function hashCode(code, subtle = crypto.subtle) {
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(code));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- 返し方 ----
//
// 返すのは、機械が読む印だけ。画面に出す字は、端末の側が決める。
// 「無い」（404）と「切れた」（410）を分ける。同じにすると、出し直すのか打ち直すのかを、画面が言えない。
//   分けると、その合言葉が在ったことは、当てずっぽうで試す人にも伝わる。試す回数を止めているので、分かるほうを採った。
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // 共有の中身を、途中のキャッシュに残さない
      "cache-control": "no-store",
      ...extra,
    },
  });

const fail = (status, error, extra = {}, headers = {}) =>
  json({ error, ...extra }, status, headers);

// ---- 試す回数の制限 ----
//
// 合言葉を当てずっぽうで試されないように、接続元ごとに、決まった時間（窓）の中の回数を数える。
//   接続元は変えられるので、これだけで守れているとは言わない。
// IP アドレスそのものは置かない。置くのは、IP と窓の開始時刻から作った SHA-256。窓が変われば別の行になる。
//   それでも、元の IP を割り出せないとは言えない。開始時刻は expires_at から分かり、秘密の値を混ぜておらず、
//   IPv4 は全部試せる数しかない。割り出せれば、窓をまたいで結べる。
//   IP から作った値を残すことは、/privacy も言っている。
async function countAttempt(db, request, now, s) {
  const windowMs = s.attemptWindowSec * 1000;
  const start = Math.floor(now / windowMs) * windowMs;
  const who = request.headers.get("cf-connecting-ip") ?? "unknown";
  const bucket = await hashCode(`${who}\n${start}`);
  const expires = start + windowMs;

  // 1 文で足す。読んでから書くと、同時に来た分を数え落とす
  await db.prepare(
    "INSERT INTO handoff_attempt (bucket, tries, expires_at) VALUES (?1, 1, ?2)"
    + " ON CONFLICT(bucket) DO UPDATE SET tries = tries + 1",
  ).bind(bucket, expires).run();

  const row = await db.prepare("SELECT tries FROM handoff_attempt WHERE bucket = ?1")
    .bind(bucket).first();
  const tries = Number(row?.tries ?? 1);
  return { over: tries > s.attemptLimit, retryAfter: Math.ceil((expires - now) / 1000) };
}

// 期限の切れた行を消す文。消すのは、この 2 つの表だけ。計測の表（events_simple）には触らない。
//   ちょうど期限の行も消す。取り出す側（getHandoff）が、その時から切れたと答えるため。
//   期限の決まりを変えるときは、2 つを一緒に直す。
const EXPIRED_ROWS = [
  "DELETE FROM handoff WHERE code_hash IN"
    + " (SELECT code_hash FROM handoff WHERE expires_at <= ?1 LIMIT ?2)",
  "DELETE FROM handoff_attempt WHERE bucket IN"
    + " (SELECT bucket FROM handoff_attempt WHERE expires_at <= ?1 LIMIT ?2)",
];

const deleteExpiredOnce = async (db, sql, now, s) => {
  const result = await db.prepare(sql).bind(now, s.cleanupRows).run();
  return Number(result?.meta?.changes ?? 0);
};

// 共有のたびに、期限の切れた行を少しだけ消す。1 時間ごとの掃除（cleanUpExpired）が止まったときの備え。
//   消すのは、1 つの表につき cleanupRows 行まで。
async function sweep(db, now, s) {
  try {
    for (const sql of EXPIRED_ROWS) await deleteExpiredOnce(db, sql, now, s);
  } catch {
    // 消せなくても、共有は止めない。期限は取り出すときに見るので、残った行を渡すことはない
  }
}

// 1 時間ごとに、たまった分を消す（呼ぶのは worker.js の scheduled。間隔は wrangler.jsonc の triggers）。
//   だれも共有しない日が続くと、sweep は動かず、期限の切れた一覧（座標が入っている）が残り続けるため。
// 1 文ずつ確定するので、途中で落ちても消えた分は戻らず、残りは次の回が消す。
// くり返しは、1 つの表につき 20 回まで（1,000 行）。文は合わせて 40 で、
//   無料プランの「1 回の起動で外へ 50 回まで」に収まる（2026-12-30 に確認）:
//   https://developers.cloudflare.com/workers/platform/limits/
export const CLEANUP_ROUNDS = 20;

export async function cleanUpExpired(env, now = Date.now()) {
  const s = settingsOf(env);
  let failed = false;
  // 片方の表で落ちても、もう片方は消す
  for (const sql of EXPIRED_ROWS) {
    try {
      for (let round = 0; round < CLEANUP_ROUNDS; round++)
        if (await deleteExpiredOnce(env.DB, sql, now, s) < s.cleanupRows) break;
    } catch {
      failed = true;
    }
  }
  // 失敗したことだけを書く。行数も、合言葉も、DB が返した字も書かない（中身が混ざりうる）
  if (failed) console.error(JSON.stringify({ handoffCleanup: "failed" }));
}

// ---- 合言葉で共有する ----
export async function postHandoff(request, env, now = Date.now()) {
  const s = settingsOf(env);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_request");
  }
  const payload = body?.payload;
  // 空の中身を通すと、「0 件を共有した」ことになる
  if (typeof payload !== "string" || payload === "") return fail(400, "bad_request");
  if (payload.length > s.maxPayload) return fail(413, "too_large");

  const expiresAt = now + s.ttlSec * 1000;
  try {
    await sweep(env.DB, now, s);
    // 合言葉がぶつかったら、出し直す。見分けるのは DB の一意制約。
    //   1,000 本が生きていても、ぶつかるのは 10 億回に 1 回ほど。3 回で足りる
    for (let i = 0; i < 3; i++) {
      const code = newCode();
      try {
        await env.DB.prepare(
          "INSERT INTO handoff (code_hash, payload, created_at, expires_at)"
          + " VALUES (?1, ?2, ?3, ?4)",
        ).bind(await hashCode(code), payload, now, expiresAt).run();
        return json({ code, expires_at: expiresAt, ttl_sec: s.ttlSec });
      } catch (e) {
        if (!/UNIQUE|constraint/i.test(String(e?.message ?? e))) throw e;
      }
    }
    return fail(503, "store_unavailable");
  } catch {
    // 端末の側は何も消していないので、もう一度押せばよい
    return fail(503, "store_unavailable");
  }
}

// ---- 合言葉で受け取る ----
export async function getHandoff(request, env, rawCode, now = Date.now()) {
  const s = settingsOf(env);
  const code = normalizeCode(rawCode);

  try {
    // 形の違う合言葉も数える。形を先に見ると、試した回数に入らない要求ができる
    const attempt = await countAttempt(env.DB, request, now, s);
    if (attempt.over) {
      return fail(429, "too_many", { retry_after: attempt.retryAfter },
        { "retry-after": String(attempt.retryAfter) });
    }
    // 形の違いを 400 にしない。「無い」と分けて教えると、試す人の手がかりになる
    if (!isCodeShaped(code)) return fail(404, "not_found");

    const row = await env.DB.prepare(
      "SELECT payload, expires_at FROM handoff WHERE code_hash = ?1",
    ).bind(await hashCode(code)).first();

    // 打ち間違いか、期限が切れて消えたあと。どちらかは、ここでは分からない
    if (!row) return fail(404, "not_found");

    // 期限が切れていたら、その場で消す。だから、次に同じ合言葉で来ると 404 になる
    if (Number(row.expires_at) <= now) {
      await env.DB.prepare("DELETE FROM handoff WHERE code_hash = ?1")
        .bind(await hashCode(code)).run();
      return fail(410, "expired");
    }

    // 渡しても消さない。PC とタブレットの両方で受け取りたい人がいるので、期限までは何度でも渡す
    return json({ payload: row.payload, expires_at: Number(row.expires_at) });
  } catch {
    return fail(503, "store_unavailable");
  }
}

// ---- 振り分け ----
export async function route(request, env, now = Date.now()) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/handoff") {
    if (request.method !== "POST") return fail(405, "method_not_allowed", {}, { allow: "POST" });
    return postHandoff(request, env, now);
  }

  const m = /^\/api\/handoff\/(.+)$/.exec(path);
  if (m) {
    if (request.method !== "GET") return fail(405, "method_not_allowed", {}, { allow: "GET" });
    return getHandoff(request, env, codeFromPath(m[1]), now);
  }

  return fail(404, "not_found");
}
