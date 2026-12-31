// 期限の切れた共有データを、1 時間ごとに消す（server/worker.js の scheduled → server/handoff.js の cleanUpExpired）。
//
// 相手は、手元のメモリに作った本物の SQLite。表は migrations/ の SQL で作る。外へは出ない。
//   D1 そのものではないので、本番で動くことまでは言えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../../server/worker.js";
import { cleanUpExpired, postHandoff, getHandoff, hashCode, DEFAULTS, CLEANUP_ROUNDS } from "../../server/handoff.js";

const NOW = 1_800_000_000_000;
const migration = (name) => readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

// D1 と同じ呼び方の器。breakOn に当たる文は落とす（回数を渡すと、その回から）
const openDatabase = () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migration("0002_handoff.sql"));
  sqlite.exec(migration("0003_events.sql"));
  sqlite.exec("INSERT INTO events_simple (created_at, event_type) VALUES ('2020-01-01', 'page_load'), ('2020-01-02', 'shared')");
  const statements = [];
  const db = {
    statements, breakOn: null, breakFrom: 1,
    prepare: (sql) => ({ bind: (...values) => {
      const send = (method) => {
        statements.push(sql);
        if (db.breakOn?.test(sql) && statements.filter((x) => db.breakOn.test(x)).length >= db.breakFrom)
          throw new Error("D1_ERROR: SECRET-DETAIL");
        return sqlite.prepare(sql)[method](...values);
      };
      return {
        run: async () => ({ success: true, meta: { changes: Number(send("run").changes) } }),
        first: async () => send("get") ?? null,
      };
    } }),
  };
  const count = (table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  return {
    db, sqlite,
    counts: () => [count("handoff"), count("handoff_attempt")],
    events: () => count("events_simple"),
    add: (table, rows, expiresAt, name = "row") => {
      const insert = sqlite.prepare(table === "handoff"
        ? "INSERT INTO handoff (code_hash, payload, created_at, expires_at) VALUES (?1, 'SECRET-PAYLOAD', 0, ?2)"
        : "INSERT INTO handoff_attempt (bucket, tries, expires_at) VALUES (?1, 1, ?2)");
      for (let i = 0; i < rows; i++) insert.run(`${name}-${expiresAt}-${i}`, expiresAt);
    },
  };
};
const TABLES = ["handoff", "handoff_attempt"];
const LIMIT = DEFAULTS.cleanupRows * CLEANUP_ROUNDS;

// 走っているあいだに console へ出た字を集める
const captureLogs = async (work) => {
  const lines = [], names = ["log", "error", "warn", "info", "debug"], original = names.map((name) => console[name]);
  for (const name of names) console[name] = (...values) => lines.push(values.join(" "));
  try { await work(); } finally { names.forEach((name, i) => { console[name] = original[i]; }); }
  return lines;
};

test("期限の前は残り、ちょうどと、過ぎた行は消える（2 つの表とも）", async () => {
  const box = openDatabase();
  for (const table of TABLES) for (const expiresAt of [NOW - 1, NOW, NOW + 1]) box.add(table, 1, expiresAt);
  assert.deepEqual(await captureLogs(() => cleanUpExpired({ DB: box.db }, NOW)), []);
  assert.deepEqual(box.counts(), [1, 1]);
  for (const table of TABLES) assert.equal(box.sqlite.prepare(`SELECT expires_at AS t FROM ${table}`).get().t, NOW + 1);
  assert.equal(box.events(), 2, "計測の表が減った");
});

test("ちょうど期限の合言葉は、取り出す側も「切れた」と答える（消す側と同じ境）", async () => {
  const box = openDatabase();
  box.sqlite.prepare("INSERT INTO handoff VALUES (?1, 'x', 0, ?2)").run(await hashCode("ABCDEFGH"), NOW);
  const ask = (now) => getHandoff(new Request("https://example.invalid/"), { DB: box.db }, "ABCDEFGH", now);
  assert.equal((await ask(NOW - 1)).status, 200);
  assert.equal((await ask(NOW)).status, 410);
});

test("50 行より多くても、1 回で消し切る", async () => {
  for (const rows of [49, 50, 51, 137]) {
    const box = openDatabase();
    for (const table of TABLES) { box.add(table, rows, NOW - 1); box.add(table, 3, NOW + 1); }
    await cleanUpExpired({ DB: box.db }, NOW);
    assert.deepEqual(box.counts(), [3, 3], `${rows} 行`);
  }
});

test("上限に着いたら止まり、残りは次の回が消す", async () => {
  const box = openDatabase();
  for (const table of TABLES) box.add(table, LIMIT + 7, NOW - 1);
  await cleanUpExpired({ DB: box.db }, NOW);
  assert.deepEqual(box.counts(), [7, 7]);
  assert.ok(box.db.statements.length <= 50, `1 回の起動で ${box.db.statements.length} 文（無料プランは 50 まで）`);
  await cleanUpExpired({ DB: box.db }, NOW);
  assert.deepEqual(box.counts(), [0, 0]);
  assert.equal(box.events(), 2, "計測の表が減った");
});

test("途中で落ちても、消えた分は消えたまま、次の回で続きから", async () => {
  const box = openDatabase();
  for (const table of TABLES) box.add(table, 120, NOW - 1);
  box.db.breakOn = /FROM handoff /; box.db.breakFrom = 2;
  await captureLogs(() => cleanUpExpired({ DB: box.db }, NOW));
  assert.deepEqual(box.counts(), [70, 0], "1 文ぶん消え、もう片方の表は消し切る");
  box.db.breakOn = null;
  await cleanUpExpired({ DB: box.db }, NOW);
  assert.deepEqual(box.counts(), [0, 0]);
});

test("DB が落ちたら、失敗したことだけを 1 行書く。行数も中身も書かない", async () => {
  const box = openDatabase();
  for (const table of TABLES) box.add(table, 3, NOW - 1);
  box.db.breakOn = /DELETE/;
  assert.deepEqual(await captureLogs(() => cleanUpExpired({ DB: box.db }, NOW)), ['{"handoffCleanup":"failed"}']);
  assert.deepEqual(box.counts(), [3, 3]);
  assert.deepEqual(await captureLogs(() => cleanUpExpired({}, NOW)), ['{"handoffCleanup":"failed"}'], "DB が無いとき");
});

test("server/worker.js の scheduled が、いまの時刻で消す", async () => {
  const box = openDatabase();
  for (const table of TABLES) { box.add(table, 1, Date.now() - 1000); box.add(table, 1, Date.now() + 600_000); }
  await worker.scheduled({ cron: "0 * * * *", scheduledTime: 0 }, { DB: box.db });
  assert.deepEqual(box.counts(), [1, 1]);
});

test("cron は 1 時間に 1 回", () => {
  const config = JSON.parse(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")
    .replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));
  assert.deepEqual(config.triggers?.crons, ["0 * * * *"]);
});

test("共有したついでにも、50 行まで消す", async () => {
  const box = openDatabase();
  for (const table of TABLES) box.add(table, 60, NOW - 1);
  const ask = () => postHandoff(new Request("https://example.invalid/", { method: "POST", body: '{"payload":"x"}' }), { DB: box.db }, NOW);
  assert.equal((await ask()).status, 200);
  assert.deepEqual(box.counts(), [11, 10], "10 行ずつ残り、いま共有した 1 行が増える");
  box.db.breakOn = /DELETE/;
  assert.equal((await ask()).status, 200, "掃除が落ちても、合言葉は出せる");
});
