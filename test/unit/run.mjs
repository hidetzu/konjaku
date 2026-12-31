// 計算の検査（test/unit/*.test.mjs）を node:test で流し、静的検査と同じ形で出して、同じ数に入れる。
//
// test/check.mjs が読み込む。画面に触らない計算は test/unit/ に、node:test と node:assert で書く。
// 足したファイルは、下の階層でも、どこにも書き足さなくても流れる。名前が *.test.mjs でないものは、落とす。
// 検査が 1 つも無いファイル、飛ばした検査や組（describe）は、落とす。流れなかったことを、通ったことにしない。

import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { run } from "node:test";
import { ROOT, ok, bad, head } from "../check/lib.mjs";

const result = async (files) => {
  const 出 = [], 文句 = {};   // 文句: ファイルごとの、標準エラーに出た字
  if (!files.length) return 出;
  const 流れ = run({ files });
  const 受ける = (通った) => ({ name, file, line, details, skip, todo }) => {
    const 飛ばした = skip !== undefined || todo !== undefined;
    // 組は、通ったものだけ数えない。組の中で投げた、後始末が落ちた、組ごと飛ばしたは、組にしか届かない
    if (details.type === "suite" && 通った && !飛ばした) return;
    // 検査の無いファイルは、ファイルそのものが 1 つの検査として届く
    if (!files.includes(name)) 出.push({ name, file, line, 通った, 飛ばした, 訳: details.error?.cause?.message ?? details.error?.message });
    else if (!通った && files.includes(name)) 出.push({ name: "読み込めないか、途中で終わった", file: name, line: 1, 通った, 訳: 文句[name]?.match(/^\S*Error.*$/m)?.[0] ?? details.error?.message });
  };
  流れ.on("test:stderr", ({ file, message }) => { 文句[file] = (文句[file] ?? "") + message; });
  流れ.on("test:pass", 受ける(true)).on("test:fail", 受ける(false));
  for await (const _ of 流れ);   // 終わるまで読む
  return 出;
};

head("計算（node:test）");
{
  const storage = join(ROOT, "test/unit");
  const present = readdirSync(storage, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => join(e.parentPath, e.name)).sort();
  const files = present.filter((f) => f.endsWith(".test.mjs"));
  const 流れない = present.filter((f) => !files.includes(f) && !["run.mjs", "lib.mjs"].includes(relative(storage, f)));
  const 出 = await result(files);
  for (const r of 出) {
    const spot = `${relative(ROOT, r.file)}:${r.line}`;
    if (r.飛ばした) bad(`${r.name}（${spot}）: 飛ばしている`);
    else r.通った ? ok(r.name) : bad(`${r.name}（${spot}）: ${r.訳}`);
  }
  for (const f of 流れない) bad(`${relative(ROOT, f)} は流れない。検査なら、名前を *.test.mjs にする`);
  if (!files.length) bad("test/unit/ に検査が 1 つも無い");
  for (const f of files) if (!出.some((r) => r.file === f)) bad(`${relative(ROOT, f)} の検査が 1 つも流れていない`);
}
