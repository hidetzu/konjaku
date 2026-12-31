// 静的検査 — 人の判断を飛ばさない（⚠ **秘密と、⚠ 止まる仕掛け**）
//
// ⚠ **`test/check.mjs` から逐語で移しただけ**（2026-08-24。hidetzu/konjaku#232 の 11 本目）。
//   ⚠ **1 文字も変えていない。**⚠ **主張を強くも弱くもしていない。**
//
// ⚠ **元は「6. 外部リンク」という節名の下にあった**（⚠ 名前と中身が合っていなかった）。
//
// ⚠ **ここが守っているもの**:
//     Slack の秘密がリポジトリに無い   ⚠ **送り先とトークンを、⚠ コードに焼き付けない**
//     .envrc と .env を追跡していない  ⚠ **秘密が、⚠ 履歴に残らないこと**
//     Skill と Hook が判断を飛ばさない  ⚠ **AI が人の代わりに決められる書き方**になっていないか
//
// ⚠ **どれも「機械が勝手に進まないこと」を守っている。**
//   ⚠ `CLAUDE.md` §7-1: ⚠ **聞くのは、⚠ 間違えたときに取り返しがつかないものだけ。**
//   ⚠ **その「聞く」が壊れると、⚠ 誰も気づかないまま進む。**
//
// ⚠ **`safety.mjs`（外との境目）とは別。**⚠ あちらは ⚠ **外へ何を出しているか**。
//   ⚠ こちらは ⚠ **人が止められるか。**
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head, dropCommentOrHash, walkFiles, BLOCK_COMMENT, HEAD_COMMENT, TELEMETRY_DIR_NAME } from "./lib.mjs";

head("人の判断を飛ばさない");

// 秘密がリポジトリに入っていないこと。Slack で聞く口は 2026-12-30 に外したが、前の鍵が紛れ込むのは、いまも止める。
{
  const { execFileSync: exH } = await import("node:child_process");
  let tracked = [];
  try {
    tracked = exH("git", ["ls-files"], { encoding: "utf8", cwd: ROOT }).split("\n").filter(Boolean);
  } catch { bad("git ls-files が使えない（秘密の検査が何も見ていない）"); }

  // ---- 1. 送り先をリポジトリに置かない ----
  // ⚠ 一度でも入ると、履歴に残る。入る前に落とす。
  // ⚠ ここに実物の形を書かない。書くと、この検査が自分のコメントを拾う（CLAUDE.md §5。4 回目に踏んだ）。
  {
    const host = ["hooks", "slack", "com"].join(".");
    const tok = ["xoxb", "xapp", "xoxp"];
    const hits = [];
    for (const f of tracked) {
      let buf; try { buf = await readFile(join(ROOT, f)); } catch { continue; }
      if (buf.includes(0)) continue;
      buf.toString("utf8").split("\n").forEach((line, i) => {
        // ホスト名だけなら説明。**その先に道が付いていたら**送り先そのもの
        if (new RegExp(`${host.replace(/\./g, "\\.")}/\\S`).test(line)) hits.push(`${f}:${i + 1} 送り先`);
        // ⚠ トークンは、印のあとに中身が続いていたら本物とみなす
        for (const t of tok) if (new RegExp(`${t}-[A-Za-z0-9]{8}`).test(line)) hits.push(`${f}:${i + 1} ${t}`);
      });
    }
    hits.length
      ? bad(`Slack の秘密がリポジトリに入っている: ${hits.join("、")}`
          + `（一度入ると履歴に残る）`)
      : ok(`Slack の秘密はリポジトリに入っていない（${tracked.length} ファイル・送り先とトークン 3 種を走査）`);
  }

  // ---- 2. 秘密を書いたファイルが、追跡されていないこと ----
  // ⚠ .gitignore を読んで確かめない。**git が実際にどう扱っているか**で見る
  {
    const entered = [".envrc", ".env"].filter((f) => tracked.includes(f));
    entered.length
      ? bad(`秘密を書くファイルが git に入っている: ${entered.join("、")}（履歴に残る）`)
      : ok(".envrc と .env は git に入っていない");
  }
}

