// 画面の検査の 1 件の上限。返らない検査が 1 つ在っても、名を言える所まで戻り、次の検査が流れること。作り物の検査で見る（ブラウザは立てない）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runLimited, within } from "../render-cases.mjs";

const never = () => new Promise(() => {});
const LIMITS = { limit: 60, shootLimit: 30, closeLimit: 30 };
// 作り物の検査を順に流し、起きたことを順に控える
const runAll = async (list) => {
  const log = [];
  for (const one of list) {
    const got = await runLimited({
      body: one.body,
      shoot: (result) => { log.push(`${one.name}: 撮る${result.late ? "（上限のあと）" : ""}`); return (one.shoot ?? (() => {}))(); },
      close: (result) => { log.push(`${one.name}: 閉じる${result.late ? "（上限のあと）" : ""}`); return (one.close ?? (() => {}))(); },
      ...LIMITS,
    });
    log.push(`${one.name}: ${got.late ? "終わらない" : "error" in got ? `落ちた ${got.error.message}` : `通った ${got.value}`}${got.isCloseStuck ? "・閉じない" : ""}`);
  }
  return log;
};

test("within: 済んだ物・投げた物・上限を過ぎた物を、見分けて返す", async () => {
  assert.deepEqual(await within(() => 3, 50), { value: 3 });
  assert.equal((await within(() => { throw new Error("投げた"); }, 50)).error.message, "投げた");
  assert.equal((await within(async () => { throw new Error("断った"); }, 50)).error.message, "断った");
  assert.deepEqual(await within(never, 20), { late: true });
});

test("within: 上限を過ぎたあとに仕事が投げても、だれも困らない", async () => {
  let fail;
  const stray = [];
  const listen = (error) => stray.push(error);
  process.on("unhandledRejection", listen);
  assert.deepEqual(await within(() => new Promise((_, no) => { fail = no; }), 20), { late: true });
  fail(new Error("あとから投げた"));
  await new Promise((done) => setTimeout(done, 20));
  process.off("unhandledRejection", listen);
  assert.equal(stray.length, 0);
});

test("ふつうの検査は、待たされない（上限の時計は、済んだら外す）", () => {
  // 上限の時計が残っていると、終わったあとも Node が終わらない。長い上限を置いて、すぐ終わることを見る
  const file = pathToFileURL(fileURLToPath(new URL("../render-cases.mjs", import.meta.url))).href;
  const started = Date.now();
  const got = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { runLimited } from ${JSON.stringify(file)}; const got = await runLimited({ body: () => "ok", shoot() {}, close() {}, limit: 600000, shootLimit: 600000, closeLimit: 600000 }); console.log(got.value);`],
  { encoding: "utf8", timeout: 20000 });
  assert.equal(got.stdout.trim(), "ok");
  assert.equal(got.status, 0);
  assert.equal(Date.now() - started < 10000, true);
});

test("返らない検査: 上限で戻り、絵を残して閉じ、次の検査が流れる", { timeout: 10000 }, async () => {
  assert.deepEqual(await runAll([{ name: "前", body: () => "a" }, { name: "返らない", body: never }, { name: "次", body: () => "b" }]), [
    "前: 閉じる", "前: 通った a",
    "返らない: 撮る（上限のあと）", "返らない: 閉じる（上限のあと）", "返らない: 終わらない",
    "次: 閉じる", "次: 通った b",
  ]);
});

test("画面の中で回り続ける検査: 絵を撮るのも返らないが、閉じる所まで進み、次の検査が流れる", { timeout: 10000 }, async () => {
  assert.deepEqual(await runAll([{ name: "回り続ける", body: never, shoot: never }, { name: "次", body: () => "b" }]), [
    "回り続ける: 撮る（上限のあと）", "回り続ける: 閉じる（上限のあと）", "回り続ける: 終わらない",
    "次: 閉じる", "次: 通った b",
  ]);
});

test("閉じない器: 閉じるのが返らないことを知らせて戻り、次の検査が流れる", { timeout: 10000 }, async () => {
  assert.deepEqual(await runAll([{ name: "閉じない", body: never, shoot: never, close: never }, { name: "次", body: () => "b" }]), [
    "閉じない: 撮る（上限のあと）", "閉じない: 閉じる（上限のあと）", "閉じない: 終わらない・閉じない",
    "次: 閉じる", "次: 通った b",
  ]);
  // 通った検査でも、閉じるのが返らなければ、そう知らせる
  const got = await runLimited({ body: () => "ok", shoot() {}, close: never, ...LIMITS });
  assert.equal(got.value, "ok");
  assert.equal(got.isCloseStuck, true);
});

test("落ちた検査: わけを持って戻り、絵を残す。閉じる所が投げたら、それも返す", { timeout: 10000 }, async () => {
  assert.deepEqual(await runAll([{ name: "落ちる", body: () => { throw new Error("字が違う"); } }]), ["落ちる: 撮る", "落ちる: 閉じる", "落ちる: 落ちた 字が違う"]);
  const got = await runLimited({ body: () => "ok", shoot() {}, close: () => { throw new Error("閉じられない"); }, ...LIMITS });
  assert.equal(got.closeError.message, "閉じられない");
  assert.equal(got.isCloseStuck, false);
});

test("返らない検査が在っても、上限の合計より長くは待たない", { timeout: 10000 }, async () => {
  const started = Date.now();
  await runAll([{ name: "閉じない", body: never, shoot: never, close: never }]);
  const took = Date.now() - started, most = LIMITS.limit + LIMITS.shootLimit + LIMITS.closeLimit;
  assert.equal(took >= most - 5 && took < most + 2000, true, `${took} ms`);
});

test("走者は、1 件を上限つきで流し、上限を過ぎたら名を言って落とす。ブラウザを開くのと閉じるのにも上限を置く", () => {
  const text = readFileSync(new URL("../render.mjs", import.meta.url), "utf8");
  assert.match(text, /const got = await runLimited\(\{ body, shoot, close, limit: CASE_LIMIT, shootLimit: SHOOT_LIMIT, closeLimit: CLOSE_LIMIT \}\);/);
  assert.match(text, /failed\+\+;\n\s*console\.log\(got\.late \? `[^`]*\$\{c\.name\}: \$\{CASE_LIMIT \/ 1000\} 秒たっても終わらない/, "上限を過ぎた検査を、落ちに数えていないか、名を言っていない");
  assert.match(text, /await within\(\(\) => browser\.newPage\(/);
  assert.match(text, /\(await within\(\(\) => browser\.close\(\), CLOSE_LIMIT\)\)\.late\) \{ failed\+\+;/);
  assert.equal(/await (?:page|browser|context)\.close\(\)/.test(text.replace(/const close = async[^\n]*\n/, "")), false, "上限なしで閉じるのを待つ所が在る");
});
