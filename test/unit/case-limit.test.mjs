// 画面の検査の 1 件の上限。返らない検査が 1 つ在っても、名を言える所まで戻り、次の検査が流れること。作り物の検査で見る（ブラウザは立てない）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { judgeEnd, judgeOpen, judgeRun, runLimited, within } from "../render-cases.mjs";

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
  assert.equal(got.isCloseFailed, true);
  assert.equal(got.isCloseStuck, false);
  // 何も持たずに投げても、投げたことは分かる
  assert.equal((await runLimited({ body: () => "ok", shoot() {}, close: () => Promise.reject(), ...LIMITS })).isCloseFailed, true);
  assert.equal((await runLimited({ body: () => "ok", shoot() {}, close() {}, ...LIMITS })).isCloseFailed, false);
});

test("返らない検査が在っても、上限の合計より長くは待たない", { timeout: 10000 }, async () => {
  const started = Date.now();
  await runAll([{ name: "閉じない", body: never, shoot: never, close: never }]);
  const took = Date.now() - started, most = LIMITS.limit + LIMITS.shootLimit + LIMITS.closeLimit;
  assert.equal(took >= most - 5 && took < most + 2000, true, `${took} ms`);
});

// ---- 結果から、通ったかを決める所 ----
const RULES = { limit: 120000, closeLimit: 15000 };
// 作り物の 1 件を流して、決めた結果を返す
const verdictOf = async (one, more = {}) => judgeRun(await runLimited({ body: one.body, shoot: one.shoot ?? (() => {}), close: one.close ?? (() => {}), ...LIMITS }), { ...RULES, ...more });

test("通るのは、中身が済み、閉じるのも済んだときだけ", { timeout: 10000 }, async () => {
  assert.deepEqual(await verdictOf({ body: () => "ok" }), { isPassed: true, isLate: false, reasons: [], needsNewBrowser: false, isRetry: false });
});

test("中身は通るが、閉じるのが返らない: 通ったことにせず、ブラウザを立て直す", { timeout: 10000 }, async () => {
  const verdict = await verdictOf({ body: () => "ok", close: never });
  assert.equal(verdict.isPassed, false);
  assert.deepEqual(verdict.reasons, ["中身は通ったが、画面を閉じるのが 15 秒たっても返らない（ブラウザを立て直して、次へ進む）"]);
  assert.equal(verdict.needsNewBrowser, true);
});

test("中身は通るが、閉じる所が投げる: 通ったことにせず、ブラウザを立て直す", { timeout: 10000 }, async () => {
  const verdict = await verdictOf({ body: () => "ok", close: () => { throw new Error("閉じられない\n2 行め"); } });
  assert.equal(verdict.isPassed, false);
  assert.deepEqual(verdict.reasons, ["中身は通ったが、画面を閉じる所が投げた: 閉じられない（ブラウザを立て直して、次へ進む）"]);
  assert.equal(verdict.needsNewBrowser, true);
  assert.equal((await verdictOf({ body: () => "ok", close: () => Promise.reject() })).isPassed, false, "何も持たずに投げた閉じ方を、通している");
});

test("中身が落ち、閉じる所も投げる: もとのわけを先に、両方言う", { timeout: 10000 }, async () => {
  const verdict = await verdictOf({ body: () => { throw new Error("字が違う"); }, close: () => { throw new Error("閉じられない"); } });
  assert.deepEqual(verdict.reasons, ["字が違う", "画面を閉じる所が投げた: 閉じられない（ブラウザを立て直して、次へ進む）"]);
  assert.equal(verdict.isLate, false);
});

test("中身が上限を過ぎる: 秒を言って落とす。閉じられれば、ブラウザはそのまま", { timeout: 10000 }, async () => {
  const verdict = await verdictOf({ body: never });
  assert.deepEqual(verdict, { isPassed: false, isLate: true, reasons: ["120 秒たっても終わらない（待ちが返らない。画面を閉じて、次へ進む）"], needsNewBrowser: false, isRetry: false });
  const both = await verdictOf({ body: never, close: never });
  assert.equal(both.reasons.length, 2);
  assert.equal(both.needsNewBrowser, true);
});

test("やり直すのは、やり直せる検査が、ふつうに落ちたときだけ", { timeout: 10000 }, async () => {
  const fails = () => { throw new Error("返事が来ない"); };
  assert.equal((await verdictOf({ body: fails }, { canRetry: true })).isRetry, true);
  assert.equal((await verdictOf({ body: fails })).isRetry, false);
  assert.equal((await verdictOf({ body: () => "ok" }, { canRetry: true })).isRetry, false, "通った物を、やり直す");
  assert.equal((await verdictOf({ body: never }, { canRetry: true })).isRetry, false, "上限を過ぎた物を、やり直す（待ちが倍になる）");
  assert.equal((await verdictOf({ body: fails, close: never }, { canRetry: true })).isRetry, false, "閉じられなかった落ちを、やり直しで消す");
});

