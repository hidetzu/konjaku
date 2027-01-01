// 実描画を走らせる（2026-08-22 に suite へ割った。hidetzu/konjaku#187）。
//
//   node test/render.mjs --live              全部。本物へ頼む（CI では --live は要らない）
//   node test/render.mjs --live --suite=next v0.1.0 の画面だけ（いまは これしかない）
//
// **ケースはここに書かない**（問いごとの `render/top-*.mjs` / `render/peel-*.mjs`。
//   **suite の名のファイルは、それを束ねるだけ**）。
// **道具もここに書かない。**
// **走った suite と件数は、出力の1行目で名乗る**（黙って絞らない）。

// **2026-09-01 に、β 版の suite（top / peel）を落とした**（`docs/adr/0080`）。
import { guardRun, judgeEnd, judgeOpen, judgeRun, readCases, runLimited, whyNotRun, within } from "./render-cases.mjs";
import {
  PORT, BASE, NEXT_PORT, NEXT_BASE, OUT, kindOfRequest,
} from "./render/lib.mjs";
import { createShelf } from "./render/shelf.mjs";
import { connectLane, mergeLanes, runLanes } from "./render/lanes.mjs";
import { MARK, createMistakes, judgeMistakes } from "./render/fake/mistakes.mjs";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// 知らない引数なら、流さずに止まる。黙って無視すると、--help や打ち間違いで全件が流れる
const unknownArgs = process.argv.slice(2).filter((a) => !["--count", "--stop", "--live"].includes(a) && !/^--(suite|only|group|shard|names|reads|lanes|lane)=./.test(a));
if (unknownArgs.length) {
  console.log(`\x1b[31m知らない引数: ${unknownArgs.join(" ")}（使えるのは --suite=next ／ --only=名前の一部 ／ --names=名前の一覧のファイル ／ --stop ／ --reads=読んだ物を書き出すファイル ／ --group=core か search ／ --shard=1/2 ／ --lanes=同時に流す本数 ／ --count ／ --live）\x1b[0m`);
  process.exit(1);
}
// 検査を集めるより、サーバとブラウザを起こすより、先に見る
const stopReason = whyNotRun(process.argv.slice(2), process.env);
if (stopReason) { console.log(`\x1b[31m${stopReason}\x1b[0m`); process.exit(1); }

// 検査は、フォルダを読んで集める。集められないときは、流さずに止まる（流れない検査を残したまま緑にしない）
const { cases: NEXT_CASES, problems } = await readCases();
if (problems.length) {
  console.error(`\x1b[31m画面の検査を集められない（${problems.length} 件）: ${problems.join(" ／ ")}\x1b[0m`);
  process.exit(1);
}
// **知らない suite を黙って無視しない**（無視すると 0 件で緑になる）。
const SUITES = { next: NEXT_CASES };
const SUITE = (process.argv.find((a) => a.startsWith("--suite=")) ?? "").split("=")[1] || null;
if (SUITE && !SUITES[SUITE]) {
  console.log(`\x1b[31m--suite=${SUITE} は無い（ある: ${Object.keys(SUITES).join(" / ")}）\x1b[0m`);
  process.exit(1);
}
const CASES = SUITE ? SUITES[SUITE] : [...NEXT_CASES];