// ⚠ **AI が、人の代わりに「渡してよい」と決めないこと。**
//   Loop Engineering の入口は `ready-for-ai` ラベルで、**付けるのは人だけ**
//   （CLAUDE.md 「自分で決める／人に聞く」の節）。
//   ⚠ Skill や Hook にラベル付与・自動 merge の手順を書くと、**そこが素通りになる**。
// ⚠ **`.claude/` の中だけを見る。**この検査自身（scripts/）や、禁じ手を説明している
//   文書まで拾うと、書いた瞬間に落ちる（コメントを先に落とす規則と同じ話）。
{
  // ⚠ **歩き方は `lib.mjs` の `walkFiles` の 1 か所**（2026-08-26。hidetzu/konjaku#276）。
  //   ⚠ **飛ばす先（`telemetry/` ／ `worktrees/`）の理由も、⚠ 向こうに書いてある。**
  //   ⚠ **ここで持ち直さない。**⚠ **持ち直すと、⚠ 片方だけ古くなる**（`CLAUDE.md` §5）。
  // ⚠ **起点も同じ行に置く**（⚠ **`check.mjs` の見張りが、⚠ 行で見ているため**）。
  //   ⚠ **無い場所を渡されても落ちない**のは `walkFiles` が持っている（⚠ 前は `existsSync` で見ていた）。
  const files = walkFiles(join(ROOT, ".claude"));
  const FORBIDDEN = [
    { re: /--add-label[^\n]*ready-for-ai|ready-for-ai[^\n]*--add-label/, why: "ready-for-ai を自分で付けている" },
    { re: /gh\s+pr\s+merge[^\n]*--auto/, why: "PR を自動 merge している" },
    { re: /gh\s+(pr|issue)[^\n]*--admin/, why: "保護を飛び越えている（--admin）" },
    { re: /gh\s+issue\s+close/, why: "Issue を自分で閉じている" },
    // ⚠ **`gh issue create` の禁止は外した**（2026-10-10。Owner 判断。`docs/adr/0117`）。
    //   ⚠ **前は「Issue を起こすのは人」だった**（2026-08-24。`docs/adr/0037`）。
    //   ⚠ **外したのは「起こす」だけ。**⚠ **閉じる・書き換える・ラベルを付けるは、⚠ 残っている。**
    //   ⚠ **`ready-for-ai` を付けるのは人だけ**（`CLAUDE.md` §7-2。⚠ 上の行が見ている）。
    //   ⚠ **起こすのと、⚠ 渡してよいと決めるのは別**（⚠ そこが人の判断）。
    // ⚠ **`gh issue edit` の禁止も外した**（2026-10-11。Owner 判断。`docs/adr/0120`）。
    //   ⚠ **外したのは「書き換える」。**⚠ **閉じる・ラベルを付けるは、⚠ 上の行が見張っている。**
    //   ⚠ **書き換え方の規則は `CLAUDE.md` §7-3**（⚠ 実測で確かめたことだけ／消さない／訂正を書く）。
  ];
  // ⚠ **地の文を読まない。手順として書かれた行だけを見る。**
  //   最初は「〜しない」を含む行を飛ばす形にしたが、**言い方の一覧は永遠に埋まらない**。
  //   実測（2026-08-19）: 「⚠ gh issue close は使わない。」で落ちた（「使わない」が漏れていた）。
  //   ⚠ CLAUDE.md 「コメント」の節と同じ踏み方（字面で拾うと、説明文まで拾う）。
  //   → .md はコード枠（```）の中だけ、それ以外は行コメントを落としてから見る。
  const steps = (f, src2) => {
    if (f.endsWith(".md")) {
      const out = []; let inFence = false;
      for (const line of src2.split("\n")) {
        if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
        if (inFence) out.push(line);
      }
      return out;
    }
    return src2.split("\n").map(dropCommentOrHash);
  };
  const hits = [];
  for (const f of files) {
    let src2 = ""; try { src2 = await readFile(f, "utf8"); } catch { continue; }
    for (const line of steps(f, src2))
      for (const g of FORBIDDEN)
        if (g.re.test(line)) hits.push(`${f.replace(ROOT + "/", "")}: ${g.why}`);
  }
  // ⚠ ラベルの意味が書かれていること。書いていないと、人も何を見て付けるか分からない
  //
  // ⚠ 2026-10-11 に CLAUDE.md から .claude/rules/ へ移した。CLAUDE.md 側には宛先だけが残る。
  //   ⚠ 宛先の行にも ready-for-ai の字は出るので、CLAUDE.md を見ていては何も見ていないのと同じ。
  //   ⚠ だから正本のファイルを見て、⚠ 「付けるのは人」まで書かれていることを見る。
  const RULE = ".claude/rules/owner-decisions.md";
  const rule = await readFile(join(ROOT, RULE), "utf8").catch(() => "");
  if (!/ready-for-ai/.test(rule)) hits.push(`${RULE} に ready-for-ai の意味が書かれていない`);
  else if (!/付けるのは人/.test(rule))
    hits.push(`${RULE} に「付けるのは人」が書かれていない（AI が付けてよいと読める）`);
  hits.length
    ? bad(`AI が人の判断を飛ばせる書き方が入っている: ${[...new Set(hits)].join(" / ")}`
        + `（ラベルを付けるのも merge するのも人。Skill は判定を返すところまで）`)
    : ok(`Skill と Hook は、人の判断を飛ばさない（${files.length} ファイル・`
        + `ラベル付与／自動 merge／--admin／Issue を 閉じる が無く、`
        + `ready-for-ai は人が付けると ${RULE} にある）`);
}

