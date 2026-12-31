// main に入った木の画面の検査が、PR で全部済んでいるかを決める。済んでいれば、main では流さない。
//
//   node scripts/render-skip.mjs            計画の段。根拠か、流すわけを言い、GITHUB_OUTPUT に tested=yes|no を書く
//   node scripts/render-skip.mjs --require  門番の段。確かめられなければ赤
//
// 1 つでも確かめられなければ、全部流す。
//
// 「検査した木」をどう知るか: PR の CI が検査するのは、head ではなく、head と main を合わせた木。
//   head が main の先を含んでいれば、合わせても head のまま。だから、main の 1 つ前の commit を head が含むことを確かめれば、
//   検査した木は head の木と言える。
//   含まないとき（続けて入れた 2 本目）は、検査した時の main でありえる物の全部と、head を合わせ直す。
//   どれと合わせても入った木になれば、どの main で検査したのでも、同じ木を検査している。
//   PR の側が残す印（artifact や本文）は使わない。
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
export const GATE = "実描画";

// 返すのは { ok: true, pr, head, tree, runId } か { ok: false, why }。
//   get(path) は GitHub の返事（JSON）。取れなければ投げる。plan は、流す検査を選ぶ道具の --all --json の中身。
//   mergeTrees(before, head) は、ありえる main ごとの、合わせた木。1 つでも作れなければ投げる。
export async function findTestedRun({ get, mergeTrees, repo, event, ref, sha, before, attempt, plan }) {
  const no = (why) => ({ ok: false, why });
  if (event !== "push" || ref !== "refs/heads/main") return no(`main への push でない（${event} ${ref}）`);
  if (String(attempt) !== "1") return no(`この実行が取り直し（${attempt} 回目）`);
  if (!SHA.test(sha) || !SHA.test(before)) return no("前と後の commit を読めない");
  const names = Array.isArray(plan) ? plan.map((p) => p?.name) : [];
  if (!names.length || names.some((n) => !n) || new Set(names).size !== names.length) return no("全件の計画を読めない");
  try {
    const commit = await get(`/repos/${repo}/git/commits/${sha}`);
    const tree = commit.tree.sha;
    if (commit.sha !== sha || !SHA.test(tree)) return no("入った commit を読めない");
    if (commit.parents.length !== 1 || commit.parents[0].sha !== before) return no("入った commit が 1 つでない");

    const pulls = (await get(`/repos/${repo}/commits/${sha}/pulls`))
      .filter((p) => p.merged_at && p.merge_commit_sha === sha && p.base.ref === "main" && p.base.repo.full_name === repo);
    if (pulls.length !== 1) return no(`この commit を入れた PR が 1 つに決まらない（${pulls.length} 件）`);
    const pr = pulls[0].number, head = pulls[0].head.sha;
    if (pulls[0].head.repo?.full_name !== repo) return no(`#${pr} は fork の PR`);

    const headTree = (await get(`/repos/${repo}/git/commits/${head}`)).tree.sha;
    if (headTree !== tree) return no(`木が違う（main ${tree} ／ #${pr} の head ${headTree}）`);
    const compared = await get(`/repos/${repo}/compare/${before}...${head}`);
    if (compared.merge_base_commit.sha !== before || compared.behind_by !== 0) {
      const trees = await mergeTrees(before, head);
      if (!trees.length || trees.some((t) => t !== tree)) return no(`#${pr} の head が、入れる前の main を含まない（検査した木が、入った木と違うかもしれない）`);
    }
    // 途中で向き先を替えた PR は、別の枝と合わせた木を検査しているかもしれない
    const events = await get(`/repos/${repo}/issues/${pr}/events?per_page=100`);
    if (!Array.isArray(events) || !events.length || events.length >= 100) return no(`#${pr} の記録を全部は読めない`);
    if (events.some((e) => typeof e.event !== "string" || e.event.includes("base"))) return no(`#${pr} は、途中で向き先が替わった`);

    const found = await get(`/repos/${repo}/actions/workflows/check.yml/runs?event=pull_request&head_sha=${head}&per_page=100`);
    if (found.total_count !== 1 || found.workflow_runs.length !== 1) return no(`#${pr} の検査の実行が 1 つでない（${found.total_count} 件）`);
    const run = found.workflow_runs[0];
    if (run.event !== "pull_request" || run.head_sha !== head || run.head_repository?.full_name !== repo) return no(`実行 ${run.id} が、#${pr} の検査でない`);
    if (run.run_attempt !== 1) return no(`実行 ${run.id} は取り直し（${run.run_attempt} 回目）`);
    if (run.status !== "completed" || run.conclusion !== "success") return no(`実行 ${run.id} が成功していない（${run.status} ${run.conclusion}）`);

    const { total_count: count, jobs } = await get(`/repos/${repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100`);
    if (count !== jobs.length) return no(`実行 ${run.id} のジョブを全部は読めない`);
    const rendered = jobs.filter((j) => j.name.startsWith(`${GATE} `)).map((j) => j.name.slice(GATE.length + 1));
    if ([...rendered].sort().join("\n") !== [...names].sort().join("\n"))
      return no(`実行 ${run.id} が全件でない（全件 ${names.length} 本: ${names.join("、")} ／ 流した ${rendered.length} 本: ${rendered.join("、")}）`);
    const gate = jobs.filter((j) => j.name === GATE);
    const failed = jobs.filter((j) => (j.name === GATE || j.name.startsWith(`${GATE} `)) && (j.conclusion !== "success" || j.head_sha !== head || j.run_attempt !== 1));
    if (gate.length !== 1 || failed.length) return no(`実行 ${run.id} の「${GATE}」が、全部は成功していない`);
    return { ok: true, pr, head, tree, runId: run.id };
  } catch (e) {
    return no(`確かめられない（${e.message}）`);
  }
}

