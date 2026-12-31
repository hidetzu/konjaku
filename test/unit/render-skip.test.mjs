// main で画面の検査を飛ばしてよいか。そろっていれば飛ばし、条件を 1 つでも外すと、全部流す。返事は作り物で、外へは出ない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findTestedRun, mergeTreesIn } from "../../scripts/render-skip.mjs";

const id = (c) => c.repeat(40);
const REPO = "o/r", SHA = id("a"), BEFORE = id("b"), HEAD = id("c"), TREE = id("d");
const RUN = { id: 7, event: "pull_request", head_sha: HEAD, head_repository: { full_name: REPO }, run_attempt: 1, status: "completed", conclusion: "success" };
const job = (name, more) => ({ name, conclusion: "success", head_sha: HEAD, run_attempt: 1, ...more });

// 全部そろった形。cases はここから 1 つだけ崩す。本数は決め打ちしない
const world = (count = 2) => {
  const plan = Array.from({ length: count }, (_, i) => ({ name: `next/core ${i + 1}/${count}` }));
  return {
    input: { repo: REPO, event: "push", ref: "refs/heads/main", sha: SHA, before: BEFORE, attempt: "1", plan },
    commit: { sha: SHA, tree: { sha: TREE }, parents: [{ sha: BEFORE }] },
    pulls: [{ number: 5, merged_at: "2026-12-30", merge_commit_sha: SHA, base: { ref: "main", repo: { full_name: REPO } }, head: { sha: HEAD, repo: { full_name: REPO } } }],
    head: { tree: { sha: TREE } },
    compare: { merge_base_commit: { sha: BEFORE }, behind_by: 0 },
    events: [{ event: "merged" }, { event: "closed" }],
    runs: { total_count: 1, workflow_runs: [{ ...RUN }] },
    jobs: { total_count: count + 3, jobs: [job("静的と検索を呼ぶ", { conclusion: "skipped" }), ...["実描画の計画", "実描画", ...plan.map((p) => `実描画 ${p.name}`)].map((n) => job(n))] },
  };
};
const ask = (w) => findTestedRun({ ...w.input, mergeTrees: w.mergeTrees ?? (async () => []), get: async (path) => {
  const head = w.pulls?.[0]?.head?.sha ?? HEAD;
  const key = [["commit", `/git/commits/${w.input.sha}`], ["head", `/git/commits/${head}`], ["pulls", `/commits/${w.input.sha}/pulls`], ["compare", `/compare/${w.input.before}...${head}`],
    ["events", "/issues/5/events"], ["jobs", "/actions/runs/7/jobs"], ["runs", "/actions/workflows/check.yml/runs"]].find(([, p]) => path.startsWith(`/repos/${REPO}${p}`))?.[0];
  if (!key) throw new Error(`知らない道筋: ${path}`);
  if (w[key] instanceof Error) throw w[key];
  return w[key];
} });

test("画面の検査: 同じ木が、PR の全件の回で済んでいれば飛ばす（計画が何本でも）", async () => {
  for (const count of [1, 2, 4]) assert.deepEqual(await ask(world(count)), { ok: true, pr: 5, head: HEAD, tree: TREE, runId: 7 });
});