// 手元の作業の記録が、git に入らないこと。
//   書く道具は 2026-12-30 に外した。前の記録は手元に残るので、ここと .gitignore は残す。
//   .gitignore を読むだけにしない。git が実際に追跡していないことも見る（`git add -f` で入ったものは、
//   あとから無視しても追跡されたまま残る）。
head("手元の作業の記録が、git に入らない");
{
  const { execFileSync } = await import("node:child_process");
  const place = `.claude/${TELEMETRY_DIR_NAME}/`, offenders = [];
  try {
    const t = execFileSync("git", ["ls-files", place], { encoding: "utf8", cwd: ROOT }).trim();
    if (t) offenders.push(`git に入っている: ${t.split("\n").join("、")}`);
  } catch { offenders.push("git ls-files が使えない（追跡されていないことを確かめていない）"); }
  const ig = await readFile(join(ROOT, ".gitignore"), "utf8").catch(() => "");
  if (!ig.split("\n").map((l) => l.trim()).includes(place)) offenders.push(`.gitignore が ${place} を外していない`);
  offenders.length ? bad(`手元の作業の記録が、git に入りうる: ${offenders.join(" / ")}`)
    : ok(`手元の作業の記録は、git に入らない（${place} を追跡していない・.gitignore が外している）`);
}