// **1件だけ回せるようにする。**
//   79 件を全部回すと 5 分近くかかる。検査を1つ足すたび、あるいは
//   「わざと壊して落ちることを確かめる」たびに全件を回していては、確認が高くつき、
//   **確かめずに済ませる誘惑が生まれる**（実際、確認1つに 5 分かけていた）。
//   **CI と main では必ず全件を回す。** ここは手元で1件を見るためだけのもの。
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
// **外部に寄りかかるケースだけを切り出せるようにする。**
//   `dep:"search"` は、地理院の住所検索（msearch）の応答が返ってこないと成立しない検査。
//   実測（2026-08-17）で、住所検索は速いとき 0.4 秒・遅いとき 8.2 秒だった。
//   アプリは 8 秒で中断する（掟のタイムアウト）ので、遅い回はアプリが正しく中断し、
//   候補が出ないまま検査だけが落ちる。**アプリの不具合ではなく、検査の前提が外部にある。**
//   → `--group=core` は外へ出ない（＝落ちても外部のせいにできない）ぶんだけを回す。
//     `--group=search` はその逆。CI は両方を回すが、切り分けができる。
const GROUP = process.argv.find((a) => a.startsWith("--group="))?.slice(8);
if (GROUP && !["core", "search"].includes(GROUP)) {
  console.log(`\x1b[31m--group は core か search（来たのは ${GROUP}）\x1b[0m`); process.exit(1);
}
// **同じ群を、何本かに分けて同時に回すための口**（2026-08-22。hidetzu/konjaku#190）。
//   **`--shard=1/2` のように書く**（1 本目 / 全部で 2 本）。
// **交互に配る**（`i % n`）。**前半・後半で切らない。**
//   **実測（2026-08-22・手元）**: peel の 67 件は 0.9〜20.6 秒とばらつきが大きい。
//     前半・後半で切ると偏るが、交互なら 87s / 101s に収まる。
// **並び順に依存する。**ケースを足すと、どちらへ行くかは変わる。
//   **それでよい。**ケースどうしは独立していて、順番に意味は無い
//     （意味があるなら、それは 1 つのケースにまとめるべきもの）。
const SHARD = process.argv.find((a) => a.startsWith("--shard="))?.slice(8);
let shardAt = 0, shardOf = 1;
if (SHARD) {
  const m = /^(\d+)\/(\d+)$/.exec(SHARD);
  if (!m) {
    console.log(`\x1b[31m--shard は 1/2 のように書く（来たのは ${SHARD}）\x1b[0m`); process.exit(1);
  }
  shardAt = Number(m[1]) - 1; shardOf = Number(m[2]);
  if (shardAt < 0 || shardOf < 1 || shardAt >= shardOf) {
    console.log(`\x1b[31m--shard=${SHARD} は範囲の外（1/${shardOf} 〜 ${shardOf}/${shardOf}）\x1b[0m`);
    process.exit(1);
  }
}
// 名を並べたファイル（JSON の並び）で選ぶ口。書いた順に流す。触ったファイルから選んで流す道具が使う。
//   一覧に在るのに無い名は、流さずに止まる（選んだつもりの検査が、黙って抜けない）。
// --stop は、1 件落ちたら、そこで止まる。早く知るための口で、CI では使わない。
const NAMES_FILE = process.argv.find((a) => a.startsWith("--names="))?.slice(8);
const STOP = process.argv.includes("--stop");
// 検査ごとに、このサーバーから本当に読んだ道を書き出す口。選んで流す道具の答えと突き合わせるために使う。ふだんは使わない
const READS_FILE = process.argv.find((a) => a.startsWith("--reads="))?.slice(8);
const readsByCase = {};
let reading = null;   // いま流している検査が読んだ道
let listed = CASES;
if (NAMES_FILE) {
  const names = JSON.parse(await readFile(NAMES_FILE, "utf8"));
  const byName = new Map(CASES.map((c) => [c.name, c]));
  const missing = names.filter((n) => !byName.has(n));
  if (missing.length || new Set(names).size !== names.length) {
    console.log(`\x1b[31m--names の一覧に、無い名か、同じ名が在る: ${missing.slice(0, 5).join(" ／ ")}\x1b[0m`); process.exit(1);
  }
  listed = names.map((n) => byName.get(n));
}
// 何本に分けて同時に流すか。1 本ごとに、この走者を別のプロセスで立てる。まとめて流すときは 4 本、選んで流すとき（1 件を見る、落ちたら止める など）は 1 本。--lanes=1 で、いつでも 1 本に戻せる。--lane=1/4 は、立てられた側の自分の番で、手では渡さない。
const LANES_ASKED = process.argv.find((a) => a.startsWith("--lanes="))?.slice(8) ?? (ONLY || NAMES_FILE || STOP || READS_FILE ? "1" : "4");
const [laneAt, laneOf] = (process.argv.find((a) => a.startsWith("--lane="))?.slice(7) ?? "1/1").split("/").map(Number);
const isLane = laneOf > 1;
if (!/^[1-9]\d?$/.test(LANES_ASKED) || !(laneAt >= 1 && laneAt <= laneOf) || (isLane && !process.send)) {
  console.log(`\x1b[31m--lanes は 1 から 99 の数（来たのは ${LANES_ASKED}）。--lane は手では渡さない\x1b[0m`); process.exit(1);
}
// --stop は 1 本の中でしか止まらず、--reads は書き出す先が 1 つなので、分けて流せない
if (Number(LANES_ASKED) > 1 && (STOP || READS_FILE)) { console.log("\x1b[31m--stop と --reads は、--lanes と一緒に使えない\x1b[0m"); process.exit(1); }
const RUN = listed
  .filter((c) => !ONLY || c.name.includes(ONLY))
  .filter((c) => !GROUP || (GROUP === "search" ? c.dep === "search" : c.dep !== "search"))
  .filter((c, i) => i % shardOf === shardAt)
  .filter((c, i) => i % laneOf === laneAt - 1);
// 分けて流す親。自分では、配信もブラウザも立てず、検査も流さない
const laneCount = isLane ? 1 : Math.min(RUN.length, Number(LANES_ASKED)), isParent = laneCount > 1;

// **走らせずに数だけ見る口**（`--count`）。**配線を確かめるために要る。**
//   **数えるのは「本当に回るもの」**（別の数え方を持たない）。
//   **2026-08-22 まで、ここだけ別に数えていた**（`--shard` を見ておらず、
//     **1/2 でも 67 と名乗った**）。**いまは `RUN` をそのまま数える。**
if (process.argv.includes("--count")) {
  console.log(`${SUITE ?? "全部"} ${GROUP ?? "全部"}${SHARD ? ` ${SHARD}` : ""} ${RUN.length}`);
  process.exit(0);
}
// ---- ローカルサーバ ----
// **2026-09-01 に 1 本へまとめた**（`docs/adr/0080`）。
//   **前は 2 本立てていた**（β の `public/` と、v0.1.0 の `public-next/`）。
//   **器が 1 つになったので、立てるのも 1 つ。**
//   **`NEXT_PORT` / `NEXT_BASE` はケースが使うので残す**（名前だけ据え置き）。
const wantNext = !isParent && RUN.some((c) => c.origin === NEXT_BASE);
const nextServer = wantNext ? spawn(process.execPath, ["scripts/serve.mjs"], {
  env: { ...process.env, PORT: String(NEXT_PORT), SERVE_ROOT: "public" }, stdio: "ignore",
}) : null;
const stop = () => { nextServer?.kill(); };
process.on("exit", stop);

