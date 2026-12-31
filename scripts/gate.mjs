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
import { dateString, daysAgo, dayNumber } from "../record-date.js";

const SQL_ONLY = process.argv.includes("--sql");

// ⚠ **窓**（⚠ 成長を、⚠ どの範囲で見るか）。
//
// ⚠ **既定は直近 14 日。**⚠ **`--since=YYYY-MM-DD` を渡すと、⚠ その日から今日まで。**
//   ⚠ **要るのは「手を打った日から」を数えたいとき**（⚠ 掲載を更新した日・記事を出した日）。
//   ⚠ **既定の 14 日だと、⚠ 打つ前と打った後が同じ窓に混ざる**（⚠ 何が効いたか読めない）。
// ⚠ **線は窓の長さに合わせて伸ばす**（⚠ 1 日 0.5 件 × 窓の日数）。⚠ **線そのものは変えない。**
const 窓を読む = (argv, today = new Date()) => {
  const a = argv.find((x) => x.startsWith("--since="))?.slice(8);
  if (!a) return { kind: "直近", days: 14, name: "直近 14 日", SQL: `'${daysAgo(14, today.getTime())}'` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a)) return { 誤り: `--since は YYYY-MM-DD（来たのは ${a}）` };
  const startedAt = new Date(`${a}T00:00:00Z`);
  if (Number.isNaN(startedAt.getTime())) return { 誤り: `--since がその日を指していない（${a}）` };
  // ⚠ **日数は、⚠ 始めの日も入れて数える**（⚠ 当日に打ったなら 1 日）。
  const days = dayNumber(a, today.getTime());
  // ⚠ **今日が何日かを添える**（2026-10-10 に足した。⚠ **自分で躓いた**）。
  //   ⚠ **出した日を `--since` に渡したら「先の日」と言われて、⚠ 理由が分からなかった。**
  //   ⚠ 記録の日付が UTC で、日本時間の朝 9 時より前は前の日だったため。いまは日本時間（record-date.js）。
  if (days < 1)
    return { 誤り: `--since が先の日（${a}）。⚠ 記録は日本時間の日付で、⚠ 今日は ${dateString(today.getTime())}` };
  return { kind: "から", days, name: `${a} から ${days} 日`, SQL: `'${a}'` };
};
const period = 窓を読む(process.argv);

// ⚠ **1 本で足りる。**⚠ **問いごとに叩くと、⚠ 1 本目が落ちる癖に何度も当たる**
//   （⚠ `docs/adr` には無いが、⚠ 5 回続けて踏んでいる。`scripts/stats.mjs` の `打つ`）。
//
// ⚠ **1 日あたりの分母は「経過した日数」**（2026-10-10 に直した）。
//   ⚠ **前は `COUNT(DISTINCT created_at)`（＝記録がある日）を分母にしていた。**
//   ⚠ **記録が無い日を分母から落とすので、⚠ 1 日あたりが過大に出る。**
//   ⚠ **実測 2026-10-09**: ⚠ **33 件 ÷ 26 日 = 1.27 と出ていたが、⚠ 経過は 34 日で 0.97。**
//   ⚠ **別の範囲の数字を持ち込むと、⚠ その数字自体が嘘になる**（`CLAUDE.md` §6）。
//   ⚠ **記録のある日も数えておく**（⚠ 分母に何日入れたかを、⚠ 出力で名乗るため）。
const SQL = `${__test.入口を作る(null, { 最初の入口も: true })}
  SELECT COUNT(DISTINCT e.session_id) AS 訪問,
         COUNT(DISTINCT CASE WHEN e.event_type='map_opened' THEN e.session_id END) AS 調べた訪問,
         COUNT(DISTINCT CASE WHEN e.event_type='map_opened'
                               AND e.entry_point IN ('map','search','here')
                             THEN e.session_id END) AS 自分で選んだ訪問,
         SUM(CASE WHEN e.event_type='map_opened' THEN 1 ELSE 0 END) AS 判定,
         COUNT(DISTINCT CASE WHEN e.event_type='deep_accessed'
                               OR (e.event_type='page_load'
                                   AND json_extract(e.metadata,'$.page')='deep')
                             THEN e.session_id END) AS 深掘り訪問,
         SUM(CASE WHEN e.event_type='shared' THEN 1 ELSE 0 END) AS 共有,
         SUM(CASE WHEN e.event_type='save_place' THEN 1 ELSE 0 END) AS 保存,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' THEN e.session_id END) AS 場所つき訪問,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' AND i.referrer='konjaku'
                             THEN e.session_id END) AS 場所つき_サイト内,
         COUNT(DISTINCT CASE WHEN m.entry_point='link' AND i.referrer='direct'
                             THEN e.session_id END) AS 場所つき_direct,
         COUNT(DISTINCT CASE WHEN m.entry_point='link'
                               AND i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS 場所つき_外から,
         COUNT(DISTINCT CASE WHEN m.entry_point IS NULL THEN e.session_id END) AS 入口の記録なし,
         COUNT(DISTINCT CASE WHEN i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS 外からの訪問,
         MIN(e.created_at) AS 最初の日,
         julianday('${dateString()}') - julianday(MIN(e.created_at)) + 1 AS 経過日数,
         COUNT(DISTINCT e.created_at) AS 記録のある日,
         COUNT(DISTINCT CASE WHEN e.created_at >= ${period.SQL ?? `'${daysAgo(14)}'`}
                               AND i.referrer NOT IN ('direct','konjaku')
                             THEN e.session_id END) AS 窓の外から
  FROM events_simple e JOIN 訪問の入口 i ON i.session_id = e.session_id
                        LEFT JOIN 訪問の最初の入口 m ON m.session_id = e.session_id
  WHERE e.session_id IS NOT NULL`;