// ---------- ⚠ 使い捨てを、⚠ repo に置いていないか ----------
// ⚠ **2026-09-01 に実際に踏んだ**（`docs/adr/0082` の PR で気づいた）。
//   ⚠ **検査の棚卸しに書いた `tmp-triage.mjs` を、⚠ `git add -A` で巻き込み、
//     ⚠ `main` まで入れた**（⚠ 配信物ではないので利用者には届かなかった）。
//   ⚠ **`.gitignore` は `tmp/` を無視していたが、⚠ 直下の `tmp-` は網の外だった。**
//
// ⚠ **`.gitignore` だけでは足りない。**⚠ **一度 `git add -f` で入ったものは、
//   ⚠ そのあと無視の設定を足しても、⚠ 追跡されたまま残る。**
// ⚠ **だから、⚠ 追跡しているものの側を見る**（⚠ `git ls-files`）。
{
  const { execFileSync } = await import("node:child_process");
  // ⚠ **追跡しているものだけを見る**（⚠ 手元の未追跡は、⚠ ここでは対象外）。
  const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter(Boolean);
  tracked.length === 0 && bad("git ls-files が空（⚠ この検査が何も見ていない）");

  // ⚠ **使い捨ての印。**⚠ **足すときは、⚠ 何を捕まえたいのかを書く。**
  const disposable = [
    [/(^|\/)tmp[-.]/, "tmp- で始まる（作業中の使い捨て）"],
    [/(^|\/)scratch[-.\/]/, "scratch（作業場）"],
    [/\.(log|bak|orig|rej|swp)$/, "編集や実行の残りかす"],
    [/(^|\/)(untitled|hoge|foo|test123)\b/i, "名前を付けずに置いたもの"],
  ];
  const mixture = [];
  for (const f of tracked)
    for (const [re, why] of disposable)
      if (re.test(f)) { mixture.push(`${f}（${why}）`); break; }

  mixture.length
    ? bad(`repo に使い捨てが混ざっている: ${mixture.join(" ／ ")}`
        + "（⚠ **`git add -A` が巻き込む。**⚠ **公開リポジトリなので、⚠ 誰でも読める**）")
    : ok(`repo に使い捨ては混ざっていない（⚠ 追跡している ${tracked.length} 本を見た）`);

  // ⚠ **symlink を追跡していないか**（2026-09-01。⚠ 実際に踏んだ）。
  //   ⚠ **worktree で親から `node_modules` を借りるために張った symlink を、
  //     ⚠ `git add -A` が拾い、⚠ `main` まで入れた。**
  //   ⚠ **`.gitignore` は `node_modules/` と書いていた。**⚠ **末尾の `/` はディレクトリだけ。**
  //     ⚠ **symlink はファイル扱いなので、⚠ 素通りした。**
  //   ⚠ **中身は「手元の絶対パス」**（⚠ `/home/<名前>/…`）。⚠ **`.claude/rules/git.md` に反する。**
  {
    const mark = execFileSync("git", ["ls-files", "-s"], { cwd: ROOT, encoding: "utf8" })
      .split("\n").filter(Boolean)
      .filter((l) => l.startsWith("120000"))
      .map((l) => l.split("\t").pop());
    mark.length
      ? bad(`symlink を追跡している: ${mark.join(" ／ ")}`
          + "（⚠ **中身は行き先の文字列。**⚠ **手元の絶対パスが公開リポジトリへ出る**）")
      : ok("symlink は 1 本も追跡していない（⚠ 手元の道筋を外へ出さない）");
  }

  // ⚠ **追跡しているものに、⚠ 手元の絶対パスが入っていないか**（`.claude/rules/git.md`）。
  //   ⚠ **`.claude/` の中は `test/check/guard.mjs` の別の節が見ている**（⚠ あちらは秘密）。
  //   ⚠ **こちらは「どこで作業しているか」。**⚠ **中身が守られていても、⚠ 道筋は読める。**
  {
    const { readFileSync: rfG } = await import("node:fs");
    const bannedText = /\/(home|Users)\/[A-Za-z0-9_.-]+\//;
    const omissions = [], failedCount = [];
    for (const f of tracked) {
      const realFile = join(ROOT, f);
      if (!existsSync(realFile)) continue;
      // ⚠ **読めなかったことを、⚠ 黙って飲まない**（2026-09-01。⚠ 実際に踏んだ）。
      //   ⚠ **`readFileSync` を取り込んでおらず、⚠ `catch` が全部飲んで、
      //     ⚠ 405 本を「見た」と言いながら 1 本も読んでいなかった。**
      //   ⚠ **読めないものが在ったら、⚠ そう言う**（⚠ 掟 §1: 取れなかった ≠ 無い）。
      let t = null;
      try { t = rfG(realFile, "utf8"); } catch { failedCount.push(f); continue; }
      if (t.length > 2_000_000) continue;
      const m = bannedText.exec(t);
      if (!m) continue;
      // ⚠ **「こう書くな」と言っている行は除く**（⚠ 検査が自分の説明を拾う。`CLAUDE.md` §5）
      const surroundings = t.slice(Math.max(0, m.index - 90), m.index + 60).replace(/\n/g, " ");
      if (/書かない|落とす|replace|正規表現|例|禁じ/.test(surroundings)) continue;
      omissions.push(f);
    }
    failedCount.length > tracked.length / 2 &&
      bad(`追跡しているものの ${failedCount.length} / ${tracked.length} 本を読めていない`
        + "（⚠ **この検査が何も見ていない**）");
    omissions.length
      ? bad(`追跡しているものに、手元の絶対パスが入っている: ${omissions.join(" ／ ")}`
          + "（⚠ **公開リポジトリ。**⚠ **どこで作業しているかが読める**。`.claude/rules/git.md`）")
      : ok(`追跡しているものに、手元の絶対パスは入っていない（⚠ ${tracked.length} 本を見た）`);
  }
}

