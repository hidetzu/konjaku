-- ⚠ **合言葉で荷物を手渡すための表。**
--
-- ⚠ **作る先は `konjaku`**（`wrangler.jsonc` の D1 と同じ。当てるのは `npm run db:handoff`）。
--
-- ⚠ **1 つの荷物が 1 行。**⚠ **場所ごとの行を作らない。**
--   ⚠ 検索しない／数えない／2 か所に判断を置かない、の 3 つが理由。

CREATE TABLE IF NOT EXISTS handoff (
  -- ⚠ **合言葉そのものは置かない。**⚠ SHA-256 の 16 進。
  --   ⚠ **DB が漏れても、⚠ 期限内の荷物を引き出す鍵にはならない。**
  code_hash  TEXT    PRIMARY KEY,
  -- ⚠ **保存した場所の一覧を、⚠ `toText` が詰めた字**（⚠ **座標が入っている**）。
  --   ⚠ **サーバはこれを解かない**（`docs/adr/0071`）。⚠ 預かって返すだけ。
  payload    TEXT    NOT NULL,
  created_at INTEGER NOT NULL,   -- ⚠ ミリ秒
  expires_at INTEGER NOT NULL    -- ⚠ ミリ秒
);

-- 期限で引くのは、掃除だけ（書き込みのついでと、1 時間ごと。`handoff.js`）。
--   掃除は失敗しうる。だから、期限が過ぎたらすぐ消える、とは言わない。
CREATE INDEX IF NOT EXISTS handoff_expires ON handoff(expires_at);

-- ⚠ **試行回数の制限**（`docs/adr/0072` が MUST にしている。RFC 8628 が名指しで求めている）。
--   ⚠ **8 文字の合言葉が総当たりされない前提は、⚠ ここが在ることで初めて成り立つ。**
--   ⚠ **これが無いと、⚠ ADR に書いた確率の数字が意味を失う。**
--
-- ⚠ **接続元そのものは置かない。**⚠ **`SHA-256(接続元 + 窓の開始時刻)` だけを置く**
--   （⚠ **ただし、⚠ 元の IP を割り出せないとは言えない。**窓の開始時刻は同じ行から分かり、
--   秘密の値は混ぜていない。⚠ IPv4 は取りうる数が限られる）。
--   ⚠ IP そのものは保存せず、⚠ 利用者の識別にも使わない。
CREATE TABLE IF NOT EXISTS handoff_attempt (
  bucket     TEXT    PRIMARY KEY,
  tries      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL    -- ⚠ ミリ秒。⚠ 窓が終わる時刻
);

CREATE INDEX IF NOT EXISTS handoff_attempt_expires ON handoff_attempt(expires_at);
