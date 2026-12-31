// 画面の検査の走者が、途中で倒れたときに、通ったことにしないこと。終わりの番号を、本物の Node で見る（ブラウザは立てない）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const GUARD = pathToFileURL(fileURLToPath(new URL("../render-cases.mjs", import.meta.url))).href;
// 走者に見立てた小さな台本を流し、終わりの番号と、言ったことを返す
const end = (body) => {
  const got = spawnSync(process.execPath, ["--input-type=module", "-e", `import { guardRun } from ${JSON.stringify(GUARD)};\nconst guard = guardRun();\n${body}`], { encoding: "utf8", timeout: 20000 });
  return { status: got.status, said: got.stdout };
};
const tick = "await new Promise((done) => setTimeout(done, 20));";

test("最後まで着いたときだけ、終わりの番号が 0", () => {
  assert.equal(end("guard.stopCollecting(); guard.arrive();").status, 0);
  assert.equal(end("guard.stopCollecting();").status, 1, "着いたと言わずに終わったのに 0");
});

test("集めている間に、待たれていない所で投げられても、止まらずに受け取る", () => {
  const got = end(`setTimeout(() => { throw new Error("仕掛けが投げた"); }, 0); Promise.reject(new Error("仕掛けが断った")); ${tick}
    console.log(JSON.stringify(guard.take())); console.log(guard.take().length); guard.stopCollecting(); guard.arrive();`);
  assert.equal(got.status, 0);
  const [first, second] = got.said.trim().split("\n");
  assert.deepEqual(JSON.parse(first).sort(), ["仕掛けが投げた", "仕掛けが断った"].sort());
  assert.equal(second, "0", "取り出した物が、次にも残っている");
});

test("集めている間に、走者そのものが倒れたら、0 で終わらない", () => {
  // 最上位で投げた物は、受け取る口に入る。受け取っただけでは、通ったことにならない
  assert.equal(end('throw new Error("走者が倒れた");').status, 1);
  assert.equal(end('await Promise.reject(new Error("走者が倒れた"));').status, 1);
});

test("集めるのをやめたあとに投げられたら、倒れたと言って、すぐ 1 で終わる", () => {
  for (const body of ['guard.stopCollecting(); throw new Error("書き出せない");', 'guard.stopCollecting(); await Promise.reject(new Error("書き出せない"));',
    `guard.stopCollecting(); setTimeout(() => { throw new Error("書き出せない"); }, 0); ${tick} guard.arrive();`]) {
    const got = end(body);
    assert.equal(got.status, 1, body);
    assert.match(got.said, /走者が倒れた.*書き出せない/);
  }
  const fell = end('guard.fall(new Error("画面を開けない")); console.log("先へ進んだ"); guard.arrive();');
  assert.equal(fell.status, 1);
  assert.doesNotMatch(fell.said, /先へ進んだ/);
});

test("走者は、検査を流す前から見張り、いちばん最後に、着いたと言う", () => {
  const text = readFileSync(new URL("../render.mjs", import.meta.url), "utf8");
  const at = (mark) => text.indexOf(mark);
  assert.equal(at("const guard = guardRun();") > 0 && at("const guard = guardRun();") < at("for (const c of RUN)"), true, "検査を流す前に、見張りを立てていない");
  assert.equal(text.trimEnd().endsWith("guard.arrive();"), true, "着いたと言うのが、いちばん最後でない");
  assert.equal(text.split("guard.arrive()").length, 2, "着いたと言う所が、1 つでない");
  assert.equal(/process\.exitCode\s*=/.test(text), false, "走者が、終わりの番号を自分で替えている");
});