// ⚠ **演習が、世界を変えていないか**（2026-09-04。`.claude/rules/testing.md`）。
//   ⚠ **今昔ではまだ踏んでいない。**⚠ **踏める口があるので、⚠ 踏む前に壁にする。**
//   ⚠ **規則だけでは約束にしかならない**（⚠ テンプレート側もそう言っている）。
//
// ⚠ **見るのは「検査が、⚠ 外の状態を動かす口を走らせていないか」だけ。**
//   ⚠ **読むのは自由**（⚠ 中身を静的に確かめるのは、⚠ むしろやるべきこと）。
//   ⚠ **走らせるのが駄目。**
{
  head("演習が世界を変えないか");

  // ⚠ **外の状態を動かす道具**（⚠ `.claude/rules/git.md` が人の許可を要求している）。
  //   ⚠ **走らせているところだけを見る。**⚠ **案内文の中の字を拾わない**
  //     （⚠ 実際に踏んだ: `bad()` の中の「`npx wrangler d1 create konjaku` で作った id を入れる」を
  //      ⚠ 呼び出しだと読んだ）。
  const execute = "(?:execFileSync|execSync|spawnSync|spawn)\\(\\s*";
  const tools = [
    [new RegExp(`${execute}["'\`](?:gh|/[\\w/]*/gh)["'\`]`), "gh（PR の作成・merge）"],
    [new RegExp(`${execute}["'\`][^"'\`]*(?:wrangler|npx)["'\`]`), "wrangler（配信）"],
    // ⚠ **git は読むのに使う**（`ls-files` ほか）。⚠ **push だけを見る。**
    [new RegExp(`${execute}["'\`]git["'\`]\\s*,\\s*\\[[^\\]]*["'\`]push["'\`]`), "git push"],
  ];

  const checkFiles = [];
  for (const f of walkFiles(join(ROOT, "test"))) if (f.endsWith(".mjs")) checkFiles.push(f);
  // ⚠ **1 本も見ていないなら、⚠ この検査は何も見ていない**
  if (checkFiles.length < 5) bad(`検査のファイルを ${checkFiles.length} 本しか見つけられない（⚠ この検査が何も見ていない）`);
  else {
    const omissions = [];
    for (const f of checkFiles) {
      // ⚠ **コメントを先に落とす**（`CLAUDE.md` §5）。
      //   ⚠ **落とさないと、⚠ この規則を説明したコメントを、⚠ 検査自身が拾う。**
      const stripped = (await readFile(f, "utf8")).replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
      const name = f.slice(ROOT.length).replace(/^\/+/, "");
      for (const [shape, whatKind] of tools) if (shape.test(stripped)) omissions.push(`${name} が ${whatKind} を呼んでいる`);
    }
    omissions.length
      ? bad(`検査が、⚠ 外の状態を動かしている: ${omissions.join(" ／ ")}`
          + "（⚠ **演習が世界を変えてはいけない**。`.claude/rules/testing.md`）")
      : ok(`検査は、⚠ 外の状態を動かす口を走らせていない（⚠ ${checkFiles.length} 本を見た。`
          + "⚠ 読むのは自由。⚠ 走らせるのが駄目）");
  }
}