if (!isParent) await new Promise((r) => setTimeout(r, 1200));

// **自分が立てたサーバに当たっているかを、測る前に確かめる。**
//   **ポートを他人に取られていると、相手の画面を黙って測ることになる。**
//   **配られた地図画面の HTML を手元と突き合わせる**
//     （**1 バイトでも違えば、別のワークツリーが配っている**）。
//   **2026-09-01 に、β の Service Worker の `VERSION` で見分けるのをやめた**（`docs/adr/0080`）。
//     **移行用の Service Worker は `VERSION` を持たない**（控えないので、版を数える意味が無い）。
if (wantNext) {
  const local = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  let got = null, err = null;
  try {
    const r = await fetch(`${NEXT_BASE}/index.html`, { signal: AbortSignal.timeout(5000) });
    got = await r.text();
  } catch (e) { err = e.name; }
  if (got !== local) {
    console.log(`\x1b[31m✗ ポート ${NEXT_PORT} に居るのは、このワークツリーの v0.1.0 ではない\x1b[0m`);
    console.log(`\x1b[31m  配られた index.html ${got === null ? `を読めない（${err}）` : `が ${got.length} 字／ここのは ${local.length} 字`}\x1b[0m`);
    console.log(`\x1b[31m  ⚠ KONJAKU_RENDER_PORT=8199 npm run render のように、ポートをずらして回す。\x1b[0m`);
    process.exit(1);
  }
}
await mkdir(OUT, { recursive: true });

// **ブラウザは、本当に回すときになってから読み込む**（2026-08-22。hidetzu/konjaku#190）。
//   **`--count` は数えるだけなので、Playwright を要らない。**
//   **最上位で読み込んでいたせいで、静的検査のジョブが落ちた**
//     （**そこには Playwright を入れていない。****手元には入っているので通っていた**）。
const { chromium } = await import("playwright");
let browser = isParent ? null : await chromium.launch();
let failed = 0;

if (SUITE && !isLane) console.log(`\x1b[33m⚠ --suite=${SUITE}: ${CASES.length} 件だけ回す（全部ではない）\x1b[0m`);
if (isParent) console.log(`${laneCount} 本に分けて、同時に流す`);
if (!isLane && (ONLY || GROUP || SHARD || NAMES_FILE)) {
  const how = [ONLY && `--only=${ONLY}`, NAMES_FILE && "--names", GROUP && `--group=${GROUP}`,
    SHARD && `--shard=${SHARD}`].filter(Boolean).join(" ");
  if (!RUN.length) { console.log(`\x1b[31m${how} に当てはまるケースが無い\x1b[0m`); process.exit(1); }
  console.log(`\x1b[33m⚠ ${how}: ${RUN.length} / ${CASES.length} 件だけ回す（全件ではない）\x1b[0m\n`);
}

let retried = 0;      // 何回やり直したか。**必ず最後に出す**（黙って再試行しない）
// **ケースごとに「どれだけかかったか」と「外へ何本出たか」を控える**
//   （2026-08-22。hidetzu/konjaku#189）。
//   **どこが遅いかも、どれが外部に出るかも、いままで推測でしか語れなかった。**
//   **これは hidetzu/konjaku#190（並列化）と hidetzu/konjaku#191（外部を最小限に）の前提。**
// **ケースの中身は 1 つも変えていない。****外側で数えるだけ。**
const measured = [];
// **同じものを外へ 2 回取りに行かない**（2026-08-22。hidetzu/konjaku#191）。
//   **1 回目は必ず実物。****返ってきたものをそのまま再生する**。
const shelf = createShelf();
// 分けて流しているときは、外へ行く前に、ほかの本が取った物を親に聞く。親が先に居なくなったら、残らずに終わる
const lane = isLane ? connectLane(process) : null;
if (lane) process.once("disconnect", () => process.exit(1));
// 検査が自分で立てたサーバの分は、聞かない。口の番号は空いた物を使い回すので、ほかの本の別のサーバと同じ住所になる
const fetchShared = (url, key, fetchOnce) => (lane && !url.startsWith("http://127.0.0.1:") ? lane.fetch(key, fetchOnce) : fetchOnce());
let fromLanes = null;   // 親だけ。全部の本の結果
const finished = [];    // 最後まで流した検査の名
// **外部とは「この検査が立てたサーバ以外」**。localhost は数えない
// **口が 2 つある**（β と v0.1.0）。**どちらも「外」ではない**（2026-08-29）。
const OUTSIDE = (u) => /^https?:\/\//.test(u) && !u.startsWith(BASE) && !u.startsWith(NEXT_BASE);

