// 成長と健康を、閾値に照らして判定する（2026-10-10。`docs/adr/0112`）。
//
// ⚠ **`stats` とは責務が違う。**⚠ **あちらは「何が起きたか」。**⚠ **ここは「何が言えるか」。**
//   ⚠ **同じ問いに答える実装を 2 つ持たない**（`CLAUDE.md` §3）。⚠ **叩く口は stats から借りる。**
//
// ⚠ **分母が足りなければ「まだ言えない」と言う。**⚠ **推測で埋めない**（`CLAUDE.md` §1）。
//
// ⚠ **ここに書いていた教訓そのものが、⚠ 誤りだった**（2026-10-10 に直した）。
//   ⚠ **前はこう書いてあった**: ⚠ 「直近 14 日だけを見て『共有ループが回っていない』と
//     ⚠ 繰り返したが、⚠ 全期間では 1 件の共有から 2.3 人が開いていた」。
//   ⚠ **その「2.3 倍」が、⚠ 別のものを数えた数だった**（`docs/adr/0112` の追記 2）。
//   ⚠ **訪問の数で測り直すと、⚠ 外から開かれた訪問は 0 件。**
//   ⚠ **「小さい分母で決めない」は正しいが、⚠ 例として挙げた数字が嘘だった。**
//
// ## 使い方
//
//   npm run gate                       ⚠ 全期間で判定する（⚠ 窓は直近 14 日）
//   npm run gate -- --since=2026-10-11 ⚠ その日からを窓にする（⚠ 掲載を更新した日など）
//   npm run gate -- --sql              ⚠ 打つ SQL を出すだけ（⚠ 叩かない）
import { __test } from "./stats.mjs";
import { dateString, daysAgo, dayNumber } from "../public/domain/record-date.js";

const SQL_ONLY = process.argv.includes("--sql");

// ⚠ **窓**（⚠ 成長を、⚠ どの範囲で見るか）。
//
// ⚠ **既定は直近 14 日。**⚠ **`--since=YYYY-MM-DD` を渡すと、⚠ その日から今日まで。**
//   ⚠ **要るのは「手を打った日から」を数えたいとき**（⚠ 掲載を更新した日・記事を出した日）。
//   ⚠ **既定の 14 日だと、⚠ 打つ前と打った後が同じ窓に混ざる**（⚠ 何が効いたか読めない）。
// ⚠ **線は窓の長さに合わせて伸ばす**（⚠ 1 日 0.5 件 × 窓の日数）。⚠ **線そのものは変えない。**
const parseWindow = (argv, today = new Date()) => {
  const a = argv.find((x) => x.startsWith("--since="))?.slice(8);
  if (!a) return { kind: "直近", days: 14, name: "直近 14 日", SQL: `'${daysAgo(14, today.getTime())}'` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a)) return { error: `--since は YYYY-MM-DD（来たのは ${a}）` };
  const startedAt = new Date(`${a}T00:00:00Z`);
  if (Number.isNaN(startedAt.getTime())) return { error: `--since がその日を指していない（${a}）` };
  // ⚠ **日数は、⚠ 始めの日も入れて数える**（⚠ 当日に打ったなら 1 日）。
  const days = dayNumber(a, today.getTime());
  // ⚠ **今日が何日かを添える**（2026-10-10 に足した。⚠ **自分で躓いた**）。
  //   ⚠ **出した日を `--since` に渡したら「先の日」と言われて、⚠ 理由が分からなかった。**
  //   ⚠ 記録の日付が UTC で、日本時間の朝 9 時より前は前の日だったため。いまは日本時間（public/domain/record-date.js）。
  if (days < 1)
    return { error: `--since が先の日（${a}）。⚠ 記録は日本時間の日付で、⚠ 今日は ${dateString(today.getTime())}` };
  return { kind: "から", days, name: `${a} から ${days} 日`, SQL: `'${a}'` };
};
const period = parseWindow(process.argv);