// head と main の分かれ目から、入れる前の main まで、1 つずつ head と合わせた木を返す。
//   分かれ目より前の main は head に入っているので、合わせても、分かれ目と同じ木になる。
export async function mergeTreesIn(cwd, before, head, { tries = 3, wait = 2000 } = {}) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
  const has = (commit) => { try { git("cat-file", "-e", `${commit}^{commit}`); return true; } catch { return false; } };
  if (git("rev-parse", "--is-shallow-repository") !== "false") throw new Error("main の前の commit が、手元に全部は無い");
  // 入れたあとに枝が消えていると、head は手元に無い
  for (let i = 1; !has(head); i++) {
    if (i > tries) throw new Error("PR の head を取れない");
    if (i > 1) await new Promise((ok) => { setTimeout(ok, wait * (i - 1)); });
    try { git("fetch", "--quiet", "--no-tags", "origin", head); } catch { /* 次の回で取り直す */ }
  }
  const bases = git("merge-base", "--all", before, head).split("\n");
  if (bases.length !== 1) throw new Error("head と main の分かれ目が 1 つでない");
  const later = git("rev-list", "--first-parent", `${bases[0]}..${before}`).split("\n").filter(Boolean);
  if (later.length > 100) throw new Error("head と main が離れすぎている");
  if (later.length && git("rev-parse", `${later.at(-1)}^1`) !== bases[0]) throw new Error("分かれ目が、main の並びに無い");
  return [bases[0], ...later].map((main) => {
    try { return git("merge-tree", "--write-tree", main, head); }
    catch { throw new Error(`main ${main} と head を合わせられない`); }
  });
}

// 3 回まで取り直す。1 回 10 秒で切る
const getFrom = (api, token) => async (path) => {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(api + path, { signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" } });
      if (!r.ok) throw new Error(`${path.split("?")[0]} が ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i === 3) throw e;
      await new Promise((ok) => { setTimeout(ok, 2000 * i); });
    }
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  let plan = null;
  try { plan = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL("../test/render-scope.mjs", import.meta.url)), "--all", "--json"], { encoding: "utf8" })); }
  catch { /* 下で「計画を読めない」になる */ }
  const r = await findTestedRun({ get: getFrom(env.GITHUB_API_URL, env.GH_TOKEN),
    mergeTrees: (before, head) => mergeTreesIn(process.cwd(), before, head), repo: env.GITHUB_REPOSITORY, event: env.GITHUB_EVENT_NAME,
    ref: env.GITHUB_REF, sha: env.GITHUB_SHA, before: env.BEFORE, attempt: env.GITHUB_RUN_ATTEMPT, plan });
  console.log(r.ok
    ? `画面の検査は、同じ木で済んでいる: PR #${r.pr} ／ head ${r.head} ／ 木 ${r.tree} ／ 実行 ${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${r.runId}（全件 ${plan.length} 本）`
    : `画面の検査を飛ばせない: ${r.why}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `tested=${r.ok ? "yes" : "no"}\n`);
  if (!r.ok && process.argv.includes("--require")) process.exitCode = 1;
}
