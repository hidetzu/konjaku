// 静的検査 — Eval が、集計で事実を曲げない（`.claude/tools/telemetry-eval.mjs`）
//
// ⚠ **`guard.mjs` とは別。**⚠ あちらは ⚠ **計測が作業を止めないか**。
//   ⚠ こちらは ⚠ **集計が、⚠ 観測していないことを言い出さないか。**
//
// ⚠ **ここが守っているもの**:
//     母数を混ぜない        ⚠ **終わっていない Task を、⚠ 0 秒として平均へ混ぜない**
//     最後の行を採る        ⚠ **`tasks.jsonl` は追記だけ**（同じ task_id が何度も出る）
//     読めない行を黙らせない ⚠ **捨てると、⚠ 母数が減ったことに誰も気づけない**
//     良し悪しを出さない    ⚠ **成功率・品質・自律性は観測していない**
//     生の記録を書き換えない ⚠ **Eval は読むだけ**
//
// ⚠ **字面で見ない。**⚠ **本物の関数を呼び、⚠ 本物の CLI を走らせて、⚠ 出てきたものを読む**
//   （`CLAUDE.md` §9: ⚠ **突き合わせる相手は、⚠ 別の道で得たものにする**）。
//
// ⚠ **道具は `test/check/lib.mjs` の 1 か所**（⚠ ここで持ち直さない）。

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { ROOT, ok, bad, head, BLOCK_COMMENT, HEAD_COMMENT } from "./lib.mjs";

head("Eval — 集計が事実を曲げない");

const TOOL = ".claude/tools/telemetry-eval.mjs";
const E = await import(pathToFileURL(join(ROOT, TOOL)).href);