// ⚠ **1 本で足りる。**⚠ **問いごとに叩くと、⚠ 1 本目が落ちる癖に何度も当たる**
//   （⚠ `docs/adr` には無いが、⚠ 5 回続けて踏んでいる。`scripts/stats.mjs` の `run`）。
//
// ⚠ **1 日あたりの分母は「経過した日数」**（2026-10-10 に直した）。
//   ⚠ **前は `COUNT(DISTINCT created_at)`（＝記録がある日）を分母にしていた。**
//   ⚠ **記録が無い日を分母から落とすので、⚠ 1 日あたりが過大に出る。**
//   ⚠ **実測 2026-10-09**: ⚠ **33 件 ÷ 26 日 = 1.27 と出ていたが、⚠ 経過は 34 日で 0.97。**
//   ⚠ **別の範囲の数字を持ち込むと、⚠ その数字自体が嘘になる**（`CLAUDE.md` §6）。
//   ⚠ **記録のある日も数えておく**（⚠ 分母に何日入れたかを、⚠ 出力で名乗るため）。
const SQL = `${__test.buildEntry(null, { shouldIncludeFirstEntry: true })}
  SELECT COUNT(DISTINCT e.session_id) AS visit,
         COUNT(DISTINCT CASE WHEN e.event_type='map_opened' THEN e.session_id END) AS searchedVisits,
         COUNT(DISTINCT CASE WHEN e.event_type='map_opened'
                               AND e.entry_point IN ('map','search','here')
                             THEN e.session_id END) AS selfChosenVisits,
         SUM(CASE WHEN e.event_type='map_opened' THEN 1 ELSE 0 END) AS verdict,
         COUNT(DISTINCT CASE WHEN e.event_type='deep_accessed'
                               OR (e.event_type='page_load'
                                   AND json_extract(e.metadata,'$.page')='deep')
                             THEN e.session_id END) AS deepVisits,
         SUM(CASE WHEN e.event_type='shared' THEN 1 ELSE 0 END) AS share,
         SUM(CASE WHEN e.event_type='save_place' THEN 1 ELSE 0 END) AS save,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' THEN e.session_id END) AS visitsWithPlace,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' AND i.referrer='konjaku'
                             THEN e.session_id END) AS withPlaceInternal,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' AND i.referrer='direct'
                             THEN e.session_id END) AS withPlaceDirect,
         COUNT(DISTINCT CASE WHEN m.entry_point='link'
                               AND i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS withPlaceExternal,
         COUNT(DISTINCT CASE WHEN m.entry_point IS NULL THEN e.session_id END) AS visitsWithoutEntry,
         COUNT(DISTINCT CASE WHEN i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS externalVisits,
         MIN(e.created_at) AS firstDay,
         julianday('${dateString()}') - julianday(MIN(e.created_at)) + 1 AS elapsedDays,
         COUNT(DISTINCT e.created_at) AS recordedDays,
         COUNT(DISTINCT CASE WHEN e.created_at >= ${period.SQL ?? `'${daysAgo(14)}'`}
                               AND i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS recentExternalVisits
  FROM events_simple e JOIN 訪問の入口 i ON i.session_id = e.session_id
                        LEFT JOIN 訪問の最初の入口 m ON m.session_id = e.session_id
  WHERE e.session_id IS NOT NULL`;

// ⚠ **評価できる最小の分母**（`docs/adr/0112`）。⚠ **`docs/adr/0010` の 100 を踏襲する。**
const MIN_DENOMINATOR = { "訪問": 50, "判定": 100 };

// ⚠ **成長が止まっていると見なす線**（2026-10-10）。
//   ⚠ **実測から置いた**: ⚠ 掲載の新着期間（09-06〜09-10）は 1 日 5.8 件、
//     ⚠ そのあと（09-11〜10-08）は 1 日 0.17 件だった。
//   ⚠ **「いくつなら良いか」は決められない**（⚠ 比べる相手がいない。`CLAUDE.md` §6）。
//   ⚠ **決めたのは「止まっているかどうか」の線だけ。**
const stalledLines = 0.5;   // ⚠ 1 日あたりの外からの訪問

