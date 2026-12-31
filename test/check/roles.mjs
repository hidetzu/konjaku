// 静的検査 — 役の層の配線（⚠ **文書・設定・スクリプトが、互いを名指しているとおりに在るか**）
//
// ⚠ **claude-dev-template の `roles-wiring`（`docs-check.mjs`）と同じ主張**を、ここの流儀で書いた
//   （⚠ 逐語ではない。⚠ あちらは 1 本の走者、こちらは `ok` / `bad`）。
//
// ⚠ **守っているもの**:
//     文書が名指すスクリプトが在り（.sh は実行できる）   ⚠ 名前を変えて 1 か所だけ漏れると、「走らせろ」と書いた先が無い
//     settings.json の Hook の指す先が在る       ⚠ 無いと **黙って発火しない**（⚠ 誰にも知らせない）
//     MERGE_AUTHORITY が定義された値             ⚠ 打ち間違いが「owner」と読まれない
//     `dispatcher` なら、ADR にそう書いてある    ⚠ **人の関門をマージから外す判断は、⚠ 記録なしにやらない**
//                                                （`.claude/rules/git.md`）
//
// ⚠ **これは走らせた結果の検査ではない。**⚠ スクリプトの動きは `.claude/tools/roles-selftest.sh`
//   （⚠ 偽の `gh` で動かす。⚠ 本物の GitHub では動かしていない）。

import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT, ok, bad, head } from "./lib.mjs";

head("役の層の配線");

{
  // ⚠ `-z`: 既定だと日本語のファイル名が "…\345\217…" と引用されて返り、読みに行って落ちる（CI で実際に落ちた。手元は `core.quotepath` が違うので通っていた）。
  const md = execFileSync("git", ["ls-files", "-z", "*.md"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  const refs = new Set();
  for (const f of md) {
    for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/\.claude\/(?:skills|hooks|tools)\/[\w./-]*[\w-]\.(?:sh|mjs)\b/g)) refs.add(m[0]);
  }
  const problems = [];
  for (const r of refs) {
    const abs = join(ROOT, r);
    if (!existsSync(abs)) problems.push(`${r} は文書にあるが、ファイルが無い`);
    // ⚠ 実行権限を見るのは `.sh` だけ（⚠ `.mjs` は `node` 越しに呼ぶものが既にある）。
    else if (r.endsWith(".sh") && (statSync(abs).mode & 0o111) === 0) problems.push(`${r} は在るが実行できない`);
  }
  const settings = JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8"));
  let count = 0;   // Hook が 1 つも無いこともある。そのときは、0 件と名乗る
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    for (const g of groups) for (const h of g.hooks ?? []) {
      count++;
      const rel = (h.command ?? "").replace("${CLAUDE_PROJECT_DIR}/", "");
      const abs = join(ROOT, rel);
      if (!existsSync(abs)) problems.push(`settings.json: ${event} が ${rel} を走らせるが、無い`);
      // ⚠ Hook は実行権限で直に走らせている。無いと黙って発火しない。
      else if ((statSync(abs).mode & 0o111) === 0) problems.push(`settings.json: ${event} の ${rel} が実行できない`);
    }
  }
  problems.length
    ? bad(`役の層の配線が切れている（${problems.length} 件）: ${problems.join(" ／ ")}`)
    : ok(`文書が名指すスクリプトは在り、実行できる。settings.json の Hook の指す先も在る（名指し ${refs.size} 本・Hook ${count} 件）`);
}

{
  const conf = readFileSync(join(ROOT, ".claude/roles.conf"), "utf8");
  const m = /^MERGE_AUTHORITY=(\S*)\s*$/m.exec(conf);
  const v = m?.[1];
  if (v !== "owner" && v !== "dispatcher") {
    bad(`roles.conf: MERGE_AUTHORITY は owner か dispatcher（今は ${m ? JSON.stringify(v) : "書かれていない"}）`);
  } else if (v === "owner") {
    ok("マージの許可は Owner のまま（MERGE_AUTHORITY=owner）");
  } else {
    // ⚠ dispatcher にするなら、変えた日と理由が、マージの決まりのそばに残っていること。
    //   決まりの本文にも MERGE_AUTHORITY の名は出るので、日付つきの形だけを記録と見る。
    /MERGE_AUTHORITY=dispatcher（\d{4}-\d{2}-\d{2}/.test(readFileSync(join(ROOT, ".claude/rules/git.md"), "utf8"))
      ? ok("MERGE_AUTHORITY=dispatcher で、その決めが .claude/rules/git.md にある")
      : bad("MERGE_AUTHORITY=dispatcher だが、.claude/rules/git.md にその決め（日付と理由）が無い（⚠ 人の関門をマージから外す判断は、記録なしにやらない）");
  }
}
