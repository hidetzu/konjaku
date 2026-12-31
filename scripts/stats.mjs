// 計測を読む。手元から wrangler を叩いて、集計を出すだけ。
//
// 新しい鍵も、本番の読み出しの口も作らない。wrangler のログインをそのまま使うので、見られる人は Cloudflare の権限が決める。
//   本番の Worker に口を足すと、攻撃される所と Runtime の依存が増える。
// 数字は git に載せない。残したいときは `--out=tmp/…`（tmp/ は追跡外）。
//
// ## 使い方
//
//   npm run stats                    直近 14 日
//   npm run stats -- --days=30       期間を変える
//   npm run stats -- --out=tmp/x.txt 画面と同じものを書き出す
//   npm run stats -- --sql           打つ SQL を出すだけ（叩かない）
//
// リピーター率は出さない。訪問の印は 1 日で消えるので、測れない。
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { dateString, daysAgo } from "../public/domain/record-date.js";
import { DEEP_OPENED, buildEntry, createRunner, loginGuidance, needsLogin, readFailureReason, runOnce } from "./usage-db.mjs";

const arg = (k, d = null) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d);
};
const DAYS = Number(arg("days", 14));
const OUT = arg("out", null);
const SQL_ONLY = arg("sql", false);

const entry = buildEntry(DAYS);