// ⚠ **成長の判定にも、⚠ 最小の分子を置く**（2026-10-10 に足した）。
//
// ⚠ **足す前はこうなっていた**: ⚠ **直近 14 日の外からの訪問が 1 件のとき、
//   ⚠ 1 ÷ 14 = 0.07 を線（0.5）と比べて「⚠ 止まっている」と断じ、
//   ⚠ そこから「⚠ 流入を増やす手だけを採る」という唯一の行動指示を出していた。**
//
// ⚠ **これは、⚠ このファイルの冒頭が自分で禁じていることと同じ形**（⚠ 小さい分母で次を決める）。
//   ⚠ **健康側には最小の分母があるのに、⚠ 成長側には無かった。**
//   ⚠ **`docs/adr/0010` が「小さい分母で次の判断を決めない」と書いている。**
//   ⚠ **検査を足すときは、⚠ その主張が本当に正しいかを疑う**（`CLAUDE.md` §9）。
//
// ⚠ **直し方は「線に照らせる件数が在るか」を先に見る。**
//   ⚠ **線（1 日 0.5 件）を 14 日に当てると 7 件。**⚠ **これが最小の分子。**
//   ⚠ **0 件は観測なので言える**（⚠ 「1 件も無い」）。
//   ⚠ **1〜6 件のときは、⚠ 件数は言えるが「⚠ 止まった」とは言えない**
//     （⚠ 「止まった」と「⚠ たまたま 0 に寄った」を、⚠ この分子では分けられない）。
//   ⚠ **確率は出さない**（`CLAUDE.md` §6）。⚠ **出すのは、⚠ 数えた件数と割り算だけ。**
const judgeGrowth = ({ externalVisits, elapsedDays, recentCount, recentDays = 14 }) => {
  const countOnLine = Math.ceil(stalledLines * recentDays);
  const verdict = recentCount >= countOnLine ? "動いている"
    : recentCount === 0 ? "⚠ 1 件も無い"
    : "⚠ 線に届いていない（⚠ 向きは、この分子では読めない）";
  return {
    perDay: elapsedDays ? externalVisits / elapsedDays : null,
    recentPerDay: recentDays ? recentCount / recentDays : null,
    countOnLine, verdict,
    // ⚠ **流入策を打ったとき、⚠ 効いたかどうかを読めるか。**
    //   ⚠ **読めるのは、⚠ 分子が線の件数に届いてから。**⚠ **足りない分を言う。**
    insufficient: Math.max(0, countOnLine - recentCount),
  };
};

// ⚠ **共有のループは、⚠ 倍率で出さない**（2026-10-10 に直した）。
//
// ⚠ **直す前はこう出していた**: ⚠ **「共有された 10 件 ／ 共有リンクで開かれた 23 件（2.3 倍）」。**
//   ⚠ **23 は `entry_point='link'` の本数で、⚠ 「共有リンクが開かれた数」ではない。**
//   ⚠ **`link` は「URL に場所が入っていた」だけ**（`public/pages/top.js` の `arg.state === "ok"`）。
//   ⚠ **実測（2026-10-10・全期間 80 訪問）**: ⚠ **`link` で始まった訪問は 2 件だけ。**
//     ⚠ **残りは `default` 60 件（⚠ URL に場所が無い）と、⚠ 入口の記録なし 18 件。**
//     ⚠ **23 本という数は、⚠ 訪問の中で何度も数えた本数**（⚠ サイト内で深掘りへ進むたび付く）。
//   ⚠ **分子（本数・サイト内の移動込み）と分母（共有を押した件数）が、⚠ 別のものを数えている。**
//   ⚠ **それを割って「2.3 倍」と出していた。**⚠ **推定を実測のように見せていた**（`CLAUDE.md` §1）。
//   ⚠ **この数字を根拠に「共有のループは回っている」と、⚠ 実際に判断していた。**
//
// ⚠ **直したあとは、⚠ 訪問の入口で分けて出すだけ。**⚠ **割らない。**
//   ⚠ **`direct` は、⚠ 外から開いたのか、⚠ こちらの検査なのかを区別できない。**
//   ⚠ **区別できないものを、⚠ どちらかに寄せない。**⚠ **そう書く。**
const readShares = ({ share = 0, withPlaceInternal = 0, withPlaceDirect = 0, withPlaceExternal = 0 } = {}) => ({
  share,
  internalMoves: withPlaceInternal,
  openedExternally: withPlaceExternal,
  indistinguishable: withPlaceDirect,
  verdict: withPlaceExternal > 0
    ? `外から開かれた訪問が ${withPlaceExternal} 件`
    : withPlaceDirect > 0
      ? "⚠ 外から開かれたかは読めない（⚠ direct は、⚠ こちらの作業と区別できない）"
      : "⚠ 外から開かれた訪問は 1 件も無い",
});

const rate = (a, b) => (b ? (a / b) * 100 : null);
const write = (s) => process.stdout.write(s + "\n");

