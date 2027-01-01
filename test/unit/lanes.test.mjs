// 画面の検査を何本かに分けて流す仕組み。同じ物を外へ 2 回取りに行かない、1 本が途中で落ちてもほかが止まらない、流れなかった検査を通ったことにしない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createShelf } from "../render/shelf.mjs";
import { connectLane, createSharedShelf, mergeLanes, runLanes } from "../render/lanes.mjs";

const ticket = (lane, id = 1) => ({ lane, id }), GO = { mustFetch: true }, NOT_FOUND = { reply: { status: 404 } };
// 待っているか、もう返ったか
const isWaiting = async (promise) => await Promise.race([promise, new Promise((done) => setImmediate(done, "待ち"))]) === "待ち";

test("同じ物を同時に頼まれたら、1 本だけが取りに行く。取れなければ、控えずに、次の 1 本が行く", async () => {
  const shelf = createSharedShelf();
  assert.deepEqual(await shelf.ask("a", ticket(1)), GO);
  const second = shelf.ask("a", ticket(2)), third = shelf.ask("a", ticket(3));
  assert.equal(await isWaiting(second), true, "1 本目が取りに行っている間に、2 本目も行った");
  shelf.giveUp("a", ticket(1));
  assert.deepEqual(await second, GO);
  assert.equal(await isWaiting(third), true, "2 本目が取りに行っている間に、3 本目も行った");
  shelf.put("a", NOT_FOUND.reply);
  assert.deepEqual(await third, NOT_FOUND);
  assert.deepEqual(await shelf.ask("a", ticket(1, 2)), NOT_FOUND);
  assert.deepEqual(await shelf.ask("b", ticket(1, 3)), GO);
  shelf.giveUp("b", ticket(1, 3));
  assert.deepEqual(await shelf.ask("b", ticket(2, 2)), GO, "取れなかったことを控えている");
  assert.deepEqual(shelf.stats(), { kept: 1, shared: 2 });
});

test("取りに行った本が終わったら、待っていた本へ番を渡す。終わった本の待ちには渡さない", async () => {
  const shelf = createSharedShelf();
  await shelf.ask("a", ticket(1));
  let isDeadAnswered = false;
  shelf.ask("a", ticket(1, 2)).then(() => { isDeadAnswered = true; });
  const waiting = shelf.ask("a", ticket(2));
  shelf.dropLane(1);
  assert.equal(await isWaiting(waiting), false, "待っていた本が、止まったまま");
  assert.deepEqual(await waiting, GO);
  assert.equal(isDeadAnswered, false);
});

test("取りに行ったきり返らないときは、上限で次へ渡す。遅れて来た「取れなかった」は、いま行っている本の番を動かさない", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const shelf = createSharedShelf({ limit: 1000 });
  await shelf.ask("a", ticket(1));
  const second = shelf.ask("a", ticket(2)), third = shelf.ask("a", ticket(3));
  t.mock.timers.tick(999);
  assert.equal(await isWaiting(second), true);
  t.mock.timers.tick(1);
  assert.equal(await isWaiting(second), false, "上限を過ぎても、待ったまま");
  shelf.giveUp("a", ticket(1));
  assert.equal(await isWaiting(third), true, "古い知らせで、3 本目も取りに行った");
  shelf.put("a", NOT_FOUND.reply);
  assert.deepEqual(await third, NOT_FOUND);
});

// プロセスを立てずに、親と子をつなぐ。play は、子がすること（自分の番と、親へつながった口を受け取る）
const startFake = (play) => (file, args, { env }) => {
  const child = new EventEmitter(), channel = new EventEmitter();
  child.connected = true;
  child.send = (message) => { setImmediate(() => channel.emit("message", message)); };
  channel.send = (message, sent) => { setImmediate(() => { child.emit("message", message); sent?.(); }); };
  const end = (code) => { child.connected = false; child.emit("exit", code); setImmediate(() => child.emit("disconnect")); };
  setImmediate(() => play({ lane: Number(args.at(-1).slice(7).split("/")[0]), port: env.KONJAKU_RENDER_PORT, channel, end, child }));
  return child;
};
const result = (finished, more = {}) => ({ finished, failed: 0, retried: 0, failedReplies: 0, measured: [], real: 0, replayed: 0, kept: 0, ...more });

test("取りに行っている途中で 1 本が倒れても、待っていた本は自分で取りに行き、倒れた本の検査は落ちに数える", async () => {
  let fetchCount = 0, askFirst;
  const isFirstAsked = new Promise((done) => { askFirst = done; });
  const start = startFake(async ({ lane, channel, end }) => {
    const link = connectLane(channel);
    if (lane === 1) return link.fetch("same", () => { fetchCount++; askFirst(() => end(1)); return new Promise(() => {}); });
    const fall = await isFirstAsked;
    channel.send({ ask: "same", id: 99 }, () => setImmediate(fall));   // 2 本目が待ち始めてから、1 本目を倒す
    await new Promise((done) => channel.on("message", ({ id, mustFetch }) => { if (id === 99 && mustFetch) done(); }));
    fetchCount++;
    await link.report(result(["b"]));
    end(0);
  });
  const merged = mergeLanes(await runLanes({ file: "x", args: [], count: 2, port: 9000, start }), ["a", "b"]);
  assert.equal(fetchCount, 2);
  assert.equal(merged.failed, 2);
  assert.match(merged.problems.join(), /1 本目が、途中で終わった（終わりの番号 1）.*流れなかった検査が 1 件: a/);
});

