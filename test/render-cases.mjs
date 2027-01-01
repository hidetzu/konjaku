// 画面の検査を、フォルダを読んで集める。
//
// 検査のファイルは、置くだけで流れる。どこにも書き足さない。下のフォルダに置いた物も集める。
// 流れないまま緑にしない。次のときは、集めずに、わけを返す:
//   検査（CASES）を出さないファイルが、道具の一覧に無い ／ CASES が 0 件 ／ 同じ名の検査が 2 つ在る ／ 道具の一覧に在るファイルが無い
//   名の無い検査が在る ／ .mjs でないファイルが在る（.js や .MJS に検査を書いても、読まれない）
//
// 走者の終わり方（guardRun）と、1 件の上限（within・runLimited）も、ここに置く。ブラウザを立てずに確かめられるように、走者から分けてある。
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CASE_FOLDER = "test/render";

// 検査を持たない道具。ここに無いファイルは、検査を出さなければ落ちる
export const TOOLS = ["basemap-fake.mjs", "every/steady.mjs", "fake/entries.mjs", "fake/land.mjs", "fake/mistakes.mjs", "fake/near-land.mjs", "fake/open.mjs", "fake/places.mjs", "fake/replies.mjs", "fake/repositories.mjs", "lanes.mjs", "lib-map.mjs", "lib-page.mjs", "lib-saved.mjs", "lib.mjs", "pages/near-page.mjs", "shelf.mjs", "wait-until.mjs", "watch-drawn.mjs"];

// フォルダの下のファイルを、下のフォルダも含めて、名の順で返す（フォルダからの道。区切りは /）
const listAll = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory())
  .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll("\\", "/"))
  .sort();
// 読むのは .mjs だけ。ほかの物は、集めずに落とすために別に返す
export const listFiles = (folder = join(ROOT, CASE_FOLDER)) => listAll(folder).filter((file) => file.endsWith(".mjs"));
export const listOthers = (folder = join(ROOT, CASE_FOLDER)) => listAll(folder).filter((file) => !file.endsWith(".mjs"));

// loaded は [ファイルの道, 読み込んだ中身] の並び。返すのは、流す順の検査と、検査の名 → ファイル、集められないわけ
export function gatherCases(loaded, { tools = TOOLS, others = [] } = {}) {
  const problems = others.map((file) => `${file} は .mjs でないので、読まれない。検査も道具も .mjs で置く`), cases = [], firstFile = new Map();
  const files = loaded.map(([file]) => file);
  for (const file of tools) if (!files.includes(file)) problems.push(`道具の一覧に在る ${file} が無い`);
  const ordered = [...loaded].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [file, content] of ordered) {
    const own = content.CASES;
    if (tools.includes(file)) {
      if (own !== undefined) problems.push(`${file} は道具の一覧に在るのに、検査を出している（流れない）`);
      continue;
    }
    if (!Array.isArray(own)) { problems.push(`${file} は検査（CASES）を出していない。道具なら、道具の一覧に足す`); continue; }
    if (!own.length) problems.push(`${file} の検査が 0 件`);
    for (const [at, one] of own.entries()) {
      if (typeof one?.name !== "string" || !one.name.trim()) problems.push(`${file} の ${at + 1} 番目の検査に、名が無い`);
      else if (firstFile.has(one.name)) problems.push(`同じ名の検査が 2 つ在る: 「${one.name}」（${firstFile.get(one.name)} と ${file}）`);
      else firstFile.set(one.name, file);
      cases.push(one);
    }
  }
  return { cases, fileOf: firstFile, problems };
}

export async function readCases() {
  const loaded = [];
  for (const file of listFiles()) loaded.push([file, await import(pathToFileURL(join(ROOT, CASE_FOLDER, file)).href)]);
  return gatherCases(loaded, { others: listOthers() });
}

/**
 * 流さずに止まるわけ。流してよければ null。画面の検査は、ふつうは国土地理院などの本物へ頼むので、手元で何気なく打った 1 回では流さない。
 *   流してよいのは、CI・控えだけで流すと決めた環境・本物へ頼むと書いたとき。数えるだけ（--count）は、何も起こさないので、いつでもよい。
 */
export const whyNotRun = (args, env) => (args.includes("--count") || args.includes("--live") || env.CI || env.KONJAKU_SHELF_ONLY ? null
  : "流していない。この検査は、国土地理院などの本物へ頼む。控えを読む走者で、外へ出られない箱の中なら KONJAKU_SHELF_ONLY=1 KONJAKU_SHELF=控えの置き場 を付けて流す。本当に外へ頼むなら --live を付ける");

