// 画面の検査が、手元で何気なく打った 1 回で、本物へ頼みに行かないこと。
//   走者を本当に呼ぶ所は、守りが外れても何も流れないように、どの検査にも当てはまらない名で選ぶ。
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { whyNotRun } from "../render-cases.mjs";

const RUNNER = fileURLToPath(new URL("../render.mjs", import.meta.url)), NO_CASE = "--only=どの検査の名でもない字";
// 走者より先に読ませる。子（サーバとブラウザ）を起こすか、外へつなごうとしたら、言って倒れる
const WATCH = `data:text/javascript,${encodeURIComponent(`import child from "node:child_process"; import net from "node:net"; import { syncBuiltinESMExports } from "node:module";
const stop = (what) => () => { console.log("動いた: " + what); process.exit(3); };
for (const name of ["spawn", "fork", "exec", "execFile"]) child[name] = stop(name);
net.Socket.prototype.connect = stop("connect"); syncBuiltinESMExports();`)}`;
const run = (args) => {
  const env = { ...process.env };
  delete env.CI; delete env.KONJAKU_SHELF_ONLY;   // どちらの印も無い環境
  const { status, stdout } = spawnSync(process.execPath, ["--import", WATCH, RUNNER, ...args], { encoding: "utf8", env, timeout: 30000 });
  return { status, said: stdout };
};

test("CI の印も控えの指定も無ければ、サーバもブラウザも起こさずに、わけを言って 1 で終わる", () => {
  for (const args of [[NO_CASE], [NO_CASE, "--stop"], [NO_CASE, "--lanes=4"]]) {
    const { status, said } = run(args);
    assert.equal(status, 1, said);
    assert.match(said, /流していない。.*KONJAKU_SHELF_ONLY=1.*--live/, args.join(" "));
    assert.doesNotMatch(said, /動いた/);
  }
});

test("数えるだけなら、どこでも数える", () => {
  const { status, said } = run(["--count"]);
  assert.equal(status, 0, said);
  assert.match(said, / [1-9]\d*\n$/);
});

test("CI・控えの指定・--live のどれか 1 つが在れば、止めない", () => {
  assert.notEqual(whyNotRun([], {}), null);
  assert.notEqual(whyNotRun(["--only=字", "--stop"], { KONJAKU_SHELF: "置き場" }), null, "置き場だけでは、無い物を外へ取りに行く");
  for (const [args, env] of [[[], { CI: "true" }], [[], { KONJAKU_SHELF_ONLY: "1" }], [["--live"], {}], [["--count"], {}]]) assert.equal(whyNotRun(args, env), null, JSON.stringify([args, env]));
});