// ⚠ **評価できる最小の分母**（`docs/adr/0112`）。⚠ **`docs/adr/0010` の 100 を踏襲する。**
const 最小の分母 = { "訪問": 50, "判定": 100 };

// ⚠ **成長が止まっていると見なす線**（2026-10-10）。
//   ⚠ **実測から置いた**: ⚠ 掲載の新着期間（09-06〜09-10）は 1 日 5.8 件、
//     ⚠ そのあと（09-11〜10-08）は 1 日 0.17 件だった。
//   ⚠ **「いくつなら良いか」は決められない**（⚠ 比べる相手がいない。`CLAUDE.md` §6）。
//   ⚠ **決めたのは「止まっているかどうか」の線だけ。**
const 止まっている線 = 0.5;   // ⚠ 1 日あたりの外からの訪問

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
const 成長を判定する = ({ 外からの訪問, 経過日数, 直近の件数, 直近の日数 = 14 }) => {
  const 線の件数 = Math.ceil(止まっている線 * 直近の日数);
  const verdict = 直近の件数 >= 線の件数 ? "動いている"
    : 直近の件数 === 0 ? "⚠ 1 件も無い"
    : "⚠ 線に届いていない（⚠ 向きは、この分子では読めない）";
  return {
    一日あたり: 経過日数 ? 外からの訪問 / 経過日数 : null,
    直近の一日あたり: 直近の日数 ? 直近の件数 / 直近の日数 : null,
    線の件数, verdict,
    // ⚠ **流入策を打ったとき、⚠ 効いたかどうかを読めるか。**
    //   ⚠ **読めるのは、⚠ 分子が線の件数に届いてから。**⚠ **足りない分を言う。**
    読むのに足りない: Math.max(0, 線の件数 - 直近の件数),
  };
};

// ⚠ **共有のループは、⚠ 倍率で出さない**（2026-10-10 に直した）。
//
// ⚠ **直す前はこう出していた**: ⚠ **「共有された 10 件 ／ 共有リンクで開かれた 23 件（2.3 倍）」。**
//   ⚠ **23 は `entry_point='link'` の本数で、⚠ 「共有リンクが開かれた数」ではない。**
//   ⚠ **`link` は「URL に場所が入っていた」だけ**（`public/top.js` の `arg.state === "ok"`）。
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
const 共有を読む = ({ share = 0, 場所つき_サイト内 = 0, 場所つき_direct = 0, 場所つき_外から = 0 } = {}) => ({
  share,
  サイト内の移動: 場所つき_サイト内,
  外から開かれた: 場所つき_外から,
  区別できない: 場所つき_direct,
  verdict: 場所つき_外から > 0
    ? `外から開かれた訪問が ${場所つき_外から} 件`
    : 場所つき_direct > 0
      ? "⚠ 外から開かれたかは読めない（⚠ direct は、⚠ こちらの作業と区別できない）"
      : "⚠ 外から開かれた訪問は 1 件も無い",
});

const 率 = (a, b) => (b ? (a / b) * 100 : null);
const 書く = (s) => process.stdout.write(s + "\n");