// 使い回しは、画面を開く前に、器（context）へ付ける。検査が自分で開く器とブラウザ（別のタブ、字の大きさ、別の端末）にも付く。
//   検査が仕込む返事のほうが、必ず勝つ。Playwright は、あとから足した経路と、画面に足した経路を先に聞くため。
//   検査へ渡る器には、もう付いているので、検査がこれより先に仕込むことはできない（検査が確かめる）。
// GET だけ。送るもの（計測など）は控えない。
// `noShelf` の検査では使わない（hidetzu/konjaku#191）。主題が「待っているあいだの見え方」だと、控えから返すと意味が変わる。
// `KONJAKU_NO_SHELF=1` で切れる。控えのせいかを、手元で切り分けるためのもの。CI では切らない。
let sharing = true;   // いま流している検査で使うか
let failedReplies = 0;
const shareReplies = async (context) => {
  if (!sharing || process.env.KONJAKU_NO_SHELF) return;
  await context.route((u) => OUTSIDE(u.href), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // 1 つの URL を Range で切り出して読むもの（下地のベクトルタイル）は、範囲ごとに別の返事
    const key = `${route.request().url()} ${route.request().headers().range ?? ""}`;
    let rec, failure = null;
    try {
      rec = await shelf.get(key, () => fetchShared(route.request().url(), key, async () => {
        const res = await route.fetch();
        // 状態も見出しも中身も、返ってきたものをそのまま控える
        const reply = { status: res.status(), headers: res.headers(), body: await res.body() };
        // 500 番台は、この 1 回だけに返し、控えない。404（無い）、403・429（断られた）は控える。断られている相手へ、検査の数だけ頼み直さない
        if (reply.status >= 500) { failedReplies++; failure = reply; throw new Error(`HTTP ${reply.status}`); }
        return reply;
      }));
    } catch {
      // 取りに行けなかったものは控えない。「取れなかった」を答えに変えない（掟 §1）
      return failure ? route.fulfill(failure) : route.abort();
    }
    return route.fulfill(rec);
  });
};
// 作り物のリポジトリが気づいた、検査の書き忘れ。器を開くたびに聞き始めるので、検査が自分で開いた物も、書き足さずに見る
const mistakes = createMistakes();
let running = null;   // いま流している検査
let opened = [];      // いま流している検査が開いた器。上限を過ぎたときに、まとめて閉じる
let openFailures = 0;   // 続けて、画面を開けなかった回数
const shareInBrowser = (b) => {
  const newContext = b.newContext.bind(b);   // newPage も、中でこれを呼ぶ
  // 「動きを減らす」設定で開く。途中の姿が出ないので、着くのを待たずに見られる。動きに関わる検査だけ、setup で withMotion を呼んで外す
  b.newContext = async (options) => { const context = await newContext({ reducedMotion: "reduce", ...options });
    mistakes.watch(context, running);
    opened.push(context);
    // 検査が自分で開いた別のタブや別の器の分も数える
    if (READS_FILE) context.on("request", (r) => { const u = new URL(r.url()); if (reading && (u.origin === BASE || u.origin === NEXT_BASE)) reading.add(u.pathname); });
    await shareReplies(context);
    return context;
  };
  return b;
};
if (browser) shareInBrowser(browser);
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...options) => shareInBrowser(await launch(...options));
// 1 件の上限。過ぎたら、名を言って落とし、画面を閉じて、次へ進む。上限が無いと、返らない待ちが 1 つ在るだけで、名も言わずに、列ごと止まる。
//   120 秒は、いちばん長い検査（箱の CPU 2 で 18 秒ほど）の 6 倍あまり。
//   検査の中の待ちは、開くのが 45 秒まで、出るのを待つのが 30 秒まで。開く 45 秒と、待ち 2 回分を足した 105 秒より長くしてある。ふつうに落ちる検査は、上限より先に、自分のわけを言える。
//   撮るのと閉じるのは、ふつうは 1 秒かからない。固まった画面では返らないので、短い上限を置く
const CASE_LIMIT = 120_000, SHOOT_LIMIT = 5_000, CLOSE_LIMIT = 15_000;
// 待たれていない所で投げられた物を受け取り、走者が倒れたら 1 で終わる。ここから先は、最後まで着かないかぎり、終わりの番号は 1
const guard = guardRun();
const sayStrays = (label, strays) => `  \x1b[31m✗\x1b[0m ${label}検査の仕掛けが、待たれていない所で投げた: ${strays[0]}${strays.length > 1 ? `（ほか ${strays.length - 1} 回）` : ""}`;
try {
if (isParent) {
  // 始まりを 5 秒ずつずらす。控えが空の初めにそろって始めると、国土地理院へ頼む物が同じ 1 秒に重なる
  fromLanes = mergeLanes(await runLanes({ file: fileURLToPath(import.meta.url), args: process.argv.slice(2), count: laneCount, port: PORT, gap: 5000 }), RUN.map((c) => c.name));
  ({ failed, retried, failedReplies } = fromLanes);
  measured.push(...fromLanes.measured);
  for (const problem of fromLanes.problems) console.log(`  \x1b[31m✗\x1b[0m ${problem}`);
} else
for (const c of RUN) {
  const failedBefore = failed;
  // **再試行するのは `dep` が付いたケースだけ。** 付いていないケースの失敗は、
  //   こちらの不具合なので隠さない。付いているものも **1 回だけ**。
  //   2 回目も落ちたら落とす。「たまに落ちる」を「落ちない」に見せかけない。
  for (let attempt = 1; attempt <= (c.dep ? 2 : 1); attempt++) {
    reading = new Set();
    const again = await runCase(c, attempt);
    if (READS_FILE) readsByCase[c.name] = [...reading].sort();
    if (!again) break;
    retried++;
    console.log(`      \x1b[33m⟳ 再試行（${c.dep} が返らなかった可能性）\x1b[0m`);
  }
  const strays = guard.take();
  if (strays.length) {
    if (failed === failedBefore) failed++;
    console.log(sayStrays(`${c.name} — `, strays));
  }
  finished.push(c.name);
  if (STOP && failed) { console.log(`\x1b[33m--stop: 落ちたので止めた（残り ${RUN.length - RUN.indexOf(c) - 1} 件は流していない）\x1b[0m`); break; }
}
} catch (error) { guard.fall(error); }