// 問いごとに 1 本。1 つの SQL に詰め込まない（何を見ているか読めなくなる）。
//
// 数え方が変わった日（どちらも 2026-12-30 に決めた）。
//   - detail_view: 送るのも受けるのもやめた。0 本は「使われなくなった」ではない。
//   - save_place: 端末に書けたときだけ数える。前は、書けなくても押せば数えていた。前後の本数をそのまま比べない。
//   数が変わるのは、決めた日ではなく、本番に出た日から。その日は、main から `"detail_view"` が消えた日で引ける（上に出る行）:
//     git log --first-parent -m --format=%cs -S'"detail_view"' main -- events.js
//
// 日付の意味も変わった。日本時間の日付で、前は UTC（日本時間の朝 9 時に始まる 1 日）。
//   前の行は時刻を持たないので、直していない。切り替えた日は、0 時から朝 9 時までの分が前の日に入っている。
//   切り替えた日も、上と同じように引ける（下に出る行）:
//     git log --first-parent -m --format=%cs -S'record-date.js' main -- events.js
const query = [
  {
    heading: "1. 日ごとの本数",
    description: "その日に何が何回起きたか。⚠ 人数ではない（同じ人が 5 回でも 5 と出る）。⚠ detail_view は数えるのをやめた。途中で無くなっても、使われなくなったのではない。⚠ 日付は日本時間。前は UTC だったので、切り替えた日は最大 9 時間ぶん少ない",
    sql: `SELECT created_at AS 日, event_type AS 出来事, COUNT(*) AS n
          FROM events_simple WHERE created_at >= '${daysAgo(DAYS)}'
          GROUP BY 1, 2 ORDER BY 1 DESC, n DESC`,
  },
  {
    heading: "2. どこから来たか（⚠ 訪問の入口で結ぶ）",
    description: "?from= があればそれ、無ければ来た相手を列挙の名前へ畳んだもの。⚠ 2 行目以降が konjaku に化けても、入口のまま数える",
    sql: `${entry}
          SELECT e.created_at AS 日, i.referrer AS 流入元,
                 COUNT(DISTINCT e.session_id) AS 訪問, COUNT(*) AS 本数
          FROM events_simple e JOIN 訪問の入口 i ON i.session_id = e.session_id
          WHERE e.created_at >= '${daysAgo(DAYS)}'
          GROUP BY 1, 2 ORDER BY 1 DESC, 訪問 DESC`,
  },
  {
    heading: "3. どこまで進んだか（訪問の数）",
    // 「くわしく」は、段に出さない。`detail_view` は狭い画面で押したときだけ飛んでいたので、ほかの段と並べると「読まれなかった」に読める。
    //   いまは送らず、届いても受けない。進んだ数は page_load（page: deep）で分かる。前の行は、13 か月たつまで残るので、問い 1 には出る。
    description: "⚠ 流入元は訪問の入口。⚠ 端末をまたぐと別の訪問になる。⚠ スマホで調べて PC で深掘りは、2 つに割れる。⚠ くわしくは段に出さない（下の「出していないもの」）",
    sql: `${entry}
          SELECT i.referrer AS 流入元,
                 COUNT(DISTINCT e.session_id) AS 訪問,
                 COUNT(DISTINCT CASE WHEN e.event_type='map_opened'    THEN e.session_id END) AS 調べた,
                 COUNT(DISTINCT CASE WHEN ${DEEP_OPENED} THEN e.session_id END) AS 深掘り,
                 COUNT(DISTINCT CASE WHEN e.event_type='save_place'    THEN e.session_id END) AS 保存,
                 COUNT(DISTINCT CASE WHEN e.event_type='shared'        THEN e.session_id END) AS 共有
          FROM events_simple e JOIN 訪問の入口 i ON i.session_id = e.session_id
          WHERE e.created_at >= '${daysAgo(DAYS)}'
          GROUP BY 1 ORDER BY 訪問 DESC`,
  },
  {
    heading: "4. どの入口から場所が決まったか",
    // `link` は「URL に場所が入っていた」だけ。共有リンクで開かれた数ではない。
    //   地図から深掘りへの移動も、保存した場所からの再訪も、こちらの検査も、同じ `link` になる。
    description: "⚠ link は URL に場所が入っていたもの。⚠ 共有リンクだけではない（⚠ サイト内の移動・保存からの再訪・こちらの検査も入る）",
    sql: `SELECT created_at AS 日, event_type AS 出来事, entry_point AS 入口, COUNT(*) AS n
          FROM events_simple
          WHERE created_at >= '${daysAgo(DAYS)}' AND entry_point IS NOT NULL
          GROUP BY 1, 2, 3 ORDER BY 1 DESC, n DESC`,
  },
  {
    heading: "5. どの画面が開かれたか",
    // どの記録から来た名前かを、表に出す。2026-09-08 より前の deep は `deep_accessed` が名乗っている。
    // `saved` は、2026-12-29（UTC）より前は少なく出ている。保存が 1 件以上ある人の分が届いていなかった。
    description: "画面の名を持つ記録から。⚠ 2026-09-08 より前の deep は deep_accessed が名乗っている。"
      + "⚠ saved は、直す前の分が少ない（保存が 1 件以上ある人の分が届いていなかった。2026-12-29 に直した。その日は前と後が混ざる）",
    sql: `SELECT created_at AS 日, json_extract(metadata, '$.page') AS 画面,
                 event_type AS 出来事, COUNT(*) AS n
          FROM events_simple
          WHERE created_at >= '${daysAgo(DAYS)}'
            AND json_extract(metadata, '$.page') IS NOT NULL
          GROUP BY 1, 2, 3 ORDER BY 1 DESC, n DESC`,
  },
  {
    heading: "6. 印を置けなかった行（⚠ 2 と 3 に入っていない分）",
    description: "端末の中に印を置けないと（プライベートモードなど）、⚠ 訪問として結べない。⚠ ここに出る分は、上の 2 つに出ていない",
    sql: `SELECT created_at AS 日, referrer AS 行の出どころ, event_type AS 出来事, COUNT(*) AS 本数
          FROM events_simple
          WHERE created_at >= '${daysAgo(DAYS)}' AND session_id IS NULL
          GROUP BY 1, 2, 3 ORDER BY 1 DESC, 本数 DESC`,
  },
  {
    heading: "7. 「土地の境目」は、どれだけ出せているか",
    // 分母は、深掘りを開いて判定が出た回数。全国の土地の割合ではなく、実際に開かれた地点の割合。
    //   `読めなかった` を落とさない。落とすと分母が縮んで、出せた割合が高く見える。
    description: "⚠ 分母は、深掘りを開いて判定が出た回数（⚠ 全国の土地の割合ではない）。⚠ ok だけが画面に出る",
    // 2026-12-30 に変えた: 読めなかったタイルが 1 枚でも在り、境目が見つからないときは「読めなかった」に数える。
    //   前は「見えない」「遠い」「足元が無い」に混じっていた。変わるのは本番に出た日から。前後をそのまま比べない。
    sql: `SELECT json_extract(metadata, '$.border') AS 判定,
                 COUNT(*) AS 本数,
                 COUNT(DISTINCT session_id) AS 訪問,
                 ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM events_simple
                   WHERE created_at >= '${daysAgo(DAYS)}'
                     AND event_type = 'border_judged'), 1) AS 割合
          FROM events_simple
          WHERE created_at >= '${daysAgo(DAYS)}' AND event_type = 'border_judged'
          GROUP BY 1 ORDER BY 本数 DESC`,
  },
];