const 判定する = (r) => {
  const rowList = [];
  const add = (name, 分子, denominator, 分母の名) => {
    const 足りている = denominator >= (最小の分母[分母の名] ?? 50);
    rowList.push({ name, 分子, denominator, 分母の名, 値: 率(分子, denominator),
              verdict: 足りている ? "読める" : "まだ言えない" });
  };
  add("調べた率", r.調べた訪問, r.visit, "訪問");
  add("自分で選んだ率", r.自分で選んだ訪問, r.visit, "訪問");
  add("深掘り率", r.深掘り訪問, r.visit, "訪問");
  add("保存率",   r.保存,       r.visit, "訪問");
  add("共有率",   r.share,       r.verdict, "判定");
  return rowList;
};

// ⚠ **自分で場所を選んだと数える入口**（2026-10-10）。
//   ⚠ **`default` と `link` は数えない。**⚠ **どちらも人が選んでいない**
//     （`default` は読み込んだだけ、`link` は URL に場所が入っていた）。
//   ⚠ **一覧は `public/measure.js` の `ENTRIES` の部分集合。**⚠ **検査が突き合わせる。**
const 自分で選んだ入口 = ["map", "search", "here"];

// 入口の値は「この訪問で選んだ」ことを表さない。前に選んだ場所を思い出しただけでも、
//   選んだときの入口が付く（2026-12-29 から。hidetzu/konjaku#578。その前は、読み込むたびに URL だけで決めていた）。
//   送る中身では見分けられないので、数え方は変えず、読む人に断る。
//   入口の値から数える行に ※ を付け、断りは 1 回だけ出す。
const 入口の断り = "※ 入口の値から数える。⚠ 前に選んだ場所を思い出しただけの訪問も入ることがある（2026-12-29 から）";

export const __gate = { SQL, 最小の分母, 止まっている線, 率, 判定する, 成長を判定する, 共有を読む, 窓を読む,
                        自分で選んだ入口 };