// ブラウザを立て直す。閉じられなかった画面や、画面を開かないブラウザに、あとの検査を乗せない。立て直せなければ、投げる（走者ごと倒れる）
async function renewBrowser() {
  const stuck = browser, next = await within(() => chromium.launch(), CLOSE_LIMIT);
  if (!("value" in next)) throw next.error ?? new Error(`ブラウザを立て直せない（${CLOSE_LIMIT / 1000} 秒たっても立たない）`);
  browser = next.value;
  await within(() => stuck.close(), CLOSE_LIMIT);   // 前のブラウザは、閉じられなくても置いていく。返りは見ない（終わるときに片づく）
}

// 1 件を回す。落ちて、かつ**やり直す価値がある**なら true を返す
async function runCase(c, attempt) {
  // スマホ幅でしか出ない壊れ方（タップ判定）を見るケースがあるので、画面はケースごとに指定できる
  // スマホ幅でしか出ない壊れ方を見るケースは、指（hasTouch）も一緒に再現する。
  // これが無いと @media (hover:none) が効かず、タッチ端末での見え方を測れない。
  // Service Worker を止める。
  //   SW を localhost でも登録するようにした結果、**SW が出す通信は page.route を
  //   通らない**ため、落としたはずの経路が素通りして検査が不安定になった
  //   （落ちたり通ったりする＝いずれ無視される検査になる）。
  //   ここで見たいのは画面の振る舞いで、SW の振る舞いは別に見るべきもの。
  // **色みを明示する**（2026-08-26・hidetzu/konjaku#96）。
  //   **`prefers-color-scheme` を見るようにしたので、既定に任せると
  //     ブラウザの既定（明るい）で全部が走る。**
  //   **いまあるケースは、暗い色みの画面に対して書かれている。**だから **暗いに固定する。**
  //   **明るい色みは、`colorScheme: "light"` を指定したケースが見る**（混ぜない）。
  sharing = !c.noShelf; running = c; opened = [];
  const mine = opened;
  const first = await within(() => browser.newPage({
    viewport: c.viewport ?? { width: 1200, height: 780 }, hasTouch: !!c.hasTouch,
    colorScheme: c.colorScheme ?? "dark",
    serviceWorkers: "block" }), CLOSE_LIMIT);
  // 開けなければ、その 1 件を落とし、ブラウザを立て直して、次へ進む。続けて開けなければ、走者ごと倒す
  const start = judgeOpen(first, { limit: CLOSE_LIMIT, failuresBefore: openFailures });
  if (start.reason) {
    failed++; openFailures++;
    console.log(`  \x1b[31m✗\x1b[0m ${c.name} — ${start.reason}（${start.shouldFall ? "立て直しても開かない" : "ブラウザを立て直して、次へ進む"}）`);
    if (start.shouldFall) throw new Error(`ブラウザが、続けて画面を開かない（最後は「${c.name}」）`);
    await renewBrowser();
    return false;
  }
  openFailures = 0;
  const page = first.value;
  const errors = [], reqs = [];
  // わざとまちがえる検査（mistakes を書いた物）だけは、作り物の知らせを、画面のエラーに数えない。控えのほうで見る
  page.on("pageerror", (e) => { if (!c.mistakes || !e.message.startsWith(MARK)) errors.push(String(e).slice(0, 160)); });
  // **外部が遅いときに何が起きたかを、あとから読めるようにしておく。**
  //   `LOG_SEARCH=1 npm run render` で、住所検索の要求・応答・失敗を時刻つきで出す。
  //   これで「アプリが 8 秒で中断した（掟どおり）」と「検査の書き方が悪い」を切り分けられた
  //   （2026-08-17: 実測で遅いとき 8.2 秒 → ERR_ABORTED → 候補が出ず時間切れ）。
  if (process.env.LOG_SEARCH) {
    const t0 = Date.now();
    page.on("request", (r) => { if (/address-search/.test(r.url()))
      console.log(`      [req ] +${((Date.now()-t0)/1000).toFixed(1)}s ${c.name}`); });
    page.on("response", (r) => { if (/address-search/.test(r.url()))
      console.log(`      [resp] +${((Date.now()-t0)/1000).toFixed(1)}s ${r.status()} ${c.name}`); });
    page.on("requestfailed", (r) => { if (/address-search/.test(r.url()))
      console.log(`      [FAIL] +${((Date.now()-t0)/1000).toFixed(1)}s ${r.failure()?.errorText} ${c.name}`); });
  }
  // 「実行時に外部へ出ていないこと」を検査できるように、出た先を全部控える
  // **これは「出そうとした先」。****`page.route` で手元で返したものも 1 本と数える。**
  //   **検査の主張はこれでよい**（「アプリが叩こうとしたか」を見ているため）。
  page.on("request", (r) => reqs.push(r.url()));
  // **本当に外へ出た本数は、別に数える**（2026-08-22。hidetzu/konjaku#191）。
  //   **実際に踏んだ**: 塞いだケースの「外へ」が減って見えたが、**減っていたのは
  //     「出そうとした数」**で、**手元で返した分まで数えていた。**
  //   **差し替えた応答には接続先が無い**（`serverAddr()` が `null`）。ここで分ける。
  //   **中断した要求は応答が来ない**ので、そもそも数に入らない。
  const sentOut = [];
  page.on("response", (res) => {
    const u = res.url();
    if (!OUTSIDE(u)) return;
    sentOut.push(res.serverAddr().then((a) => (a ? u : null)).catch(() => null));
  });
  // **ここから測る**（ページを開く前。仕込みの時間も込みで見る）
  const tCase = Date.now();
  let passed = false, mistake = null, found = [], canRetry = false;

  // 検査の中身。返すのは、検査の言い分と、外へ出た分
  const body = async () => {
    // 通信断・無応答を作るケースは、ページを開く前に仕込む
    await c.setup?.(page);
    // **`goto` を渡せる**（2026-08-30）。**`referer` を付けて開く形が要る**
    //   （「新しいタブで開いた」＝ 同じサイトの referrer なのに履歴が無い、を作る）。
    await page.goto((c.origin ?? BASE) + c.path,
      { waitUntil: "domcontentloaded", timeout: 45000, ...(c.goto ?? {}) });
    // **開いた時点で例外が出ていたら、`check` より先に言う**（2026-10-10。hidetzu/konjaku#501）。
    //   **前は `check` のあとだけ見ていた。****`check` が先に落ちると、例外が報告されない。**
    //   **実際に踏んだ**: 層を 1 枚にすると `layers[1].el` で例外が出て初期化が止まるのに、
    //     落ちた理由は「場所が変わっても開いたまま」としか出ず、**原因が 1 か月分からなかった。**
    //   **両方で見る**（開いた時点と、`check` のあと）。**`check` 中に出る例外もある。**
    if (errors.length) throw new Error(`JSエラー（開いた時点）: ${errors[0]}`);
    const detail = await c.check(page, reqs);
    // 描画自体は通っても、裏でエラーが出ていれば見逃さない
    if (errors.length) throw new Error(`JSエラー: ${errors[0]}`);
    mistake = judgeMistakes(mistakes.take(c), c.mistakes);
    if (mistake) throw new Error(mistake);
    return { detail, sent: (await Promise.all(sentOut)).filter(Boolean), ms: Date.now() - tCase };   // 秒は、中身が済んだ時刻で計る。閉じる時間を入れない
  };
  // **落ちたときだけ撮る。**
  //   以前は 75 件すべて撮っていたが、置き先の `.artifacts/` が隠しディレクトリで
  //   upload-artifact に既定で除外され、**1枚も保存されていなかった**（2026-08-15 に実測）。
  //   `if-no-files-found: ignore` だったので警告すら出ず、
  //   **撮影のコスト（実測 5.9 秒）だけ払って、見るものは何も残っていなかった。**
  //   スクリーンショットは assert に使っていない。落ちた画面を人が見るためだけのもの。
  //   名前に使えない字（":" など）があると、成果物として残せない。
  //   固まった画面は、撮るのも返らない。撮る待ちにも上限を置く
  const shoot = (result) => {
    found = mistakes.take(c);
    canRetry = !result.late && !!c.dep && attempt === 1 && !mistake && !found.length;   // やり直せる検査か。やり直すかは、下で、結果と合わせて決める
    return canRetry ? null : page.screenshot({ path: `${OUT}/${c.name.replace(/[（）\\/:*?"<>|\r\n]/g, "_")}.png` }).catch(() => {});
  };
  // 上限を過ぎたときは、検査が自分で開いた器も閉じる。開いたままだと、あとの検査の間も動き続ける
  const close = async (result) => { await page.close(); if (result.late) for (const context of mine) await context.close(); };
  const got = await runLimited({ body, shoot, close, limit: CASE_LIMIT, shootLimit: SHOOT_LIMIT, closeLimit: CLOSE_LIMIT });
  // 通ったか、やり直すか、ブラウザを立て直すかは、ここで決める。中身が通っても、閉じられなければ、落ち
  const verdict = judgeRun(got, { limit: CASE_LIMIT, closeLimit: CLOSE_LIMIT, canRetry });
  if (verdict.isRetry) return true;
  if (verdict.isPassed) {
    const { detail, sent, ms } = got.value;
    passed = true;
    console.log(`  \x1b[32m✓\x1b[0m ${c.name} — ${detail}${attempt > 1 ? " \x1b[33m（再試行で通過）\x1b[0m" : ""}`);
    // **通ったケースだけ数える**（落ちたものは時間の意味が違う）
    // **「出そうとした数」と「本当に出た数」を、分けて持つ。**
    measured.push({ name: c.name, ms,
      tried: reqs.filter(OUTSIDE).length, out: sent.length,
      hosts: [...new Set(sent.map((u) => { try { return new URL(u).host; } catch { return "?"; } }))],
      // **相手先ごと・種類ごとの本数**（2026-08-22。hidetzu/konjaku#191）。
      //   **名前だけでは、どこを減らせばよいか決められない。**
      //   **同じ相手でも、絵と判定の材料は別もの。****絵は差し替えてよいが、
      //     材料を偽ると答えが変わる**（分け方は `kindOfRequest` が正本）。
      byHost: sent.reduce((m, u) => {
        let h = "?"; try { h = new URL(u).host; } catch { /* そのまま */ }
        const key = h + kindOfRequest(u);
        m[key] = (m[key] ?? 0) + 1; return m;
      }, {}) });
    // **印と実際の通信を突き合わせる。** 印が古くなると、再試行も切り分けも効かなくなる。
    //   応答を差し替えているケースでも request は出るので、これは
    //     「印が付いているのに一度も検索しない」ほうだけを見る（片方向）。
    if (c.dep === "search" && !reqs.some((u) => /address-search/.test(u))) {
      failed++;
      console.log(`  \x1b[31m✗\x1b[0m ${c.name} — dep:"search" の印が付いているのに、住所検索を1度も叩いていない（印が古い）`);
    }
  } else {
    failed++;
    console.log(`  \x1b[31m✗\x1b[0m ${c.name}${verdict.isLate ? ": " : " — "}${verdict.reasons.join(" ／ ")}`);
    if (errors.length) console.log(`      JSエラー: ${errors.join(" / ")}`);
    if (found.length) console.log(`      ${found.join(" / ")}`);
  }
  // 落ちを言ったあとで、立て直す。立て直せなければ走者ごと倒れるが、この検査の名とわけは、もう出ている
  if (verdict.needsNewBrowser) await renewBrowser();
  // 閉じる間ぎわに届いた分
  const late = mistakes.take(c);
  if (passed && late.length) { failed++; console.log(`  \x1b[31m✗\x1b[0m ${c.name} — ${late.join(" ／ ")}`); }
  return false;
}