// 見た目の幅で数える。日本語は 2 幅（字数で数えると、見出しと中身がずれる）。
const displayWidth = (s) => [...String(s)]
  .reduce((n, c) => n + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(c) ? 2 : 1), 0);
const pack = (s, w) => String(s) + " ".repeat(Math.max(0, w - displayWidth(s)));

const formatTable = (rows) => {
  if (!rows.length) return "  （0 件）";
  const listItems = Object.keys(rows[0]);
  const width = listItems.map((k) => Math.max(displayWidth(k),
    ...rows.map((r) => displayWidth(r[k] ?? "-"))));
  const rowOf = (v) => "  " + listItems.map((k, i) => pack(v[k] ?? "-", width[i])).join("  ");
  return [rowOf(Object.fromEntries(listItems.map((k) => [k, k]))),
          "  " + width.map((w) => "-".repeat(w)).join("  "),
          ...rows.map(rowOf)].join("\n");
};

const retries = [];   // やり直して通った分
const run = createRunner(runOnce, (e) => readFailureReason(e, 120), retries);

// 検査が、幅の計算だけを呼ぶ。叩く側（wrangler）は呼ばない。
export const __test = { displayWidth, formatTable, query };

// 直に走らせたときだけ、実際に叩く。`import` しただけで、検査が本番の DB を触りに行かないように。
const isMainScript = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMainScript) {

  const reportLines = [`計測（直近 ${DAYS} 日 ／ ${dateString()} 時点）`, ""];
  // 1 本落ちても、残りは表になって出るので、落ちたことに気づきにくい。何本読めなかったかを、終わりで名乗る。
  let couldNotRead = 0;
  for (const q of query) {
    if (SQL_ONLY) { reportLines.push(`-- ${q.heading}`, q.sql.replace(/\s+/g, " "), ""); continue; }
    reportLines.push(q.heading, `  ${q.description}`, "");
    try { reportLines.push(formatTable(run(q.sql, q.heading))); }
    catch (e) {
      // ログインが要るのは、どの問いでも同じ。1 回だけ言って、残りは叩かない。
      if (needsLogin(e)) { console.log(`${loginGuidance}（数字は出していない）`); process.exit(1); }
      couldNotRead++; reportLines.push(`  ⚠ 読めなかった: ${readFailureReason(e)}`);
    }
    reportLines.push("");
  }
  if (!SQL_ONLY) {
    // 欠けを、黙って通さない。出していないものより先に言う。
    if (couldNotRead) process.exitCode = 1;
    if (couldNotRead)
      reportLines.push(`⚠ ${query.length} 本のうち ${couldNotRead} 本を読めなかった（⚠ 上の表は、その分だけ欠けている）`, "");
    // やり直して通った分も名乗る（黙ると、どれくらい起きているか分からなくなる）
    for (const r of retries)
      reportLines.push(`⚠ やり直して通った: ${r.heading || "（見出しなし）"}（1 回目: ${r.reason}）`);
    if (retries.length) reportLines.push("");
    // 測っていないことを、出さない。
    reportLines.push("⚠ 出していないもの",
      "  リピーター率  訪問の印は 1 日で消えるので、⚠ 「昨日も来た人」は数えられない",
      "  くわしくの率  ⚠ detail_view は数えるのをやめた。⚠ 0 は「押されなかった」ではない（⚠ 前の本数は 1 に出る。⚠ 読み物へ進んだ数は 3 の深掘り）",
      "  どこを調べたか  座標も町名も残していない",
      "  何時に見たか    日までしか持っていない",
      "  印の無い行の道のり  ⚠ 訪問として結べないので、⚠ 2 と 3 には出ない（⚠ 本数だけ 6 に出る）", "");
  }
  const sentence = reportLines.join("\n");
  console.log(sentence);
  if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, sentence + "\n"); console.log(`⚠ 書き出した: ${OUT}`); }
}