// ⚠ **直に走らせたときだけ叩く**（⚠ `import` しただけで本番の D1 を触らない。`stats.mjs` と同じ形）
const 直に走らせた = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (直に走らせた) {
  // ⚠ **渡し方が違っていたら、⚠ 黙って既定に落とさない**（⚠ 違う窓の数字を出してしまう）
  if (period.誤り) { 書く(`⚠ ${period.誤り}`); process.exit(1); }
  if (SQL_ONLY) { 書く(SQL.replace(/\s+/g, " ")); process.exit(0); }

  // 叩き方も、やり直しも、stats.mjs が持つ。ここで組み立て直さない。
  const やり直し = [];
  const 打つ = __test.打つを作る(__test.一度だけ叩く, (e) => __test.読めなかった理由(e, 120), やり直し);

  let r;
  try { r = 打つ(SQL, "成長と健康")[0]; }
  catch (e) {
    書く(__test.ログインが要る(e) ? `${__test.ログインの案内}（数字は出していない）`
      : `⚠ 読めなかった: ${__test.読めなかった理由(e)}`);
    process.exit(1);
  }

  書く(`成長と健康（全期間 ／ ${dateString()} 時点）\n`);

  // ---- 成長（流入）----
  const 成長 = 成長を判定する({
    外からの訪問: r.外からの訪問, 経過日数: r.経過日数,
    直近の件数: r.窓の外から, 直近の日数: period.days,
  });
  書く("■ 成長（⚠ 外からの訪問だけを数える。⚠ direct はこちらの作業と区別できない）");
  書く(`  全期間      ${r.外からの訪問} 件 / ${r.経過日数} 日（${r.最初の日} から）`
     + ` = 1 日 ${成長.一日あたり.toFixed(2)} 件`);
  // ⚠ **記録が無い日も分母に入れている。**⚠ **何日入れたかを言う**（⚠ 分母の掟）
  書く(`              ⚠ うち記録が無い日 ${r.経過日数 - r.記録のある日} 日（⚠ 分母には入れている）`);
  書く(`  ${period.name.padEnd(11)} ${r.窓の外から} 件 / ${period.days} 日`
     + ` = 1 日 ${成長.直近の一日あたり.toFixed(2)} 件`);
  書く(`  線          1 日 ${__gate.止まっている線} 件 = ${period.days} 日で ${成長.線の件数} 件`);
  書く(`  判定        ${成長.verdict}`);
  // ⚠ **流入策を打っても、⚠ 分子が線に届かないうちは効いたかどうかを読めない。**
  //   ⚠ **これを言わないと、⚠ 「止まっている → 流入を増やせ」だけが残る**（⚠ 直す前がそれ）。
  if (成長.読むのに足りない)
    書く(`              ⚠ 効いたかどうかを読むには、⚠ あと ${成長.読むのに足りない} 件（${period.days} 日で ${成長.線の件数} 件）`);
  書く("");

  // ---- 健康（率）----
  書く("■ 健康（⚠ 分母が足りなければ、⚠ 言わない）");
  // ⚠ **「調べた率」は、⚠ 人が調べた率ではない**（2026-10-10 に気づいた）。
  //   ⚠ **地図は読み込んだだけで既定の地点の答えを出し、⚠ そこで `map_opened` が飛ぶ**
  //     （`public/top.js:75` の `出どころ = "default"`）。⚠ **つまり、⚠ ほぼ全員が数えられる。**
  //   ⚠ **自分で場所を選んだ訪問は別に数える**（⚠ 地図を動かした・検索した・いまここ）。
  //   ⚠ **こちらが「次の場所を見に行ったか」を表す。**⚠ **混ぜない。**
  書く("  ⚠ 調べた率は、⚠ 既定の地点の答えも数える（⚠ 読み込むだけで出る）");
  for (const x of 判定する(r)) {
    const 値 = x.値 === null ? "—" : `${x.値.toFixed(1)}%`;
    書く(`  ${x.name.padEnd(8)} ${String(x.分子).padStart(3)}/${String(x.denominator).padEnd(4)} ${値.padStart(6)}`
       + `  ${x.分母の名} ${x.denominator} / 最小 ${最小の分母[x.分母の名]}  ${x.verdict}${x.name === "自分で選んだ率" ? "  ※" : ""}`);
  }
  書く(`  ${入口の断り}`);
  書く("");

  // ---- 共有 ----
  const share = 共有を読む(r);
  書く("■ 共有（⚠ 倍率は出さない。⚠ 分子と分母が別のものを数えている）");
  書く(`  共有を押した                ${share.share} 件`);
  書く(`  場所つき URL で始まった訪問  ${r.場所つき訪問} 件 / 訪問 ${r.visit} 件  ※（内訳と判定も）`);
  書く(`    入口が direct            ${share.区別できない} 件  ⚠ 外から開いたのか、⚠ こちらの作業かを区別できない`);
  書く(`    入口が外（検索・掲載）     ${share.外から開かれた} 件`);
  書く(`    入口が konjaku           ${share.サイト内の移動} 件  ⚠ サイト内の移動。⚠ 共有ではない`);
  書く(`  ⚠ 入口を名乗らなかった訪問   ${r.入口の記録なし} 件（⚠ 地図を開く前に離れた）`);
  書く(`  判定                      ${share.verdict}`);
  書く("");

  // ---- 何をするか ----
  const 健康 = 判定する(r).filter((x) => x.verdict === "読める");
  書く("■ この数字で言えること");
  if (!健康.length) 書く("  ⚠ 分母が足りない。⚠ まだ何も言えない");
  else if (成長.verdict === "動いている")
    書く("  動いている。⚠ 足すと、⚠ 何が効いたか分からなくなる");
  else {
    書く(`  ⚠ 健康は読める（${健康.map((x) => x.name).join("・")}）`);
    書く(`  ⚠ 流入は線に届いていない（全期間 1 日 ${成長.一日あたり.toFixed(2)} 件`
       + ` → ${period.name} 1 日 ${成長.直近の一日あたり.toFixed(2)} 件）`);
    // ⚠ **ここを分ける**（2026-10-10）。⚠ **「採る手」と「その手を測れるか」は別の話。**
    //   ⚠ **分子が足りないうちに「流入を増やせ」だけを出すと、⚠ 測れない手を測れると思って採る。**
    書く("  → ⚠ 採る手は流入を増やすほう（⚠ 健康側を磨いても、⚠ 見る人が増えない）");
    if (成長.読むのに足りない)
      書く(`  → ⚠ ただし効いたかどうかは、⚠ ${period.days} 日で ${成長.線の件数} 件に届くまで言えない`
         + `（⚠ いま ${r.窓の外から} 件）。⚠ **測れないことを承知で採る**`);
  }
  書く("");

  for (const y of やり直し) 書く(`⚠ やり直して通った（1 回目: ${y.reason}）`);
}