// ---- 走者の終わり方 ----
// 検査が画面に仕掛けた手（返事を作る関数など）が、だれも待っていない所で投げると、走者ごと止まり、落ちたと言わずに終わる。
//   集めている間（検査を流している間と、ブラウザを閉じる間）は、止まらずに受け取る。走者が take で取り出して、そのとき流していた検査を落とす。
//   集めるのをやめたあとに投げられた物と、fall に渡された物は、走者そのものが倒れたと見て、そう言って、すぐ 1 で終わる。
//   終わりの番号は、はじめから 1 にしておく。arrive が呼ばれたとき（最後まで着いたとき）だけ 0 にする。途中で黙って終わっても、0 にならない
export function guardRun({ host = process, say = console.log } = {}) {
  let strays = [], isCollecting = true;
  const fall = (error) => { say(`\x1b[31m✗ 走者が倒れた（残りは流していない。通ったことにしない）: ${firstLine(error)}\x1b[0m`); host.exit(1); };
  host.exitCode = 1;
  for (const kind of ["uncaughtException", "unhandledRejection"]) host.on(kind, (error) => (isCollecting ? strays.push(firstLine(error)) : fall(error)));
  return {
    fall,
    take: () => { const got = strays; strays = []; return got; },
    stopCollecting: () => { isCollecting = false; },
    arrive: () => { host.exitCode = 0; },
  };
}

// ---- 1 件の上限 ----
// 仕事 work を、上限つきで待つ。返すのは { value }（済んだ）、{ error }（投げた）、{ late: true }（上限を過ぎた）のどれか。
//   過ぎた仕事は、止められないので、待つのをやめるだけ。あとで投げても、だれも困らないように、ここで受けておく
export function within(work, limit) {
  let timer;
  const settled = Promise.resolve().then(work).then((value) => ({ value }), (error) => ({ error }));
  const late = new Promise((done) => { timer = setTimeout(() => done({ late: true }), limit); });
  return Promise.race([settled, late]).finally(() => clearTimeout(timer));
}

// 1 件を、上限つきで流す。body が検査の中身、shoot が落ちたときに残す絵、close が画面を閉じる所。shoot と close には、body の結果を渡す。
//   body が上限を過ぎても、投げても、絵を残して閉じる所までは進む。絵も閉じるのも、返らないことが在る（画面が固まったとき）ので、それぞれに上限を置く。
// 返すのは、body の結果（within と同じ形）に、閉じるのが返らなかったか（isCloseStuck）、閉じる所が投げたか（isCloseFailed）と、投げた物（closeError）を足した物。
//   受ける側は、judgeRun に渡して、通ったかを決める。自分で value だけを見ない（閉じる所の落ちを捨てることになる）
export async function runLimited({ body, shoot, close, limit, shootLimit, closeLimit }) {
  const got = await within(body, limit);
  if (!("value" in got)) await within(() => shoot(got), shootLimit);   // 絵は、残せなくても、検査の結果を替えない。返りは見ない
  const closed = await within(() => close(got), closeLimit);
  return { ...got, isCloseStuck: closed.late === true, isCloseFailed: "error" in closed, closeError: closed.error };
}

const firstLine = (error) => String(error?.message ?? error).split("\n")[0];
const seconds = (limit) => limit / 1000;

// runLimited の結果から、1 件が通ったかを決める。中身が通っても、閉じるのが返らないか、閉じる所が投げたら、通ったことにしない。
//   reasons は落ちたわけ（空なら通った）。isLate は、中身が上限を過ぎたか。needsNewBrowser は、ブラウザを立て直すか（閉じられなかった画面を残したまま、あとの検査を乗せない）。
//   isRetry は、やり直すか。canRetry（外の相手を待つ検査の 1 回め）でも、上限を過ぎた物と、閉じられなかった物は、やり直さない
export function judgeRun(got, { limit, closeLimit, canRetry = false }) {
  const isDone = "value" in got, reasons = [];
  if (got.late) reasons.push(`${seconds(limit)} 秒たっても終わらない（待ちが返らない。画面を閉じて、次へ進む）`);
  else if (!isDone) reasons.push(firstLine(got.error));
  const closing = got.isCloseStuck ? `画面を閉じるのが ${seconds(closeLimit)} 秒たっても返らない` : got.isCloseFailed ? `画面を閉じる所が投げた: ${firstLine(got.closeError)}` : null;
  if (closing) reasons.push(`${isDone ? "中身は通ったが、" : ""}${closing}（ブラウザを立て直して、次へ進む）`);
  const needsNewBrowser = closing !== null;
  return { isPassed: reasons.length === 0, isLate: got.late === true, reasons, needsNewBrowser, isRetry: canRetry && !isDone && !got.late && !needsNewBrowser };
}

// 画面を開く所（within の結果）から、その 1 件をどうするかを決める。開けなければ、わけを返す。
//   続けて failuresBefore 回開けなかったあとに、また開けなければ、shouldFall。立て直しても開けないブラウザで、残りを 1 件ずつ待たない
export function judgeOpen(opened, { limit, failuresBefore = 0 }) {
  if ("value" in opened) return { reason: null, shouldFall: false };
  const reason = opened.late ? `ブラウザが、${seconds(limit)} 秒たっても画面を開かない` : `ブラウザが画面を開く所で投げた: ${firstLine(opened.error)}`;
  return { reason, shouldFall: failuresBefore >= 1 };
}

// 最後にブラウザを閉じる所（within の結果）が、落ちかを決める。返らなくても、投げても、落ち。わけを返す（閉じられたら null）
export function judgeEnd(closed, { limit }) {
  if ("value" in closed) return null;
  return closed.late ? `ブラウザを閉じるのが ${seconds(limit)} 秒たっても返らない` : `ブラウザを閉じる所が投げた: ${firstLine(closed.error)}`;
}