test("立てられなかった 1 本も、待ち続けずに、落ちに数える", async () => {
  const start = startFake(({ child }) => child.emit("error", new Error("立たない")));
  assert.equal(mergeLanes(await runLanes({ file: "x", args: [], count: 1, port: 9000, start }), ["a"]).problems.length, 2);
});

test("結果をまとめる: 流れなかった検査、2 度流れた検査、終わりの番号だけが悪い本を、見逃さない", () => {
  const merge = (names, ...outcomes) => mergeLanes({ outcomes: outcomes.map((one, at) => ({ lane: at + 1, code: 0, ...one })), shelf: { kept: 3, shared: 4 } }, names);
  const good = merge(["a", "b"], { result: result(["a"], { real: 5, replayed: 1, measured: [1] }) }, { result: result(["b"], { real: 2, retried: 1, failedReplies: 2, measured: [2] }) });
  assert.deepEqual(good, { problems: [], failed: 0, retried: 1, failedReplies: 2, measured: [1, 2], stats: { real: 3, replayed: 5, kept: 3 } });
  assert.equal(merge(["a"], { code: 1, result: result(["a"], { failed: 1 }) }).failed, 1, "落ちた検査が、そのまま数えられていない");
  assert.equal(merge(["a", "b"], { result: result(["a"]) }, { result: result(["a"]) }).failed > 0, true);
  assert.equal(merge(["a"], { result: result(["a"]) }, { result: result(["a"]) }).failed > 0, true, "2 度流れたのに、言わない");
  assert.equal(merge(["a"], { code: 1, result: result(["a"]) }).failed > 0, true, "落ちは 0 でも、終わりの番号が 1");
  assert.equal(merge(["a"], { code: null, result: null }).failed > 0, true);
});

// ここだけは、本物のプロセスを立てる。控えの部品とつないで、中身が変わらずに届くことまで見る
test("本物のプロセスに分けても、外へは 1 回だけ。中身も、全部の本の結果も、そろって届く", async () => {
  const folder = mkdtempSync(join(tmpdir(), "konjaku-lanes-")), file = join(folder, "lane.mjs"), at = (path) => JSON.stringify(new URL(path, import.meta.url).href);
  writeFileSync(file, `
    import { createShelf } from ${at("../render/shelf.mjs")};
    import { connectLane } from ${at("../render/lanes.mjs")};
    const lane = process.argv.at(-1), shelf = createShelf(), link = connectLane(process);
    const read = () => shelf.get("same", () => link.fetch("same", async () => ({ status: 200, body: Buffer.from([0, 255, 10]) })));
    await read();
    const { body } = await read();
    await link.report({ finished: [lane], failed: 0, retried: 0, failedReplies: 0, measured: [{ port: process.env.KONJAKU_RENDER_PORT, isBuffer: Buffer.isBuffer(body), bytes: [...body], padding: "x".repeat(300000) }], ...shelf.stats() });
    process.exit(0);`);
  try {
    const merged = mergeLanes(await runLanes({ file, args: [], count: 3, port: 9000 }), ["--lane=1/3", "--lane=2/3", "--lane=3/3"]);
    assert.deepEqual([merged.problems, merged.failed], [[], 0]);
    assert.deepEqual(merged.stats, { real: 1, replayed: 5, kept: 1 });
    assert.deepEqual(merged.measured.map((one) => one.port), ["9000", "9002", "9004"], "配信の口を、ほかの本と分け合っている");
    assert.equal(merged.measured.every((one) => one.isBuffer && one.bytes.join() === "0,255,10"), true, "中身が変わった");
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("取りに行く所が投げたら、控えの部品にも親にも残らず、次に頼んだときは取り直す", async () => {
  const shelf = createShelf();
  let count = 0;
  const start = startFake(async ({ channel, end }) => {
    const link = connectLane(channel), read = (work) => shelf.get("a", () => link.fetch("a", work));
    await assert.rejects(read(async () => { count++; throw new Error("HTTP 500"); }), /HTTP 500/);
    assert.equal(await read(async () => { count++; return "取れた"; }), "取れた");
    await link.report(result(["a"]));
    end(0);
  });
  assert.equal(mergeLanes(await runLanes({ file: "x", args: [], count: 1, port: 9000, start }), ["a"]).failed, 0);
  assert.equal(count, 2);
});