try {
  // 閉じるのが返らなくても、投げても、待ち続けず、落ちに数えて、下で 1 で終わる
  const ending = judgeEnd(await within(() => browser?.close(), CLOSE_LIMIT), { limit: CLOSE_LIMIT });
  if (ending) { failed++; console.log(`  \x1b[31m✗\x1b[0m ${ending}`); }
  // 最後の検査のあと、ブラウザを閉じるまでに投げられた分
  const strays = guard.take();
  if (strays.length) { failed++; console.log(sayStrays("最後の検査のあとに、", strays)); }
  guard.stopCollecting();
  for (const { owner, text } of mistakes.takeRest()) { failed++; console.log(`  \x1b[31m✗\x1b[0m ${owner?.name} — 終わったあとに: ${text}`); }
  stop();
  if (READS_FILE) await writeFile(READS_FILE, `${JSON.stringify(readsByCase, null, 1)}\n`);
  // まとめは、親が 1 回だけ言う
  if (lane) { await lane.report({ finished, failed, retried, failedReplies, measured, ...shelf.stats() }); process.exit(failed ? 1 : 0); }
} catch (error) { guard.fall(error); }

console.log(`\n${"─".repeat(52)}`);
// **再試行を黙って飲み込まない。** 増えていくなら、外部が落ちているか検査が悪い
if (retried) console.log(`\x1b[33m⟳ 外部（住所検索）待ちで ${retried} 回やり直した\x1b[0m`);
if (failed) { console.log(`\x1b[31m${failed} / ${RUN.length} 件が失敗\x1b[0m`); process.exit(1); }
// **SPEC の件数が、本当にこの数か。**
//   静的検査からは実描画のケース数を数えられないので、**自分で名乗る**。
//   実測（2026-08-19）: 検査を足したのに SPEC が古いまま緑で出た。
// `--only` のときは見ない（回した数と全件が違うのは、そう指示したから）。
if (!ONLY && !NAMES_FILE) {
  const core = CASES.filter((c) => c.dep !== "search").length;
  const search = CASES.filter((c) => c.dep === "search").length;
  // **`docs/SPEC.md` に件数を書かない**（2026-08-22。hidetzu/konjaku#184。Owner 判断）。
  //   **前は「SPEC の件数 == 実際の数」を見ていた。**主張は正しかったが、
  //     **検査を 1 件足すたびに人が同じ行を書き換える**ことになり、
  //     **良い変更を並行して 2 本走らせると必ず競合した**（2026-08-22 に同じ日で 3 回）。
  //   **競合中は CI が走らない**ので、「CI が出ない」という形で詰まる。
  // **数が読めなくなったわけではない。****ここで必ず名乗る。**この出力が正。
  // **書き戻されていないこと**は静的検査が見る（書くと落ちる）。
  // **0 件で緑にしない**（1 件も走っていないのに「描画できた」と言わない）。
  if (!CASES.length) {
    console.log(`\x1b[31m✗ 実描画のケースが 1 件も無い（この検査が何も見ていない）\x1b[0m`);
    process.exit(1);
  }
  console.log(`\x1b[32m✓ 数えた（実描画 ${CASES.length} / core ${core} / search ${search}）`
    + `。⚠ この数が正。⚠ docs/SPEC.md には書かない\x1b[0m`);
}
// ---- どこに時間が要ったか・どれが外へ出たか ----
// **推測で最適化しない。****測った値を、その場で出す**（2026-08-22。hidetzu/konjaku#189）。
// **これは hidetzu/konjaku#190（外部に出ないものだけ並列）と
//   hidetzu/konjaku#191（外部を最小限に）が、何を対象にできるかを決める材料。**
if (measured.length) {
  const tot = measured.reduce((a, m) => a + m.ms, 0);
  const outside = measured.filter((m) => m.out > 0);
  const totOut = measured.reduce((a, m) => a + m.out, 0);
  console.log(`\n\x1b[1m遅い順（上位 10）\x1b[0m`);
  for (const m of [...measured].sort((a, b) => b.ms - a.ms).slice(0, 10))
    console.log(`  ${(m.ms / 1000).toFixed(1).padStart(6)}s  外へ ${String(m.out).padStart(3)} 本  ${m.name.slice(0, 46)}`);
  // **本数の順でも出す**（2026-08-22）。**時間の順だけでは、外への出方が見えない。**
  //   **時間と本数は比例しない**（実測: 699 本で 9.1s ／ 0 本で 10.1s）。
  //   **減らす先を選ぶには、本数の物差しが要る。**
  console.log(`\n\x1b[1m外へ多い順（上位 10）\x1b[0m`);
  console.log(`  ⚠ **本当に外へ出た本数**（⚠ かっこ内は「出そうとした数」。⚠ 差し替えた分を含む）`);
  for (const m of [...measured].sort((a, b) => b.out - a.out).slice(0, 10)) {
    console.log(`  ${String(m.out).padStart(5)} 本（試み ${String(m.tried).padStart(4)}）`
      + `  ${(m.ms / 1000).toFixed(1).padStart(6)}s  ${m.name.slice(0, 40)}`);
    // **相手先ごとに出す**（どこを減らせばよいかは、これが無いと決められない）
    const per = Object.entries(m.byHost ?? {}).sort((a, b) => b[1] - a[1])
      .map(([h, n]) => `${h} ${n}`).join(" ／ ");
    if (per) console.log(`         ${per}`);
  }
  // **控えの効き目を名乗る。****黙って減らさない**（減った理由が読めなくなる）
{
  const t = fromLanes?.stats ?? shelf.stats();
  console.log(`\n\x1b[1m控え（同じものを 2 回取りに行かない）\x1b[0m`);
  console.log(`  ⚠ **本当に外へ出た ${t.real} 本** ／ 控えから返した ${t.replayed} 本`
    + `（別々の URL ${t.kept} 本）`);
  if (failedReplies) console.log(`  500 番台の返事 ${failedReplies} 本は、控えずにその 1 回だけへ返した（上の本数に入れていない）`);
  console.log(`  ⚠ **1 回目は必ず実物。**⚠ 状態も中身もそのまま再生している（404 は 404 のまま）`);
}
console.log(`\n\x1b[1m外部への出方\x1b[0m`);
  console.log(`  外へ出たケース: ${outside.length} / ${measured.length} 件`
    + `（⚠ **出ていないのは ${measured.length - outside.length} 件**）`);
  console.log(`  外へのリクエスト合計: ${totOut} 本`
    + `（⚠ 1 ケースあたり平均 ${(totOut / measured.length).toFixed(1)} 本）`);
  const byHost = {};
  for (const m of measured) for (const h of m.hosts) byHost[h] = (byHost[h] ?? 0) + 1;
  const hosts = Object.entries(byHost).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (hosts.length) console.log(`  相手先: ${hosts.map(([h, n]) => `${h}（${n} 件）`).join(" ／ ")}`);
  console.log(`  ⚠ 測ったケースの合計 ${(tot / 1000).toFixed(1)}s`
    + `（⚠ **ジョブ全体ではない**。⚠ ブラウザの用意などは含まない）`);
}

// 回していないケースを「描画できた」と言わない（--only のとき）
console.log(ONLY || NAMES_FILE
  ? `\x1b[33m${RUN.length} 件は描画できた（⚠ 全 ${CASES.length} 件のうち、選んだぶんだけ）\x1b[0m`
  : `\x1b[32m${RUN.length} 件すべて描画できた\x1b[0m`);
// 最後まで着いた。落ちが在れば、上で 1 で終わっている
guard.arrive();