// ---- 1. 数え方（⚠ **本物の関数を呼ぶ**） ----
// ⚠ **偶数件・奇数件・1 件・0 件を全部見る。**⚠ **0 件を 0 と答えないこと**が肝
//   （⚠ **0 件のとき 0 を返すと、⚠ 「測ったら 0 だった」に読める**。`CLAUDE.md` §1）。
{
  const fails = [];
  const eq = (got, want, what) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(`${what}: ${JSON.stringify(got)}（${JSON.stringify(want)} のはず）`);
  };
  eq(E.median([]), null, "median 0 件");
  eq(E.median([5]), 5, "median 1 件");
  eq(E.median([3, 1, 2]), 2, "median 奇数件");
  eq(E.median([4, 1, 3, 2]), 2.5, "median 偶数件（真ん中 2 つの平均）");
  eq(E.p90([]), null, "p90 0 件");
  eq(E.p90([7]), 7, "p90 1 件");
  // ⚠ **補間しない。**⚠ **実際に測った値を返す**（1..10 なら 9 番目）
  eq(E.p90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 9, "p90 10 件");
  eq(E.p90([5, 4, 3, 2, 1]), 5, "p90 5 件（並べ替えてから採る）");
  eq(E.mean([]), null, "mean 0 件");
  eq(E.mean([1, 2, 3]), 2, "mean 3 件");
  // ⚠ **元の配列を壊さない**（⚠ 壊すと、⚠ 呼んだ順で答えが変わる）
  const xs = [3, 1, 2]; E.median(xs); E.p90(xs);
  eq(xs, [3, 1, 2], "median / p90 が元の配列を並べ替えている");
  // ⚠ **所要時間。**⚠ **終わりが無いものは null**（⚠ **0 にしない**）
  eq(E.durationSec({ started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T10:02:30+09:00" }), 150, "所要時間 150 秒");
  eq(E.durationSec({ started_at: "2026-08-24T10:00:00+09:00", ended_at: null }), null, "終わりが無い");
  eq(E.durationSec({ started_at: "2026-08-24T10:00:00+09:00" }), null, "終わりの欄が無い");
  eq(E.durationSec({ started_at: "2026-08-24T10:00:00+09:00", ended_at: "こわれた" }), null, "終わりが読めない");
  eq(E.durationSec({ started_at: "2026-08-24T10:05:00+09:00", ended_at: "2026-08-24T10:00:00+09:00" }), null, "終わりが始まりより前");
  // ⚠ **時差をまたいでも同じ**（⚠ どちらも同じ瞬間を指している）
  eq(E.durationSec({ started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T01:01:00Z" }), 60, "時差をまたいだ所要時間");
  fails.length
    ? bad(`Eval の数え方が合っていない: ${fails.join(" / ")}`
        + `（⚠ 0 件のとき 0 を返さない。⚠ 終わっていないものを 0 秒にしない）`)
    : ok("Eval の数え方を動かして確認（median / p90 / mean を 0・1・奇数・偶数件、"
        + "所要時間を 6 通り。⚠ 0 件と未終了は null で返る・元の配列を壊さない）");
}

// ---- 2. 集計（⚠ **契約どおり最後の行を採り、⚠ 母数を混ぜない**） ----
{
  const fails = [];
  const T = (o) => ({ task_type: "prompt", grouping: "turn", turns: 1, session_ids: ["s"], result: "unknown", ...o });
  // ⚠ **同じ task_id が 3 行**（⚠ 追記だけなので実際に起こる）。⚠ **最後の行が現在の姿**
  const rows = [
    T({ task_id: "A", task_type: "issue_execute", grouping: "issue", turns: 1, session_ids: ["s1"],
        started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T10:01:00+09:00" }),
    T({ task_id: "A", task_type: "issue_execute", grouping: "issue", turns: 2, session_ids: ["s1", "s2"],
        started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T10:05:00+09:00" }),
    T({ task_id: "A", task_type: "issue_execute", grouping: "issue", turns: 3, session_ids: ["s1", "s2"],
        started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T10:10:00+09:00" }),
    // ⚠ **終わっていない**（⚠ 所要時間の母数に入ってはいけない）
    T({ task_id: "B", started_at: "2026-08-24T11:00:00+09:00", ended_at: null }),
    T({ task_id: "C", started_at: "2026-08-24T12:00:00+09:00", ended_at: "2026-08-24T12:00:30+09:00" }),
    // ⚠ **知らない種別**（⚠ 落ちない。⚠ **見える形で残る**）
    T({ task_id: "D", task_type: "issue_triage", started_at: "2026-08-24T13:00:00+09:00",
        ended_at: "2026-08-24T13:02:00+09:00" }),
    // ⚠ **task_id が無い行は Task として数えない**
    { task_type: "prompt", turns: 1 },
  ];
  const s = E.summarize(rows, [7, 42]);   // ⚠ 読めなかった行が 2 行あった、として渡す
  const yes = (c, what) => { if (!c) fails.push(what); };

  // ⚠ **最後の行が採られている**
  const a = s.by_type.find((r) => r.task_type === "issue_execute");
  yes(s.overall.tasks === 4, `Task 数が ${s.overall.tasks}（A・B・C・D の 4 件のはず）`);
  yes(a?.turns.median === 3, `同じ task_id の最後の行が採られていない（turns が ${a?.turns.median}。3 のはず）`);
  yes(a?.duration.median_sec === 600, `最後の行の所要時間になっていない（${a?.duration.median_sec} 秒。600 のはず）`);
  // ⚠ **終わっていない Task を、⚠ 所要時間へ混ぜない**
  yes(s.overall.duration.samples === 3, `所要時間の母数が ${s.overall.duration.samples}（A・C・D の 3 件のはず）`);
  yes(s.overall.duration.unfinished === 1, `終わっていない Task が ${s.overall.duration.unfinished} 件（B の 1 件のはず）`);
  yes(s.overall.duration.median_sec === 120, `所要時間の median が ${s.overall.duration.median_sec} 秒（30 / 120 / 600 の真ん中 = 120 のはず）`);
  // ⚠ **種別ごとに分かれている。**⚠ **知らない種別も残る**
  yes(s.by_type.length === 3, `種別が ${s.by_type.length} 種（prompt・issue_execute・issue_triage の 3 種のはず）`);
  yes(s.by_type[0]?.task_type === "prompt" && s.by_type[1]?.task_type === "issue_execute",
    `並び順が決め打ちになっていない: ${s.by_type.map((r) => r.task_type).join("、")}`);
  yes(s.by_type[2]?.task_type === "issue_triage",
    `知らない種別（issue_triage）が、うしろに残っていない: ${s.by_type.map((r) => r.task_type).join("、") || "（1 種も無い）"}`);
  // ⚠ **Turn と Session を、⚠ 1 個と複数で区別できている**
  const p = s.by_type.find((r) => r.task_type === "prompt");
  yes(p?.turns.one_turn === 1, `prompt の 1 Turn 率が ${p?.turns.one_turn}（1 のはず）`);
  yes(a?.turns.one_turn === 0, `issue_execute の 1 Turn 率が ${a?.turns.one_turn}（0 のはず）`);
  yes(p?.sessions.multi === 0, `prompt の複数 Session 率が ${p?.sessions.multi}（0 のはず）`);
  yes(a?.sessions.multi === 1, `issue_execute の複数 Session 率が ${a?.sessions.multi}（1 のはず）`);
  // ⚠ **まとめ方ごとの件数**
  yes(s.by_grouping.issue === 1 && s.by_grouping.turn === 3,
    `まとめ方ごとの件数が合わない: ${JSON.stringify(s.by_grouping)}`);
  // ⚠ **読めなかった行を黙らせない**
  yes(s.unreadable_lines === 2, `読めなかった行が ${s.unreadable_lines}（2 のはず）`);
  // ⚠ **JSON としては読めるが、⚠ task_id が無くて Task にできない行**も黙らせない
  //   ⚠ **原因が違うので、⚠ 読めなかった行とは別に数える**
  yes(s.invalid_task_rows === 1, `Task にできない行が ${s.invalid_task_rows}（task_id の無い 1 行のはず）`);
  // ⚠ **見ている期間は「集計に入っている、⚠ 最古と最新の観測時刻」**（2026-08-24。⚠ **実際にずれた**）。
  //   ⚠ **終わりの最後を終端にすると、⚠ まだ終わっていない Task の始まりが範囲の外へ出る。**
  //   ⚠ **B（11:00 開始・未終了）が、⚠ いちばん新しい観測時刻。**⚠ **D の終わり 13:02 より前。**
  //   ⚠ **だから、⚠ 終端は D の 13:02。**⚠ **ここは「終わりだけ」でも「始まりだけ」でも出せない。**
  yes(s.period.from === "2026-08-24T10:00:00+09:00", `期間の始まりが ${s.period.from}（10:00 のはず）`);
  yes(s.period.to === "2026-08-24T13:02:00+09:00", `期間の終わりが ${s.period.to}（13:02 のはず）`);
  {
    // ⚠ **未終了 Task の始まりが、⚠ 終わったどの Task よりも後**のとき（⚠ **指摘された形そのもの**）
    const late = E.summarize([
      T({ task_id: "X", started_at: "2026-08-24T20:00:00+09:00", ended_at: "2026-08-24T20:10:00+09:00" }),
      T({ task_id: "Y", started_at: "2026-08-24T21:00:00+09:00", ended_at: null }),
    ], []);
    yes(late.period.to === "2026-08-24T21:00:00+09:00",
      `未終了 Task の始まりが範囲の外に出ている（終わりが ${late.period.to}。21:00 のはず）`);
    // ⚠ **時差の違う書き方が混ざっても、⚠ 実際の瞬間で比べる。**
    //   ⚠ **文字列順と、⚠ 実際の前後が食い違う組を選ぶ**（⚠ でないと、⚠ どちらでも通ってしまう）:
    //     P の終わり "2026-08-25T00:30:00+09:00" = 15:30Z
    //     Q の終わり "2026-08-24T16:00:00Z"      = 16:00Z   ⚠ **こちらが後**
    //   ⚠ **文字列のまま並べると P が後に見える**（"2026-08-25…" > "2026-08-24…"）。
    const tz = E.summarize([
      T({ task_id: "P", started_at: "2026-08-24T09:00:00+09:00", ended_at: "2026-08-25T00:30:00+09:00" }),
      T({ task_id: "Q", started_at: "2026-08-24T15:00:00Z", ended_at: "2026-08-24T16:00:00Z" }),
    ], []);
    yes(tz.period.to === "2026-08-24T16:00:00Z",
      `時差の違う時刻を文字列のまま並べ替えている（終わりが ${tz.period.to}。16:00Z のはず）`);
  }
  // ⚠ **1 件も無いときに 0 を返さない**（⚠ **「測ったら 0 だった」に読める**）
  const empty = E.summarize([], []);
  yes(empty.overall.tasks === 0 && empty.overall.duration.median_sec === null
    && empty.overall.turns.one_turn === null && empty.by_type.length === 0,
    `記録が 0 件のとき、null ではなく数字を返している: ${JSON.stringify(empty.overall)}`);

  fails.length
    ? bad(`Eval の集計が事実を曲げている: ${fails.join(" / ")}`
        + `（⚠ 最後の行を採る／⚠ 終わっていないものを母数へ混ぜない）`)
    : ok(`Eval の集計を動かして確認（同じ task_id 3 行 → 最後を採る・未終了は所要時間の`
        + `母数 ${s.overall.duration.samples} 件に入らない・知らない種別が残る・`
        + `Turn と Session を 1 個／複数で区別・読めなかった行 ${s.unreadable_lines} 行と`
        + `Task にできない行 ${s.invalid_task_rows} 行を分けて数える・`
        + `⚠ 期間は最古と最新の観測時刻（未終了の始まりも時差の違う書き方も外さない）・`
        + `0 件のときは 0 ではなく null）`);
}

// ---- 3. ⚠ 本物を走らせる（⚠ **読むだけ／良し悪しを出さない**） ----
{
  const fails = [];
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, rmSync, writeFileSync, readFileSync: rfE } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const { tmpdir } = await import("node:os");

  const dir = mkdtempSync(join(tmpdir(), "konjaku-eval-"));
  const line = (o) => `${JSON.stringify(o)}\n`;
  writeFileSync(join(dir, "tasks.jsonl"),
    line({ ts: "x", task_id: "A", task_type: "prompt", grouping: "turn", issue: null,
           started_at: "2026-08-24T10:00:00+09:00", ended_at: "2026-08-24T10:01:00+09:00",
           session_ids: ["s1"], turns: 1, result: "unknown" })
    + "{ここで壊れている\n"     // ⚠ **途中に壊れた行**（⚠ 落ちずに、⚠ 数えられること）
    + line({ ts: "x", task_id: "B", task_type: "issue_execute", grouping: "issue", issue: "o/r#1",
             started_at: "2026-08-24T11:00:00+09:00", ended_at: null,
             session_ids: ["s2", "s3"], turns: 4, result: "unknown" }));
  writeFileSync(join(dir, "events.jsonl"), line({ ts: "x", event: "Stop", session_id: "s1" }));

  const digest = () => ["tasks.jsonl", "events.jsonl"]
    .map((f) => createHash("sha256").update(rfE(join(dir, f))).digest("hex")).join(" ");
  const before = digest();

  const run = (args) => execFileSync("node", [join(ROOT, TOOL), ...args], {
    cwd: ROOT, encoding: "utf8", timeout: 20_000,
    env: { ...process.env, KONJAKU_TELEMETRY_DIR: dir }, stdio: ["ignore", "pipe", "pipe"],
  });

  let text = "", json = null;
  try { text = run([]); } catch (e) { fails.push(`人が読む形で落ちた（status=${e?.status ?? "?"}）`); }
  try { json = JSON.parse(run(["--json"])); } catch (e) { fails.push(`--json が JSON として読めない（${e?.message ?? e}）`); }

  // ⚠ **壊れた行があっても、⚠ 残りを数え、⚠ 壊れた行数を名乗る**
  if (json) {
    if (json.overall.tasks !== 2) fails.push(`Task 数が ${json.overall.tasks}（2 のはず）`);
    if (json.unreadable_lines !== 1) fails.push(`読めなかった行が ${json.unreadable_lines}（1 のはず）`);
    if (json.overall.duration.samples !== 1) fails.push(`所要時間の母数が ${json.overall.duration.samples}（1 のはず）`);
    if (json.overall.duration.unfinished !== 1) fails.push(`終わっていない Task が ${json.overall.duration.unfinished}（1 のはず）`);
    // ⚠ **良し悪しを出さない**（⚠ **観測していないので、⚠ 名前ごと持たない**）
    const graded = JSON.stringify(json).match(
      /"(success|failure|quality|score|productivity|autonomy|pass|fail|good|bad)[a-z_]*"/gi);
    if (graded) fails.push(`Eval が良し悪しを出している: ${[...new Set(graded)].join("、")}`);
  }
  // ⚠ **どの欄が推定値かを、⚠ 出力自身が名乗る**（⚠ 読む側が字を読まなくても分かる）
  if (json && !(json.estimated_fields ?? []).includes("task_type"))
    fails.push("推定値の欄（task_type ほか）を、出力が名乗っていない");
  // ⚠ **人が読む形でも、⚠ 推定であることを断っている。**
  //   ⚠ **本文のどこかにあるだけでは足りない**（`CLAUDE.md` §9: ⚠ **別の文を拾って素通りする**）。
  //   ⚠ **実際に踏んだ**（2026-08-24）: 表の見出しから断りを消しても、
  //   ⚠ **下の「読み方」の別の文を拾って通った。**
  //   ⚠ **だから、⚠ 表のすぐ上に付いていることまで見る**（⚠ 行の位置で結びつける）。
  if (text) {
    const rows2 = text.split("\n");
    const head2 = rows2.findIndex((l) => /^\s+Type\s+Tasks\s+Finished/.test(l));
    if (head2 < 1) fails.push("種別ごとの表が出ていない");
    else if (!/task_type[^。\n]*推定値/.test(rows2[head2 - 1]))
      fails.push(`表のすぐ上に、task_type が推定値だという断りが無い: ${JSON.stringify(rows2[head2 - 1])}`);
    // ⚠ **束ね方の帰結だという断りは、⚠ 1 つの文の中で Turn 数と結びついていること**
    const sentences = text.split(/[。\n]/).map((t) => t.trim()).filter(Boolean);
    if (!sentences.some((t) => /Turn 数/.test(t) && /束ね方の帰結/.test(t)))
      fails.push("Turn 数の比較が束ね方の帰結だ、と 1 つの文で言っていない");
  }
  // ⚠ **読むだけ。**⚠ **走らせて中身が変わっていないこと**
  if (digest() !== before) fails.push("Eval を走らせたら、生の記録が変わった（⚠ 読むだけのはず）");
  // ⚠ **記録がまだ無いときに、⚠ 壊れない**
  const none = mkdtempSync(join(tmpdir(), "konjaku-eval-none-"));
  try {
    const out = execFileSync("node", [join(ROOT, TOOL)], {
      cwd: ROOT, encoding: "utf8", timeout: 20_000,
      env: { ...process.env, KONJAKU_TELEMETRY_DIR: none }, stdio: ["ignore", "pipe", "pipe"] });
    if (!/ありません/.test(out)) fails.push("記録がまだ無いときに、そう言っていない");
  } catch (e) { fails.push(`記録がまだ無いときに落ちた（status=${e?.status ?? "?"}）`); }
  // ⚠ **書いた先を、⚠ 本当に読めるか**（2026-08-24）。
  //   ⚠ **置き場所は `.claude/telemetry-dir.mjs` の 1 か所に寄せた。**
  //   ⚠ **片方だけが自前で決め始めても、⚠ 字を見るだけでは気づけない**（⚠ 実証した）。
  //   ⚠ **だから、⚠ 既定の置き場所のまま 1 往復させて、⚠ 読む側が見つけるかで見る。**
  //   ⚠ **`KONJAKU_TELEMETRY_DIR` を渡さない**（⚠ 渡すと、⚠ 両方に同じ答えを教えてしまう）。
  {
    const home = mkdtempSync(join(tmpdir(), "konjaku-roundtrip-"));
    const env = { ...process.env, CLAUDE_PROJECT_DIR: home };
    delete env.KONJAKU_TELEMETRY_DIR;
    const hook = join(ROOT, ".claude/hooks/telemetry.mjs");
    try {
      for (const input of [
        { hook_event_name: "UserPromptSubmit", session_id: "rt-1", prompt_id: "rt-p1", prompt: "ふつうの依頼" },
        { hook_event_name: "Stop", session_id: "rt-1", prompt_id: "rt-p1", last_assistant_message: "はい" },
      ]) execFileSync("node", [hook], { input: JSON.stringify(input), cwd: ROOT, encoding: "utf8",
            env, timeout: 20_000, stdio: ["pipe", "pipe", "pipe"] });
      const out = execFileSync("node", [join(ROOT, TOOL), "--json"],
        { cwd: ROOT, encoding: "utf8", env, timeout: 20_000, stdio: ["ignore", "pipe", "pipe"] });
      // ⚠ **記録が無いと、⚠ 読む側は「まだありません」と人の言葉で答える**（⚠ JSON にならない）。
      //   ⚠ **それ自体が「書いた先を見ていない」ことの印。**⚠ **そう名乗る**
      //   （⚠ パースの失敗として報せない。⚠ **落ちた理由が狙った主張になっていないと読めない**）。
      let seen = null; try { seen = JSON.parse(out); } catch {}
      if (!seen)
        fails.push("読む側が、書いた先に記録を見つけていない（⚠ 書く側と読む側が別の場所を指している）");
      else if (seen.overall.tasks !== 1)
        fails.push(`書いた先を読めていない（読む側が見つけた Task は ${seen.overall.tasks} 件。1 件のはず）`
          + `（⚠ 書く側と読む側が、⚠ 別の場所を指している）`);
    } catch (e) {
      fails.push(`既定の置き場所で 1 往復できない（${String(e.message).slice(0, 60)}）`);
    }
    rmSync(home, { recursive: true, force: true });
  }
  rmSync(dir, { recursive: true, force: true });
  rmSync(none, { recursive: true, force: true });

  fails.length
    ? bad(`Eval を実際に走らせたら合わない: ${fails.join(" / ")}`
        + `（⚠ 読むだけ／⚠ 観測していないことを言わない）`)
    : ok("Eval を実際に走らせて確認（人が読む形と --json の 2 通り・壊れた行 1 行を数えて残りは集計・"
        + "未終了は所要時間の母数に入らない・良し悪しの欄を 1 つも持たない・"
        + "推定値であることを両方で名乗る・生の記録は 1 バイトも変わらない・記録が無くても落ちない・"
        + "⚠ 既定の置き場所のまま 1 往復して、⚠ 書いた先を読む側が見つけられる）");
}

// ⚠ **Owner の手を、⚠ 観測できたぶんだけ出しているか**（2026-09-05。hidetzu/konjaku#471）。
//
// ⚠ **相手（Claude Code）がいま何を返すかは主張しない**（`CLAUDE.md` §9）。
//   ⚠ **記録はこちらで作る。**⚠ **見るのは「その記録から、⚠ 何をどう言うか」。**
// ⚠ **`ownerOf` を直に呼ぶ。**⚠ **Slack にも Claude Code にも触らない。**
{
  head("Owner の手（⚠ 観測できたものだけ）");
  const 欠け = [];
  let O = null;
  try { O = (await import("../../.claude/tools/telemetry-eval.mjs")).ownerOf; }
  catch (e) { 欠け.push(`ownerOf を読めない: ${e.message}`); }

  if (!O) {
    欠け.push("ownerOf を読めていない（⚠ この検査が何も見ていない）");
  } else {
    const 行 = [
      // ⚠ 通った道具
      { event: "PreToolUse", session_id: "s", prompt_id: "p1", tool_name: "Bash", tool_use_id: "t1" },
      { event: "PostToolUse", session_id: "s", prompt_id: "p1", tool_name: "Bash", tool_use_id: "t1" },
      // ⚠ 止まった道具（⚠ PostToolUse が来ない）
      { event: "PreToolUse", session_id: "s", prompt_id: "p1", tool_name: "Edit", tool_use_id: "t2" },
      // ⚠ 本文で聞いた Turn
      { event: "Stop", session_id: "s", prompt_id: "p1", ask_inline: true, ask_inline_rule: "末尾が疑問（v1）" },
      // ⚠ `AskUserQuestion` を使った Turn は、⚠ Decision であって、⚠ 本文で聞いたではない
      { event: "PreToolUse", session_id: "s", prompt_id: "p2", tool_name: "AskUserQuestion", tool_use_id: "t3" },
      { event: "PostToolUse", session_id: "s", prompt_id: "p2", tool_name: "AskUserQuestion", tool_use_id: "t3" },
      { event: "OwnerAsk", session_id: "s", outcome: "answered", waited_ms: 30000 },
      { event: "Stop", session_id: "s", prompt_id: "p2", ask_inline: true, ask_inline_rule: "末尾が疑問（v1）" },
      // ⚠ 欄を持たない古い Turn（⚠ 分母に入れない）
      { event: "Stop", session_id: "s", prompt_id: "p3" },
    ];
    const o = O(行);

    // ⚠ 1. ⚠ **止まった道具を数える。**⚠ **通ったものは数えない。**
    if (o.tool_stopped !== 1) 欠け.push(`止まった道具が ${o.tool_stopped}（1 のはず）`);
    if (o.tool_calls !== 3) 欠け.push(`道具の呼び出しが ${o.tool_calls}（3 のはず）`);

    if (o.asked_turns !== 1) 欠け.push(`道具で聞いた Turn が ${o.asked_turns}（1 のはず）`);
    // ⚠ 2. ⚠ **`AskUserQuestion` を使った Turn を、⚠ 本文で聞いたに数えない**
    if (o.ask_inline !== 1)
      欠け.push(`本文で聞いたが ${o.ask_inline}（1 のはず。⚠ AskUserQuestion の Turn を数えている）`);

    // ⚠ 3. ⚠ **欄を持たない行を、⚠ 分母に入れない**（`CLAUDE.md` §6）。
    //   ⚠ **入れると「0 / 745」になり、⚠ 「一度も聞いていない」と読まれる。**
    if (o.ask_inline_judged !== 2)
      欠け.push(`判定できた Turn が ${o.ask_inline_judged}（2 のはず。⚠ 欄の無い行を混ぜている）`);
    if (o.turns !== 3) 欠け.push(`Turn が ${o.turns}（3 のはず）`);

    // ⚠ 4. ⚠ **どの規則で決めたかを名乗る**（⚠ 規則を変えたら、⚠ 前後で比べられなくなる）
    if (!o.ask_inline_rule) 欠け.push("本文で聞いたの判定規則を名乗っていない");

    // ⚠ 5. ⚠ **取れないものを名乗る**（⚠ 欄が無いだけだと「0 件」と読まれる）
    if (!Array.isArray(o.missing) || !o.missing.includes("intervention"))
      欠け.push("Owner Intervention が取れないことを名乗っていない");

    // ⚠ 6. ⚠ **「拒否」と言わない**（⚠ 観測しているのは「止まった」まで）
    const 名 = JSON.stringify(Object.keys(o));
    if (/deny|denied|reject|拒否/i.test(名))
      欠け.push(`欄の名前が「拒否」を主張している: ${名}`);

    // ⚠ 7. ⚠ **採点しない**（`docs/adr/0036`）
    const 採点 = JSON.stringify(o).match(/"(success|failure|quality|score|autonomy|good|bad)[a-z_]*"/gi);
    if (採点) 欠け.push(`Owner の欄が良し悪しを出している: ${[...new Set(採点)].join("、")}`);
  }

  // ⚠ **書く側が、⚠ 突き合わせに要るものを残しているか**
  const 素 = readFileSync(join(ROOT, ".claude/hooks/telemetry.mjs"), "utf8")
    .replace(BLOCK_COMMENT, " ").replace(HEAD_COMMENT, " ");
  for (const [語, なぜ] of [
    ["tool_use_id", "Pre と Post を突き合わせられない"],
    ["ask_inline", "本文で聞いたかが分からない"],
    ["ask_inline_rule", "どの規則で決めたかが分からない"],
  ]) if (!素.includes(語)) 欠け.push(`telemetry.mjs が ${語} を残していない（⚠ ${なぜ}）`);
  // ⚠ **本文を持たない**（⚠ 判定はフックの中で終える）
  if (/last_assistant_message\s*[,}]/.test(素.replace(/const reply[^\n]*\n/, "")))
    欠け.push("telemetry.mjs が返答の本文を記録に載せている");

  // ⚠ **Task 単位（7a / 7b）**（2026-09-05。hidetzu/konjaku#471。Owner 指示）。
  {
    let P = null;
    try { P = (await import("../../.claude/tools/telemetry-eval.mjs")).perTaskOf; }
    catch (e) { 欠け.push(`perTaskOf を読めない: ${e.message}`); }
    if (!P) 欠け.push("perTaskOf を読めていない（⚠ この検査が何も見ていない）");
    else {
      const 行 = [
        // ⚠ T1: ⚠ 手が入らず、⚠ PR まで通った
        { event: "UserPromptSubmit", ts: "2026-09-05T10:00:00", session_id: "s", prompt_id: "p1", task_id: "T1" },
        { event: "PreToolUse", ts: "2026-09-05T10:01:00", session_id: "s", prompt_id: "p1", tool_name: "Bash", tool_use_id: "a1" },
        { event: "PostToolUse", ts: "2026-09-05T10:02:00", session_id: "s", prompt_id: "p1", tool_name: "Bash", tool_use_id: "a1", pr_command: "create" },
        { event: "Stop", ts: "2026-09-05T10:03:00", session_id: "s", prompt_id: "p1", task_id: "T1", ask_inline: false },
        // ⚠ T2: ⚠ Slack で聞いた（⚠ 手が入った）
        { event: "UserPromptSubmit", ts: "2026-09-05T11:00:00", session_id: "s", prompt_id: "p2", task_id: "T2" },
        { event: "OwnerAsk", ts: "2026-09-05T11:01:00", session_id: "s", outcome: "answered", waited_ms: 30000 },
        { event: "Stop", ts: "2026-09-05T11:02:00", session_id: "s", prompt_id: "p2", task_id: "T2", ask_inline: false },
        // ⚠ T3: ⚠ 道具が止まった（⚠ 手が入った）
        { event: "UserPromptSubmit", ts: "2026-09-05T12:00:00", session_id: "s", prompt_id: "p3", task_id: "T3" },
        { event: "PreToolUse", ts: "2026-09-05T12:01:00", session_id: "s", prompt_id: "p3", tool_name: "Bash", tool_use_id: "a2" },
        { event: "Stop", ts: "2026-09-05T12:02:00", session_id: "s", prompt_id: "p3", task_id: "T3", ask_inline: false },
        // ⚠ T4: ⚠ 本文で聞いた（⚠ 手が入った）
        { event: "UserPromptSubmit", ts: "2026-09-05T13:00:00", session_id: "s", prompt_id: "p4", task_id: "T4" },
        { event: "Stop", ts: "2026-09-05T13:01:00", session_id: "s", prompt_id: "p4", task_id: "T4", ask_inline: true },
        // ⚠ T5: ⚠ 欄を持たない（⚠ フックを足す前）。⚠ 分母に入れない
        { event: "UserPromptSubmit", ts: "2026-09-04T09:00:00", session_id: "s", prompt_id: "p5", task_id: "T5" },
        { event: "Stop", ts: "2026-09-04T09:01:00", session_id: "s", prompt_id: "p5", task_id: "T5" },
        // ⚠ T6: ⚠ 道具は動いたが、⚠ ask_inline を持つ Stop が無い（⚠ フックを足す前）。
        //   ⚠ **分母に入れない。**⚠ **この標本が無いと、⚠ 分母を広げても素通りする**（⚠ 実際にした）。
        { event: "UserPromptSubmit", ts: "2026-09-04T10:00:00", session_id: "s", prompt_id: "p6", task_id: "T6" },
        { event: "PostToolUse", ts: "2026-09-04T10:01:00", session_id: "s", prompt_id: "p6", tool_name: "Bash", tool_use_id: "a3", pr_command: "create" },
        { event: "Stop", ts: "2026-09-04T10:02:00", session_id: "s", prompt_id: "p6", task_id: "T6" },
        // ⚠ T7: ⚠ 手が入った（Slack で聞いた）のに、⚠ PR まで通った。
        //   ⚠ **7b は 7a の部分集合。**⚠ **この標本が無いと、⚠ 部分集合でなくしても素通りする**（⚠ 実際にした）。
        { event: "UserPromptSubmit", ts: "2026-09-05T14:00:00", session_id: "s", prompt_id: "p7", task_id: "T7" },
        { event: "OwnerAsk", ts: "2026-09-05T14:01:00", session_id: "s", outcome: "answered", waited_ms: 20000 },
        { event: "PostToolUse", ts: "2026-09-05T14:02:00", session_id: "s", prompt_id: "p7", tool_name: "Bash", tool_use_id: "a4", pr_command: "merge" },
        { event: "Stop", ts: "2026-09-05T14:03:00", session_id: "s", prompt_id: "p7", task_id: "T7", ask_inline: false },
        // T8: 端末で答えた（Slack の口を外したあと）。OwnerAsk は無く、道具は通っている。手は入っている。
        { event: "UserPromptSubmit", ts: "2026-09-05T15:00:00", session_id: "s", prompt_id: "p8", task_id: "T8" },
        { event: "PreToolUse", ts: "2026-09-05T15:01:00", session_id: "s", prompt_id: "p8", tool_name: "AskUserQuestion", tool_use_id: "a5" },
        { event: "PostToolUse", ts: "2026-09-05T15:02:00", session_id: "s", prompt_id: "p8", tool_name: "AskUserQuestion", tool_use_id: "a5" },
        { event: "Stop", ts: "2026-09-05T15:03:00", session_id: "s", prompt_id: "p8", task_id: "T8", ask_inline: false },
        // ⚠ session_id を持たない古い OwnerAsk。⚠ 結べない
        { event: "OwnerAsk", ts: "2026-09-01T09:00:00", outcome: "timeout", waited_ms: 180000 },
      ];
      const r = P(行);
      // ⚠ 1. ⚠ **分母は「3 つとも観測できた Task」だけ**（⚠ T5 を入れない）
      if (r.観測できた !== 6)
        欠け.push(`観測できた Task が ${r.観測できた}（6 のはず。⚠ 欄の無い Task を混ぜている）`);
      // ⚠ 2. ⚠ **手が入らなかったのは T1 だけ**
      if (r.手が入らなかった !== 1)
        欠け.push(`手が入らなかった Task が ${r.手が入らなかった}（1 のはず）`);
      // ⚠ 3. ⚠ **PR まで観測できたのも T1 だけ**
      if (r.PRまで観測できた !== 1)
        欠け.push(`PR まで観測できた Task が ${r.PRまで観測できた}（1 のはず）`);
      // ⚠ 4. ⚠ **結べなかった OwnerAsk を、⚠ 黙って捨てない**
      if (r.結べなかった_OwnerAsk !== 1)
        欠け.push(`結べなかった OwnerAsk が ${r.結べなかった_OwnerAsk}（1 のはず。⚠ 黙って捨てている）`);
      // ⚠ 5. ⚠ **採点しない**（`docs/adr/0036`）
      const 採点2 = JSON.stringify(r).match(/"(success|failure|quality|score|autonomy|good|bad|rate)[a-z_]*"/gi);
      if (採点2) 欠け.push(`Task 単位の欄が良し悪しを出している: ${[...new Set(採点2)].join("、")}`);
    }
    // ⚠ **書く側が、⚠ 結ぶのに要るものを残しているか**
    if (!/pr_command/.test(素))
      欠け.push("telemetry.mjs が pr_command を残していない（⚠ PR まで観測できない）");
    // ⚠ **命令の字を持たない**（⚠ 判定はフックの中で終える）
    if (/tool_input:\s*IN\.tool_input/.test(素))
      欠け.push("telemetry.mjs が道具の中身を記録に載せている");
  }

  欠け.length
    ? bad(`Owner の手の出し方が壊れている: ${欠け.join(" ／ ")}`)
    : ok("Owner の手は、⚠ 止まった道具・⚠ 道具で聞いた・⚠ 本文で聞いた だけを出し、"
        + "⚠ 拒否とは言わず、⚠ 欄の無い行を分母に入れず、⚠ 取れないものを名乗る");
}

// ⚠ **見て決めた決定（⚠ 人が入れた値）**（2026-09-05。Owner 指示）。
//
// ⚠ **ここだけ、⚠ 観測ではない値を扱う。**⚠ **だから、⚠ 見るのは 2 つ。**
//     ⚠ **人が入れた値だと名乗っているか**（⚠ 名乗らないと、⚠ 推定が実測の顔をする。§1）
//     ⚠ **既存の台帳（Owner の手・Task 単位）を 1 も動かしていないか**（⚠ 定義を濁らせない）
//
// ⚠ **字面で見ない。**⚠ **書く口を実際に走らせ、⚠ 読む口の出した数を読む**（`CLAUDE.md` §9）。
{
  head("見て決めた決定（⚠ 人が入れた値）");
  const 欠け = [];
  const { execFileSync: exD } = await import("node:child_process");
  const { mkdtempSync, rmSync, writeFileSync, readFileSync: rfD, existsSync: exsD } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const TOOL_D = ".claude/tools/decision.mjs";

  let D = null;
  try { D = await import(pathToFileURL(join(ROOT, TOOL_D)).href); }
  catch (e) { 欠け.push(`decision.mjs を読めない: ${e.message}`); }
  if (!D) 欠け.push("decision.mjs を読めていない（⚠ この検査が何も見ていない）");

  if (D) {
    // ---- 1. ⚠ 値は 3 つだけ（⚠ 増やさないと決めてある）----
    const 値 = D.OUTCOMES ?? [];
    if (JSON.stringify(値) !== JSON.stringify(["即決", "迷った", "後で戻した"]))
      欠け.push(`値が 3 つではない: ${JSON.stringify(値)}`);

    // ---- 2. ⚠ キーは PR 番号（⚠ 裸の番号のままにしない。`CLAUDE.md` §9）----
    // ⚠ **番号は組み立てて渡す。**⚠ **`#` と数字を続けて書かない**
    //   （⚠ この repo の Issue 番号を埋めない、という別の検査が、⚠ ここの字を拾う）。
    const K = D.prKeyOf;
    const N = "487";
    if (K(N, "o/r") !== `o/r#${N}`) 欠け.push(`裸の番号に repo を付けていない: ${K(N, "o/r")}`);
    if (K(`#${N}`, "o/r") !== `o/r#${N}`) 欠け.push(`井桁つきを読めていない: ${K(`#${N}`, "o/r")}`);
    if (K(`a/b#${N}`, "o/r") !== `a/b#${N}`) 欠け.push(`repo つきを書き換えている: ${K(`a/b#${N}`, "o/r")}`);
    // ⚠ **repo を読めないときは番号だけ**（⚠ 落とさない。⚠ 呼んだ側が名乗る）
    if (K(N, null) !== `#${N}`) 欠け.push(`repo が無いときに番号を残していない: ${K(N, null)}`);
    if (K("ではない", "o/r") !== null) 欠け.push("番号でないものを通している");

    // ---- 3. ⚠ 最後の行を採る（⚠ **「後で戻した」があとから効く**）----
    const r = D.decisionsOf([
      { ts: "1", pr: "o/r#1", outcome: "即決" },
      { ts: "2", pr: "o/r#2", outcome: "迷った" },
      { ts: "3", pr: "o/r#1", outcome: "後で戻した" },   // ⚠ あとから書き戻した
      { ts: "4", pr: "o/r#3", outcome: "よかった" },     // ⚠ 3 つのどれでもない
      { ts: "5", outcome: "即決" },                      // ⚠ PR を持たない
    ]);
    if (r.記録がある_PR !== 3) 欠け.push(`記録がある PR が ${r.記録がある_PR}（3 のはず）`);
    if (r.値ごと?.即決 !== 0)
      欠け.push(`即決 が ${r.値ごと?.即決}（0 のはず。⚠ 後で戻した が効いていない）`);
    if (r.値ごと?.後で戻した !== 1) 欠け.push(`後で戻した が ${r.値ごと?.後で戻した}（1 のはず）`);
    if (r.値ごと?.迷った !== 1) 欠け.push(`迷った が ${r.値ごと?.迷った}（1 のはず）`);
    // ⚠ **黙って捨てない**（⚠ 捨てると、⚠ 母数が減ったことに誰も気づけない）
    if (r.不明 !== 1) 欠け.push(`知らない値が ${r.不明}（1 のはず。⚠ 黙って捨てている）`);
    if (r.PRが無い行 !== 1) 欠け.push(`PR を持たない行が ${r.PRが無い行}（1 のはず。⚠ 黙って捨てている）`);
    // ⚠ **人が入れた値だと、⚠ 出力自身が名乗る**
    if (r.kind !== "entered_by_human") 欠け.push("人が入れた値だと、出力が名乗っていない");
    // ⚠ **良し悪しを出さない**（`docs/adr/0036`）
    const 採点 = JSON.stringify(r).match(/"(success|failure|quality|score|autonomy|good|bad|rate)[a-z_]*"/gi);
    if (採点) 欠け.push(`決定の欄が良し悪しを出している: ${[...new Set(採点)].join("、")}`);
  }

  // ---- 4. ⚠ 書く口を、⚠ 実際に走らせる ----
  const dir = mkdtempSync(join(tmpdir(), "konjaku-dec-"));
  const 走る = (args, env) => {
    try {
      const out = exD("node", [join(ROOT, TOOL_D), ...args], {
        cwd: ROOT, encoding: "utf8", timeout: 20_000,
        env: { ...process.env, KONJAKU_TELEMETRY_DIR: dir, ...env }, stdio: ["ignore", "pipe", "pipe"],
      });
      return { status: 0, out };
    } catch (e) { return { status: e?.status ?? -1, out: e?.stdout ?? "" }; }
  };
  const 行数 = () => {
    const f = join(dir, "decisions.jsonl");
    return exsD(f) ? rfD(f, "utf8").split("\n").filter(Boolean).length : 0;
  };
  // ⚠ **3 つ以外は書かない。**⚠ **止まってよい**（⚠ これはフックではない）
  if (走る(["--pr=1", "--outcome=よかった"]).status === 0)
    欠け.push("3 つ以外の値を受け付けている");
  if (行数() !== 0) 欠け.push("受け付けなかったのに書いている");
  // ⚠ **置き場が無いときは、⚠ 作らずに止まる**（⚠ 台帳を 2 つにしない）
  {
    const 無い = join(dir, "ここには無い");
    const s = 走る(["--pr=1", "--outcome=即決"], { KONJAKU_TELEMETRY_DIR: 無い });
    if (s.status === 0) 欠け.push("記録の置き場が無いのに、書けたことになっている");
    if (exsD(無い)) 欠け.push("記録の置き場を、勝手に作っている（⚠ 台帳が 2 つになる）");
  }
  // ⚠ **書く → あとから書き戻す**（⚠ 通しで、⚠ 最後の値が効くこと）
  if (走る(["--pr=487", "--outcome=即決"]).status !== 0) 欠け.push("ふつうに書けない");
  if (走る(["--pr=487", "--outcome=後で戻した"]).status !== 0) 欠け.push("あとから書き戻せない");
  // ⚠ **書き換えない。**⚠ **足すだけ**（⚠ 前の行が残っていること）
  if (行数() !== 2) 欠け.push(`書き戻したら行が ${行数()}（2 のはず。⚠ 前の行を書き換えている）`);

  // ---- 5. ⚠ **既存の台帳を動かしていない**（⚠ ここが本命）----
  //
  // ⚠ **「Owner の手が入らなかった」は、⚠ フックが書いた事実だけで出す数。**
  //   ⚠ **人が入れた値が 1 でも混ざったら、⚠ あの数が何の数か言えなくなる。**
  // ⚠ **決定の記録がある／無い の 2 通りで走らせて、⚠ 同じであることを見る。**
  {
    writeFileSync(join(dir, "tasks.jsonl"),
      `${JSON.stringify({ ts: "x", task_id: "A", task_type: "prompt", grouping: "turn", issue: null,
        started_at: "2026-09-05T10:00:00+09:00", ended_at: "2026-09-05T10:01:00+09:00",
        session_ids: ["s1"], turns: 1, result: "unknown" })}\n`);
    writeFileSync(join(dir, "events.jsonl"),
      `${JSON.stringify({ ts: "2026-09-05T10:00:00", event: "UserPromptSubmit", session_id: "s1", prompt_id: "p1", task_id: "A" })}\n`
      + `${JSON.stringify({ ts: "2026-09-05T10:01:00", event: "Stop", session_id: "s1", prompt_id: "p1", task_id: "A", ask_inline: false })}\n`);
    const 読む = () => {
      try {
        return JSON.parse(exD("node", [join(ROOT, TOOL), "--json"], {
          cwd: ROOT, encoding: "utf8", timeout: 20_000,
          env: { ...process.env, KONJAKU_TELEMETRY_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] }));
      } catch (e) { 欠け.push(`Eval が落ちた（status=${e?.status ?? "?"}）`); return null; }
    };
    const 決定あり = 読む();
    // ⚠ **決定の記録を、⚠ いったん外して、⚠ もう一度読む**
    const 控え = rfD(join(dir, "decisions.jsonl"), "utf8");
    rmSync(join(dir, "decisions.jsonl"));
    const 決定なし = 読む();
    writeFileSync(join(dir, "decisions.jsonl"), 控え);

    if (決定あり && 決定なし) {
      for (const 欄 of ["owner", "per_task", "overall", "by_type"])
        if (JSON.stringify(決定あり[欄]) !== JSON.stringify(決定なし[欄]))
          欠け.push(`決定を記録したら ${欄} が動いた（⚠ 台帳が混ざっている）`);
      // ⚠ **決定のほうは、⚠ ちゃんと出ていること**（⚠ 動かないことだけ見ると、⚠ 何も出さなくても通る）
      if (決定あり.decisions?.記録がある_PR !== 1)
        欠け.push(`決定の記録が ${決定あり.decisions?.記録がある_PR}（1 のはず）`);
      if (決定あり.decisions?.値ごと?.後で戻した !== 1)
        欠け.push("最後の行（後で戻した）を採っていない");
      // ⚠ **無い ≠ 0 件**（`CLAUDE.md` §1）
      if (決定なし.decisions !== null)
        欠け.push("決定の記録が無いのに、0 件として出している（⚠ 無い ≠ 0 件）");
    }
    // ⚠ **読むだけ**（⚠ Eval を走らせて、⚠ 決定の記録が 1 バイトも変わっていないこと）
    if (rfD(join(dir, "decisions.jsonl"), "utf8") !== 控え)
      欠け.push("Eval を走らせたら、決定の記録が変わった（⚠ 読むだけのはず）");

    // ---- 6. ⚠ 人が読む形でも名乗る（⚠ **数のすぐ上で、⚠ 1 つの文の中で**）----
    //
    // ⚠ **本文のどこかにあるだけでは足りない**（`CLAUDE.md` §9: ⚠ **別の文を拾って素通りする**）。
    try {
      const 文 = exD("node", [join(ROOT, TOOL)], {
        cwd: ROOT, encoding: "utf8", timeout: 20_000,
        env: { ...process.env, KONJAKU_TELEMETRY_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] });
      const 行たち = 文.split("\n");
      const i = 行たち.findIndex((l) => /^\s*記録がある PR:/.test(l));
      if (i < 1) 欠け.push("見て決めた決定の節が出ていない");
      else if (!/人が入れた[^。\n]*観測ではない/.test(行たち[i - 1]))
        欠け.push(`決定の数のすぐ上で、人が入れた値だと言っていない: ${JSON.stringify(行たち[i - 1])}`);
      // ⚠ **良し悪しではない、と言っていること**（⚠ 即決が多い＝良い、と読まれる）
      const 文たち = 文.split(/[。\n]/).map((t) => t.trim()).filter(Boolean);
      if (!文たち.some((t) => /即決/.test(t) && /良い/.test(t)))
        欠け.push("即決が良いという意味ではない、と 1 つの文で言っていない");
    } catch (e) { 欠け.push(`人が読む形で落ちた（status=${e?.status ?? "?"}）`); }
  }
  rmSync(dir, { recursive: true, force: true });

  欠け.length
    ? bad(`見て決めた決定の記録が壊れている: ${欠け.join(" ／ ")}`
        + `（⚠ 値は 3 つ・⚠ 最後の行を採る・⚠ 人が入れた値だと名乗る・⚠ 既存の台帳を動かさない）`)
    : ok("見て決めた決定は、⚠ 3 つの値だけを人が入れ、⚠ あとから書き戻せ（前の行は残る）、"
        + "⚠ 人が入れた値だと名乗り、⚠ 「Owner の手が入らなかった」を 1 も動かさない");
}