const judge = (r) => {
  const rowList = [];
  const add = (name, numerator, denominator, denominatorName) => {
    const isSufficient = denominator >= (MIN_DENOMINATOR[denominatorName] ?? 50);
    rowList.push({ name, numerator, denominator, denominatorName, value: rate(numerator, denominator),
              verdict: isSufficient ? "読める" : "まだ言えない" });
  };
  add("調べた率", r.searchedVisits, r.visit, "訪問");
  add("自分で選んだ率", r.selfChosenVisits, r.visit, "訪問");
  add("深掘り率", r.deepVisits, r.visit, "訪問");
  add("保存率",   r.save,       r.visit, "訪問");
  add("共有率",   r.share,       r.verdict, "判定");
  return rowList;
};

// ⚠ **自分で場所を選んだと数える入口**（2026-10-10）。
//   ⚠ **`default` と `link` は数えない。**⚠ **どちらも人が選んでいない**
//     （`default` は読み込んだだけ、`link` は URL に場所が入っていた）。
//   ⚠ **一覧は `public/source/measure/measure.js` の `ENTRIES` の部分集合。**⚠ **検査が突き合わせる。**
const SELF_CHOSEN_ENTRIES = ["map", "search", "here"];

// 入口の値は「この訪問で選んだ」ことを表さない。前に選んだ場所を思い出しただけでも、
//   選んだときの入口が付く（2026-12-29 から。hidetzu/konjaku#578。その前は、読み込むたびに URL だけで決めていた）。
//   送る中身では見分けられないので、数え方は変えず、読む人に断る。
//   入口の値から数える行に ※ を付け、断りは 1 回だけ出す。
const entryNote = "※ 入口の値から数える。⚠ 前に選んだ場所を思い出しただけの訪問も入ることがある（2026-12-29 から）";

export const __gate = { SQL, MIN_DENOMINATOR, stalledLines, rate, judge, judgeGrowth, readShares, parseWindow,
                        SELF_CHOSEN_ENTRIES };

