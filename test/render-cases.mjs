// 画面の検査を、フォルダを読んで集める。
//
// 検査のファイルは、置くだけで流れる。どこにも書き足さない。下のフォルダに置いた物も集める。
// 流れないまま緑にしない。次のときは、集めずに、わけを返す:
//   検査（CASES）を出さないファイルが、道具の一覧に無い ／ CASES が 0 件 ／ 同じ名の検査が 2 つ在る ／ 一覧に在るファイルが無い
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CASE_FOLDER = "test/render";

// 検査を持たない道具。ここに無いファイルは、検査を出さなければ落ちる
export const TOOLS = ["basemap-fake.mjs", "lib.mjs", "shelf.mjs"];

// 前からの順。件を交互に配って列に分けるので、順が替わると、どの列で流れるかが替わる。
//   ここに無いファイルは、このあとに、名の順で続く。新しいファイルは書き足さない
export const EARLIER_ORDER = ["next.mjs", "nearby-parts.mjs", "choice.mjs", "read-wide.mjs", "deep-shape.mjs", "privacy.mjs", "walk.mjs",
  "near-mode.mjs", "map-hint.mjs", "basemap.mjs", "esc-missing.mjs", "border-mark.mjs", "show-answer.mjs", "no-landform.mjs",
  "extra-pages.mjs", "script-order.mjs", "load-failed.mjs", "notice.mjs", "saved-delete.mjs", "search-box.mjs", "color-legend.mjs"];

// フォルダの下の .mjs を、下のフォルダも含めて、名の順で返す（フォルダからの道。区切りは /）
export const listFiles = (folder = join(ROOT, CASE_FOLDER)) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory() && entry.name.endsWith(".mjs"))
  .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll("\\", "/"))
  .sort();

// loaded は [ファイルの道, 読み込んだ中身] の並び。返すのは、流す順の検査と、検査の名 → ファイル、集められないわけ
export function gatherCases(loaded, { tools = TOOLS, earlierOrder = EARLIER_ORDER } = {}) {
  const problems = [], cases = [], firstFile = new Map();
  const files = loaded.map(([file]) => file);
  for (const file of tools) if (!files.includes(file)) problems.push(`道具の一覧に在る ${file} が無い`);
  for (const file of earlierOrder) if (!files.includes(file)) problems.push(`前からの順に在る ${file} が無い`);
  const place = (file) => (earlierOrder.includes(file) ? earlierOrder.indexOf(file) : earlierOrder.length);
  const ordered = [...loaded].sort(([a], [b]) => place(a) - place(b) || (a < b ? -1 : a > b ? 1 : 0));
  for (const [file, content] of ordered) {
    const own = content.CASES;
    if (tools.includes(file)) {
      if (own !== undefined) problems.push(`${file} は道具の一覧に在るのに、検査を出している（流れない）`);
      continue;
    }
    if (!Array.isArray(own)) { problems.push(`${file} は検査（CASES）を出していない。道具なら、道具の一覧に足す`); continue; }
    if (!own.length) problems.push(`${file} の検査が 0 件`);
    for (const one of own) {
      if (firstFile.has(one.name)) problems.push(`同じ名の検査が 2 つ在る: 「${one.name}」（${firstFile.get(one.name)} と ${file}）`);
      else firstFile.set(one.name, file);
      cases.push(one);
    }
  }
  return { cases, fileOf: firstFile, problems };
}

export async function readCases() {
  const loaded = [];
  for (const file of listFiles()) loaded.push([file, await import(pathToFileURL(join(ROOT, CASE_FOLDER, file)).href)]);
  return gatherCases(loaded);
}