const change = (key, more) => (w) => { Object.assign(w[key], more); };
const run = (more) => (w) => { Object.assign(w.runs.workflow_runs[0], more); };
const oneJob = (name, more) => (w) => { Object.assign(w.jobs.jobs.find((j) => j.name === name), more); };
const setJobs = (f) => (w) => { w.jobs.jobs = f(w.jobs.jobs); w.jobs.total_count = w.jobs.jobs.length; };
const CASES = [
  ["定期の実行", change("input", { event: "schedule" }), /push でない/],
  ["手動の実行", change("input", { event: "workflow_dispatch" }), /push でない/],
  ["PR の実行", change("input", { event: "pull_request" }), /push でない/],
  ["main でない枝", change("input", { ref: "refs/heads/x" }), /push でない/],
  ["main の実行が取り直し", change("input", { attempt: "2" }), /取り直し/],
  ["前の commit が分からない", change("input", { before: "" }), /読めない/],
  ["計画を読めない", change("input", { plan: null }), /計画を読めない/],
  ["計画が空", change("input", { plan: [] }), /計画を読めない/],
  ["別の commit が返ってきた", change("commit", { sha: id("e") }), /commit を読めない/],
  ["続けて 2 つ入った", change("commit", { parents: [{ sha: id("e") }] }), /1 つでない/],
  ["merge commit で入った", change("commit", { parents: [{ sha: BEFORE }, { sha: HEAD }] }), /1 つでない/],
  ["PR を通らずに入った", (w) => { w.pulls = []; }, /1 つに決まらない/],
  ["別の commit で入った PR", (w) => { w.pulls[0].merge_commit_sha = id("e"); }, /1 つに決まらない/],
  ["fork の PR", (w) => { w.pulls[0].head.repo.full_name = "x/r"; }, /fork/],
  ["消された fork の PR", (w) => { w.pulls[0].head.repo = null; }, /fork/],
  ["木が違う", change("head", { tree: { sha: id("e") } }), /木が違う/],
  ["head が、入れる前の main を含まない", change("compare", { merge_base_commit: { sha: id("e") }, behind_by: 1 }), /main を含まない/],
  ["途中で向き先を替えた PR", (w) => { w.events.unshift({ event: "base_ref_changed" }); }, /向き先/],
  ["PR の記録が多くて読み切れない", (w) => { w.events = Array.from({ length: 100 }, () => ({ event: "labeled" })); }, /全部は読めない/],
  ["検査の実行が無い", (w) => { w.runs = { total_count: 0, workflow_runs: [] }; }, /1 つでない/],
  ["検査の実行が 2 つ", (w) => { w.runs = { total_count: 2, workflow_runs: [RUN, RUN] }; }, /1 つでない/],
  ["別の head の実行", run({ head_sha: id("e") }), /検査でない/],
  ["PR の検査が取り直し", run({ run_attempt: 2 }), /取り直し/],
  ["PR の検査が失敗", run({ conclusion: "failure" }), /成功していない/],
  ["PR の検査が途中", run({ status: "in_progress", conclusion: null }), /成功していない/],
  ["絞って流した回（画面の検査が 0 本）", setJobs((l) => l.filter((j) => !j.name.startsWith("実描画 "))), /全件でない/],
  ["計画より 1 本少ない", setJobs((l) => l.slice(0, -1)), /全件でない/],
  ["計画より 1 本多い", setJobs((l) => [...l, job("実描画 next/more")]), /全件でない/],
  ["同じ本を 2 度流して、別の本が無い", oneJob("実描画 next/core 2/2", { name: "実描画 next/core 1/2" }), /全件でない/],
  ["画面の検査の 1 本が失敗", oneJob("実描画 next/core 2/2", { conclusion: "failure" }), /成功していない/],
  ["画面の検査の 1 本が飛ばされた", oneJob("実描画 next/core 2/2", { conclusion: "skipped" }), /成功していない/],
  ["「実描画」が無い", setJobs((l) => l.filter((j) => j.name !== "実描画")), /成功していない/],
  ["「実描画」が失敗", oneJob("実描画", { conclusion: "failure" }), /成功していない/],
  ["ジョブを全部は読めない", change("jobs", { total_count: 101 }), /全部は読めない/],
];
for (const [name, breakIt, why] of CASES) test(`画面の検査: 飛ばさない — ${name}`, async () => {
  const w = world(); breakIt(w);
  const r = await ask(w);
  assert.equal(r.ok, false); assert.match(r.why, why);
});

test("画面の検査: 飛ばさない — どの問い合わせが落ちても、返事が空でも", async () => {
  for (const key of ["commit", "pulls", "head", "compare", "events", "runs", "jobs"])
    for (const reply of [new Error("503"), null, {}, []]) {
      const r = await ask({ ...world(), [key]: reply });
      assert.equal(r.ok, false, `${key} が ${reply instanceof Error ? "落ちた" : JSON.stringify(reply)}`);
    }
});

// ── 続けて入れた 2 本目 ── head は、入れる前の main を含まない。木を合わせ直して確かめる

const stacked = (more) => {
  const w = world();
  change("compare", { merge_base_commit: { sha: id("e") }, behind_by: 1 })(w);
  return Object.assign(w, { mergeTrees: async () => [TREE, TREE] }, more);
};

test("画面の検査: ありえる main のどれと合わせても入った木になるなら、飛ばす", async () => {
  assert.equal((await ask(stacked())).ok, true);
});

for (const [name, mergeTrees, why] of [
  ["1 つだけ違う木になる", async () => [TREE, id("e"), TREE], /main を含まない/],
  ["合わせた木が 1 つも無い", async () => [], /main を含まない/],
  ["木を合わせられない", async () => { throw new Error("main と head を合わせられない"); }, /合わせられない/],
]) test(`画面の検査: 飛ばさない — ${name}`, async () => {
  const r = await ask(stacked({ mergeTrees }));
  assert.equal(r.ok, false); assert.match(r.why, why);
});

test("画面の検査: 続けて入れた 2 本目でも、ほかの条件はどれも外さない", async () => {
  for (const [name, breakIt, why] of CASES.filter(([n]) => !n.startsWith("head が、"))) {
    const w = stacked(); breakIt(w);
    const r = await ask(w);
    assert.equal(r.ok, false, name); assert.match(r.why, why, name);
  }
});