test("画面を開けない: その 1 件のわけを返す。続けて開けなければ、走者を倒す", async () => {
  assert.deepEqual(judgeOpen({ value: {} }, { limit: 15000, failuresBefore: 3 }), { reason: null, shouldFall: false });
  assert.deepEqual(judgeOpen(await within(never, 20), { limit: 15000 }), { reason: "ブラウザが、15 秒たっても画面を開かない", shouldFall: false });
  assert.deepEqual(judgeOpen(await within(() => { throw new Error("落ちた"); }, 20), { limit: 15000 }), { reason: "ブラウザが画面を開く所で投げた: 落ちた", shouldFall: false });
  assert.equal(judgeOpen({ late: true }, { limit: 15000, failuresBefore: 1 }).shouldFall, true);
});

test("最後にブラウザを閉じる所: 返らなくても、投げても、落ち", async () => {
  assert.equal(judgeEnd(await within(() => {}, 20), { limit: 15000 }), null);
  assert.equal(judgeEnd(await within(never, 20), { limit: 15000 }), "ブラウザを閉じるのが 15 秒たっても返らない");
  assert.equal(judgeEnd(await within(() => { throw new Error("もう居ない"); }, 20), { limit: 15000 }), "ブラウザを閉じる所が投げた: もう居ない");
  assert.equal(judgeEnd(await within(() => Promise.reject(), 20), { limit: 15000 }) !== null, true);
});

test("走者は、上限つきで待った結果を、決める所に渡してから使う（自分で、済んだ分だけを見ない）", () => {
  const text = readFileSync(new URL("../render.mjs", import.meta.url), "utf8");
  // 上限つきで待つ所は、どれも、決める所を通るか、返りを見ないわけを書いてある
  const waits = text.split("\n").filter((line) => /\bwithin\(|\brunLimited\(/.test(line) && !/^import /.test(line));
  assert.equal(waits.length, 5, `上限つきで待つ所の数が替わった。受け方を見直す: ${waits.length}`);
  assert.match(text, /const first = await within\(\(\) => browser\.newPage\([\s\S]{0,300}?const start = judgeOpen\(first, \{ limit: CLOSE_LIMIT, failuresBefore: openFailures \}\);/);
  assert.match(text, /const got = await runLimited\(\{ body, shoot, close, limit: CASE_LIMIT, shootLimit: SHOOT_LIMIT, closeLimit: CLOSE_LIMIT \}\);\n[^\n]*\n\s*const verdict = judgeRun\(got, \{ limit: CASE_LIMIT, closeLimit: CLOSE_LIMIT, canRetry \}\);/);
  assert.match(text, /const ending = judgeEnd\(await within\(\(\) => browser\?\.close\(\), CLOSE_LIMIT\), \{ limit: CLOSE_LIMIT \}\);\n\s*if \(ending\) \{ failed\+\+;/);
  assert.match(text, /next = await within\(\(\) => chromium\.launch\(\), CLOSE_LIMIT\);\n\s*if \(!\("value" in next\)\) throw /);
  assert.match(text, /await within\(\(\) => stuck\.close\(\), CLOSE_LIMIT\);\s*\/\/ [^\n]*返りは見ない/);
  // 通ったと言うのは、決める所が通したときだけ。落ちは、名とわけを言って数える
  assert.match(text, /if \(verdict\.isRetry\) return true;\n\s*if \(verdict\.isPassed\) \{/);
  assert.match(text, /\} else \{\n\s*failed\+\+;\n\s*console\.log\(`[^`]*\$\{c\.name\}\$\{verdict\.isLate \? ": " : " — "\}\$\{verdict\.reasons\.join\(" ／ "\)\}`\);/);
  assert.equal(/got\.(?:late|error|closeError|isCloseStuck|isCloseFailed)\b/.test(text), false, "走者が、結果の中身を自分で見ている");
  assert.equal(/await (?:page|browser|context)\.close\(\)/.test(text.replace(/const close = async[^\n]*\n/, "")), false, "上限なしで閉じるのを待つ所が在る");
});

test("走者が検査を流す所から使う名は、流し始めるより前に置いてある", () => {
  // 流し始める行より後ろに let や const で置いた名を、検査を流す関数が使うと、最初の 1 件で走者が倒れる
  const lines = readFileSync(new URL("../render.mjs", import.meta.url), "utf8").split("\n");
  const start = lines.findIndex((line) => line.startsWith("for (const c of RUN)"));
  const laterNames = lines.slice(start).map((line) => /^(?:let|const) (\w+)/.exec(line)?.[1]).filter(Boolean);
  const bodies = [];
  lines.forEach((line, at) => { if (/^async function (?:runCase|renewBrowser)\(/.test(line)) bodies.push(lines.slice(at, lines.indexOf("}", at) + 1).join("\n")); });
  assert.equal(start > 0 && bodies.length === 2, true, "走者の形が替わって、この検査が何も見ていない");
  const used = laterNames.filter((name) => bodies.some((body) => new RegExp(`\\b${name}\\b`).test(body)));
  assert.deepEqual(used, []);
});