// ⚠ **直に走らせたときだけ叩く**（⚠ `import` しただけで本番の D1 を触らない。`stats.mjs` と同じ形）
const isMainScript = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMainScript) {
  // ⚠ **渡し方が違っていたら、⚠ 黙って既定に落とさない**（⚠ 違う窓の数字を出してしまう）
  if (period.error) { write(`⚠ ${period.error}`); process.exit(1); }
  if (SQL_ONLY) { write(SQL.replace(/\s+/g, " ")); process.exit(0); }

  // 叩き方も、やり直しも、stats.mjs が持つ。ここで組み立て直さない。
  const retries = [];
  const run = __test.createRunner(__test.runOnce, (e) => __test.readFailureReason(e, 120), retries);

  let r;
  try { r = run(SQL, "成長と健康")[0]; }
  catch (e) {
    write(__test.needsLogin(e) ? `${__test.loginGuidance}（数字は出していない）`
      : `⚠ 読めなかった: ${__test.readFailureReason(e)}`);
    process.exit(1);
  }

  write(`成長と健康（全期間 ／ ${dateString()} 時点）\n`);

  // ---- 成長（流入）----
  const growth = judgeGrowth({
    externalVisits: r.externalVisits, elapsedDays: r.elapsedDays,
    recentCount: r.recentExternalVisits, recentDays: period.days,
  });
  write("■ 成長（⚠ 外からの訪問だけを数える。⚠ direct はこちらの作業と区別できない）");
  write(`  全期間      ${r.externalVisits} 件 / ${r.elapsedDays} 日（${r.firstDay} から）`
     + ` = 1 日 ${growth.perDay.toFixed(2)} 件`);
  // ⚠ **記録が無い日も分母に入れている。**⚠ **何日入れたかを言う**（⚠ 分母の掟）
  write(`              ⚠ うち記録が無い日 ${r.elapsedDays - r.recordedDays} 日（⚠ 分母には入れている）`);
  write(`  ${period.name.padEnd(11)} ${r.recentExternalVisits} 件 / ${period.days} 日`
     + ` = 1 日 ${growth.recentPerDay.toFixed(2)} 件`);
  write(`  線          1 日 ${__gate.stalledLines} 件 = ${period.days} 日で ${growth.countOnLine} 件`);
  write(`  判定        ${growth.verdict}`);
  // ⚠ **流入策を打っても、⚠ 分子が線に届かないうちは効いたかどうかを読めない。**
  //   ⚠ **これを言わないと、⚠ 「止まっている → 流入を増やせ」だけが残る**（⚠ 直す前がそれ）。
  if (growth.insufficient)
    write(`              ⚠ 効いたかどうかを読むには、⚠ あと ${growth.insufficient} 件（${period.days} 日で ${growth.countOnLine} 件）`);
  write("");

  // ---- 健康（率）----
  write("■ 健康（⚠ 分母が足りなければ、⚠ 言わない）");
  // ⚠ **「調べた率」は、⚠ 人が調べた率ではない**（2026-10-10 に気づいた）。
  //   ⚠ **地図は読み込んだだけで既定の地点の答えを出し、⚠ そこで `map_opened` が飛ぶ**
  //     （`public/pages/top.js:75` の `出どころ = "default"`）。⚠ **つまり、⚠ ほぼ全員が数えられる。**
  //   ⚠ **自分で場所を選んだ訪問は別に数える**（⚠ 地図を動かした・検索した・いまここ）。
  //   ⚠ **こちらが「次の場所を見に行ったか」を表す。**⚠ **混ぜない。**
  write("  ⚠ 調べた率は、⚠ 既定の地点の答えも数える（⚠ 読み込むだけで出る）");
  for (const x of judge(r)) {
    const value = x.value === null ? "—" : `${x.value.toFixed(1)}%`;
    write(`  ${x.name.padEnd(8)} ${String(x.numerator).padStart(3)}/${String(x.denominator).padEnd(4)} ${value.padStart(6)}`
       + `  ${x.denominatorName} ${x.denominator} / 最小 ${MIN_DENOMINATOR[x.denominatorName]}  ${x.verdict}${x.name === "自分で選んだ率" ? "  ※" : ""}`);
  }
  write(`  ${entryNote}`);
  write("");

  // ---- 共有 ----
  const share = readShares(r);
  write("■ 共有（⚠ 倍率は出さない。⚠ 分子と分母が別のものを数えている）");
  write(`  共有を押した                ${share.share} 件`);
  write(`  場所つき URL で始まった訪問  ${r.visitsWithPlace} 件 / 訪問 ${r.visit} 件  ※（内訳と判定も）`);
  write(`    入口が direct            ${share.indistinguishable} 件  ⚠ 外から開いたのか、⚠ こちらの作業かを区別できない`);
  write(`    入口が外（検索・掲載）     ${share.openedExternally} 件`);
  write(`    入口が konjaku           ${share.internalMoves} 件  ⚠ サイト内の移動。⚠ 共有ではない`);
  write(`  ⚠ 入口を名乗らなかった訪問   ${r.visitsWithoutEntry} 件（⚠ 地図を開く前に離れた）`);
  write(`  判定                      ${share.verdict}`);
  write("");

  // ---- 何をするか ----
  const health = judge(r).filter((x) => x.verdict === "読める");
  write("■ この数字で言えること");
  if (!health.length) write("  ⚠ 分母が足りない。⚠ まだ何も言えない");
  else if (growth.verdict === "動いている")
    write("  動いている。⚠ 足すと、⚠ 何が効いたか分からなくなる");
  else {
    write(`  ⚠ 健康は読める（${health.map((x) => x.name).join("・")}）`);
    write(`  ⚠ 流入は線に届いていない（全期間 1 日 ${growth.perDay.toFixed(2)} 件`
       + ` → ${period.name} 1 日 ${growth.recentPerDay.toFixed(2)} 件）`);
    // ⚠ **ここを分ける**（2026-10-10）。⚠ **「採る手」と「その手を測れるか」は別の話。**
    //   ⚠ **分子が足りないうちに「流入を増やせ」だけを出すと、⚠ 測れない手を測れると思って採る。**
    write("  → ⚠ 採る手は流入を増やすほう（⚠ 健康側を磨いても、⚠ 見る人が増えない）");
    if (growth.insufficient)
      write(`  → ⚠ ただし効いたかどうかは、⚠ ${period.days} 日で ${growth.countOnLine} 件に届くまで言えない`
         + `（⚠ いま ${r.recentExternalVisits} 件）。⚠ **測れないことを承知で採る**`);
  }
  write("");

  for (const y of retries) write(`⚠ やり直して通った（1 回目: ${y.reason}）`);
}
