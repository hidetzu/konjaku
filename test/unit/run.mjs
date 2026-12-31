// 計算の検査（test/unit/*.test.mjs）を node:test で流し、静的検査と同じ形で出して、同じ数に入れる。
//
// 静的検査が読み込む。これだけを流すときは node test/unit/run.mjs（1 つでも落ちたら、終わりの値が 1）。画面に触らない計算は test/unit/ に、node:test と node:assert で書く。
// 足したファイルは、下の階層でも、どこにも書き足さなくても流れる。名前が *.test.mjs でないものは、落とす。
// 検査が 1 つも無いファイル、飛ばした検査や組（describe）は、落とす。流れなかったことを、通ったことにしない。

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";
import { ROOT, ok, bad, head, tally } from "../check/lib.mjs";

const result = async (files) => {
  const output = [], complaints = {};   // 文句: ファイルごとの、標準エラーに出た字
  if (!files.length) return output;
  const stream = run({ files });
  const accept = (passed) => ({ name, file, line, details, skip, todo }) => {
    const skipped = skip !== undefined || todo !== undefined;
    // 組は、通ったものだけ数えない。組の中で投げた、後始末が落ちた、組ごと飛ばしたは、組にしか届かない
    if (details.type === "suite" && passed && !skipped) return;
    // 検査の無いファイルは、ファイルそのものが 1 つの検査として届く
    if (!files.includes(name)) output.push({ name, file, line, passed, skipped, reasonText: details.error?.cause?.message ?? details.error?.message });
    else if (!passed && files.includes(name)) output.push({ name: "読み込めないか、途中で終わった", file: name, line: 1, passed, reasonText: complaints[name]?.match(/^\S*Error.*$/m)?.[0] ?? details.error?.message });
  };
  stream.on("test:stderr", ({ file, message }) => { complaints[file] = (complaints[file] ?? "") + message; });
  stream.on("test:pass", accept(true)).on("test:fail", accept(false));
  for await (const _ of stream);   // 終わるまで読む
  return output;
};

head("計算（node:test）");
{
  const storage = join(ROOT, "test/unit");
  const present = readdirSync(storage, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => join(e.parentPath, e.name)).sort();
  const files = present.filter((f) => f.endsWith(".test.mjs"));
  const doesNotRun = present.filter((f) => !files.includes(f) && !["run.mjs", "lib.mjs"].includes(relative(storage, f)));
  const output = await result(files);
  for (const r of output) {
    const spot = `${relative(ROOT, r.file)}:${r.line}`;
    if (r.skipped) bad(`${r.name}（${spot}）: 飛ばしている`);
    else r.passed ? ok(r.name) : bad(`${r.name}（${spot}）: ${r.reasonText}`);
  }
  for (const f of doesNotRun) bad(`${relative(ROOT, f)} は流れない。検査なら、名前を *.test.mjs にする`);
  if (!files.length) bad("test/unit/ に検査が 1 つも無い");
  for (const f of files) if (!output.some((r) => r.file === f)) bad(`${relative(ROOT, f)} の検査が 1 つも流れていない`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { passed, failed } = tally();
  console.log(failed ? `\n計算の検査: ${failed} 件の問題` : `\n計算の検査: ${passed} 件が通った`);
  if (failed || !passed) process.exitCode = 1;
}