const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "render-skip-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
// 本物の git の置き場を 1 つ作る。commit(中身, …親) は、作業の木を通らない
const place = (t) => {
  const dir = folder(t), who = { NAME: "t", EMAIL: "t@example.com" };
  let count = 0;   // 中身と親が同じでも、別の commit にする
  const env = { ...process.env, ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((r) => Object.entries(who).map(([k, v]) => [`GIT_${r}_${k}`, v]))) };
  const git = (args, input) => execFileSync("git", args, { cwd: dir, input, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], env }).trim();
  git(["init", "-q", "-b", "main"]);
  const commit = (files, ...parents) => {
    const list = Object.entries(files).map(([name, text]) => `100644 blob ${git(["hash-object", "-w", "--stdin"], text)}\t${name}\n`).join("");
    return git(["commit-tree", git(["mktree"], list), ...parents.flatMap((p) => ["-p", p]), "-m", `${++count}`]);
  };
  return { dir, git, commit, tree: (c) => git(["rev-parse", `${c}^{tree}`]) };
};
const again = (dir, before, head) => mergeTreesIn(dir, before, head, { tries: 1, wait: 0 });
// 入れる前の main・PR の head・入った commit から、GitHub の返事を作って聞く
const enter = (p, before, head, sha) => {
  const w = stacked({ mergeTrees: (b, h) => again(p.dir, b, h) });
  Object.assign(w.input, { sha, before });
  w.commit = { sha, tree: { sha: p.tree(sha) }, parents: [{ sha: before }] };
  w.pulls[0].merge_commit_sha = sha; w.pulls[0].head.sha = head;
  w.head.tree.sha = p.tree(head);
  for (const x of [...w.runs.workflow_runs, ...w.jobs.jobs]) x.head_sha = head;
  return ask(w);
};
const BASE = { "a.js": "export const f = 1;\n", "b.js": "import a\n" };
const RENAMED = { ...BASE, "a.js": "export const g = 1;\n" };

test("画面の検査: 1 本目に積んだ 2 本目は、main でもう一度流さない", async (t) => {
  const p = place(t), base = p.commit(BASE), two = { ...RENAMED, "b.js": "import a; g()\n" };
  const head = p.commit(two, p.commit(RENAMED, base)), main1 = p.commit(RENAMED, base);
  const r = await enter(p, main1, head, p.commit(two, main1));
  assert.equal(r.ok, true, r.why);
});

test("画面の検査: 別々に作った 2 本は、別々には通っても、重ねた形を必ず流す", async (t) => {
  // 1 本目が名を替え、2 本目が古い名を使う。どちらも、1 本だけなら動く
  const p = place(t), base = p.commit(BASE), use = "import a; f()\n";
  const head = p.commit({ ...BASE, "b.js": use }, base), main1 = p.commit(RENAMED, base);
  assert.equal((await enter(p, main1, head, p.commit({ ...RENAMED, "b.js": use }, main1))).ok, false);
  assert.equal(new Set(await again(p.dir, main1, head)).size, 2);
});

test("画面の検査: head の木が入った木と同じでも、途中の main と合わせると違う木になるなら流す", async (t) => {
  const p = place(t), base = p.commit(BASE), two = { ...BASE, "b.js": "import a; f()\n" };
  const head = p.commit(two, base), back = p.commit(BASE, p.commit(RENAMED, base)), sha = p.commit(two, back);
  assert.equal(p.tree(head), p.tree(sha));
  const r = await enter(p, back, head, sha);
  assert.equal(r.ok, false); assert.match(r.why, /main を含まない/);
});

test("画面の検査: 木を合わせ直せないときは流す（ぶつかる・head が無い・分かれ目が無い・前の commit が無い）", async (t) => {
  const p = place(t), base = p.commit(BASE), two = { ...BASE, "b.js": "two\n" };
  const main1 = p.commit({ ...BASE, "b.js": "one\n" }, base), head = p.commit(two, base);
  const r = await enter(p, main1, head, p.commit(two, main1));
  assert.equal(r.ok, false); assert.match(r.why, /合わせられない/);
  await assert.rejects(again(p.dir, main1, id("f")), /head を取れない/);
  await assert.rejects(again(p.dir, main1, p.commit(BASE)));
  // 分かれ目が 2 つ在るときと、main の並びの外に在るとき
  const x = p.commit(RENAMED, base), y = p.commit(two, base), both = { ...RENAMED, "b.js": "two\n" };
  await assert.rejects(again(p.dir, p.commit(both, x, y), p.commit(both, y, x)), /1 つでない/);
  await assert.rejects(again(p.dir, p.commit(both, x, y), p.commit(two, y)), /並びに無い/);
  // 浅い写しでは、分かれ目をまちがえる
  p.git(["update-ref", "refs/heads/main", main1]);
  const shallow = folder(t);
  execFileSync("git", ["clone", "-q", "--depth=1", `file://${p.dir}`, shallow], { stdio: "ignore" });
  await assert.rejects(again(shallow, main1, main1), /全部は無い/);
});

test("画面の検査: 枝が消えていても、PR の head を取りに行って確かめる", async (t) => {
  const p = place(t), base = p.commit(BASE), main1 = p.commit(RENAMED, base), copy = folder(t);
  p.git(["update-ref", "refs/heads/main", main1]);
  execFileSync("git", ["clone", "-q", `file://${p.dir}`, copy], { stdio: "ignore" });
  const head = p.commit({ ...RENAMED, "b.js": "import a; g()\n" }, p.commit(RENAMED, base));
  p.git(["update-ref", "refs/pull/2/head", head]); p.git(["config", "uploadpack.allowReachableSHA1InWant", "true"]);
  assert.deepEqual(await again(copy, main1, head), [p.tree(head), p.tree(head)]);
});
