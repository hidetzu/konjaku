// 画面の検査を、フォルダを読んで集める。
//
// 検査のファイルは、置くだけで流れる。どこにも書き足さない。下のフォルダに置いた物も集める。
// 流れないまま緑にしない。次のときは、集めずに、わけを返す:
//   検査（CASES）を出さないファイルが、道具の一覧に無い ／ CASES が 0 件 ／ 同じ名の検査が 2 つ在る ／ 道具の一覧に在るファイルが無い
//   名の無い検査が在る ／ .mjs でないファイルが在る（.js や .MJS に検査を書いても、読まれない）
//
// 走者の終わり方（guardRun）も、ここに置く。ブラウザを立てずに確かめられるように、走者から分けてある。
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CASE_FOLDER = "test/render";

// 検査を持たない道具。ここに無いファイルは、検査を出さなければ落ちる
export const TOOLS = ["basemap-fake.mjs", "fake/entries.mjs", "fake/land.mjs", "fake/mistakes.mjs", "fake/open.mjs", "fake/places.mjs", "fake/replies.mjs", "fake/repositories.mjs", "lib-map.mjs", "lib-page.mjs", "lib-saved.mjs", "lib.mjs", "shelf.mjs", "wait-until.mjs", "watch-drawn.mjs"];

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

// ---- 走者の終わり方 ----
// 検査が画面に仕掛けた手（返事を作る関数など）が、だれも待っていない所で投げると、走者ごと止まり、落ちたと言わずに終わる。
//   集めている間（検査を流している間と、ブラウザを閉じる間）は、止まらずに受け取る。走者が take で取り出して、そのとき流していた検査を落とす。
//   集めるのをやめたあとに投げられた物と、fall に渡された物は、走者そのものが倒れたと見て、そう言って、すぐ 1 で終わる。
//   終わりの番号は、はじめから 1 にしておく。arrive が呼ばれたとき（最後まで着いたとき）だけ 0 にする。途中で黙って終わっても、0 にならない
export function guardRun({ host = process, say = console.log } = {}) {
  const firstLine = (error) => String(error?.message ?? error).split("\n")[0];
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
