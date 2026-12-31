// 13 か月より古い計測の記録を、1 時間ごとに消す（server/worker.js の scheduled → server/events.js の deleteOldEvents）。
//
// 消した行は戻せないので、境の日を手で書いて確かめる。式から作ると、式の間違いに気づけない。
// 相手は、手元のメモリに作った本物の SQLite。D1 そのものではないので、本番で動くことまでは言えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../../server/worker.js";
import { monthsBefore } from "../../public/domain/record-date.js";
import { deleteOldEvents, EVENTS_DELETE_ROWS } from "../../server/events.js";

const jst = (text) => Date.parse(`${text}+09:00`);
const migration = (name) => readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

// D1 と同じ呼び方の器。breakOn に当たる文は落とす
const openDatabase = (days = []) => {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of ["0002_handoff.sql", "0003_events.sql"]) sqlite.exec(migration(name));
  const statements = [];
  const db = { breakOn: null, prepare: (sql) => ({ bind: (...values) => ({ run: async () => {
    statements.push({ sql, values });
    if (db.breakOn?.test(sql)) throw new Error("D1_ERROR: SECRET-DETAIL");
    return { success: true, meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } };
  } }) }) };
  const add = (day, rows = 1) => {
    const insert = sqlite.prepare("INSERT INTO events_simple (created_at, session_id, event_type) VALUES (?1, 'SECRET-SESSION', 'page_load')");
    for (let i = 0; i < rows; i++) insert.run(day);
  };
  days.forEach((day) => add(day));
  return { db, sqlite, statements, add,
    days: () => sqlite.prepare("SELECT created_at AS day FROM events_simple ORDER BY created_at, id").all().map((row) => row.day),
    count: (table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n };
};

const captureLogs = async (work) => {
  const lines = [], names = ["log", "error", "warn", "info", "debug"], original = names.map((name) => console[name]);
  for (const name of names) console[name] = (...values) => lines.push(values.join(" "));
  try { await work(); } finally { names.forEach((name, i) => { console[name] = original[i]; }); }
  return lines;
};

// いまの時刻（日本時間）、消える最後の日、残る最初の日
const BORDERS = [
  ["ふつうの日", "2028-06-15T12:00:00", "2027-05-14", "2027-05-15"],
  ["日本時間の 0 時の直前", "2028-06-14T23:59:59.999", "2027-05-13", "2027-05-14"],
  ["日本時間の 0 時ちょうど", "2028-06-15T00:00:00", "2027-05-14", "2027-05-15"],
  ["朝 9 時の直前（UTC では前の日）", "2028-06-15T08:59:59.999", "2027-05-14", "2027-05-15"],
  ["1 月（2 年前の 12 月になる）", "2028-01-10T12:00:00", "2026-12-09", "2026-12-10"],
  ["年が替わる直前", "2027-12-31T23:59:59.999", "2026-11-29", "2026-11-30"],
  ["年が替わったとき", "2028-01-01T00:00:00", "2026-11-30", "2026-12-01"],
  ["同じ日が無い月（31 日 → 30 日まで）", "2028-07-31T12:00:00", "2027-06-29", "2027-06-30"],
  ["同じ日が無い 2 月（29 日 → 28 日まで）", "2028-03-29T12:00:00", "2027-02-27", "2027-02-28"],
  ["同じ日が無い 2 月（31 日 → 28 日まで）", "2028-03-31T12:00:00", "2027-02-27", "2027-02-28"],
  ["2 月の次の日", "2028-04-01T00:00:00", "2027-02-28", "2027-03-01"],
  ["うるう年の 2 月へ戻る（31 日 → 29 日まで）", "2029-03-31T12:00:00", "2028-02-28", "2028-02-29"],
  ["うるう年の 2 月 29 日から", "2028-02-29T12:00:00", "2027-01-28", "2027-01-29"],
];

test("13 か月前より前の日だけが消え、ちょうど 13 か月前の日は残る", async () => {
  for (const [name, now, lastDeleted, firstKept] of BORDERS) {
    const box = openDatabase(["2020-01-01", lastDeleted, firstKept, now.slice(0, 10)]);
    assert.deepEqual(await captureLogs(() => deleteOldEvents({ DB: box.db }, jst(now))), []);
    assert.deepEqual(box.days(), [firstKept, now.slice(0, 10)], name);
  }
});

test("境の日は、日が進んでも前へ戻らず、いつも 13 か月以上前", () => {
  let previous = "";
  for (let now = jst("2026-12-31T12:00:00"); now < jst("2033-01-01T00:00:00"); now += 86400e3) {
    const border = monthsBefore(13, now), today = new Date(now + 9 * 3600e3);
    assert.ok(border >= previous, `${border} が ${previous} より前`);
    const [year, month, day] = border.split("-").map(Number);
    assert.equal((today.getUTCFullYear() - year) * 12 + today.getUTCMonth() + 1 - month, 13, border);
    assert.ok(day <= today.getUTCDate(), `${border} は 13 か月たっていない`);
    previous = border;
  }
});

const NOW = jst("2028-06-15T12:00:00"), OLD = "2027-05-14", KEPT = "2027-05-15";

test("空の表でも、消す行が無くても、落ちない", async () => {
  for (const days of [[], [KEPT]]) {
    const box = openDatabase(days);
    assert.deepEqual(await captureLogs(() => deleteOldEvents({ DB: box.db }, NOW)), []);
    assert.deepEqual(box.days(), days);
  }
});

test("1 回に消すのは上限の行まで。古い日から消し、残りは次の回が消す", async () => {
  const box = openDatabase([KEPT]);
  box.add(OLD, 7);
  box.add("2027-01-01", EVENTS_DELETE_ROWS);   // あとから入れても、古い日が先に消える
  await deleteOldEvents({ DB: box.db }, NOW);
  assert.deepEqual(box.days(), [...Array(7).fill(OLD), KEPT]);
  await deleteOldEvents({ DB: box.db }, NOW);
  assert.deepEqual(box.days(), [KEPT]);
  assert.ok(EVENTS_DELETE_ROWS * 24 * 5 < 100_000, "1 日じゅう消すと、無料枠の書き込みを使い切る");
});

test("消す行は、日付の索引で探す（表を頭から読まない）", async () => {
  const box = openDatabase();
  await deleteOldEvents({ DB: box.db }, NOW);
  const [{ sql, values }] = box.statements;
  const plan = box.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map((row) => row.detail);
  assert.ok(plan.some((line) => /USING (COVERING )?INDEX idx_events_day \(created_at<\?\)/.test(line)), plan.join(" / "));
  assert.ok(!plan.some((line) => /^SCAN events_simple|TEMP B-TREE/.test(line)), plan.join(" / "));
});

// scheduled は、いまの時刻を自分で読む。時計だけ替えて動かす
const runScheduled = async (box) => {
  const original = Date.now;
  Date.now = () => NOW;
  try { return await captureLogs(() => worker.scheduled({ cron: "0 * * * *", scheduledTime: 0 }, { DB: box.db })); }
  finally { Date.now = original; }
};
const openBoth = () => {
  const box = openDatabase([OLD, KEPT]);
  for (const expiresAt of [NOW - 1, NOW + 1]) {
    box.sqlite.prepare("INSERT INTO handoff VALUES (?1, 'SECRET-PAYLOAD', 0, ?2)").run(`h${expiresAt}`, expiresAt);
    box.sqlite.prepare("INSERT INTO handoff_attempt VALUES (?1, 1, ?2)").run(`a${expiresAt}`, expiresAt);
  }
  return { ...box, counts: () => ["handoff", "handoff_attempt", "events_simple"].map(box.count) };
};

test("計測の掃除は、共有の表に触らない", async () => {
  const box = openBoth();
  await deleteOldEvents({ DB: box.db }, NOW);
  assert.deepEqual(box.counts(), [2, 2, 1]);
});

test("server/worker.js の scheduled が、共有データと計測の両方を消す", async () => {
  const box = openBoth();
  assert.deepEqual(await runScheduled(box), []);
  assert.deepEqual(box.counts(), [1, 1, 1]);
  assert.deepEqual(box.days(), [KEPT]);
});

test("片方が落ちても、もう片方は消す。記録に書くのは、失敗したことだけ", async () => {
  const events = openBoth();
  events.db.breakOn = /events_simple/;
  assert.deepEqual(await runScheduled(events), ['{"eventsCleanup":"failed"}']);
  assert.deepEqual(events.counts(), [1, 1, 2]);

  const handoff = openBoth();
  handoff.db.breakOn = /handoff/;
  assert.deepEqual(await runScheduled(handoff), ['{"handoffCleanup":"failed"}']);
  assert.deepEqual(handoff.counts(), [2, 2, 1]);

  assert.deepEqual(await captureLogs(() => deleteOldEvents({}, NOW)), ['{"eventsCleanup":"failed"}'], "DB が無いとき");
});

test("時刻が壊れていたら、1 行も消さない", async () => {
  const box = openDatabase([OLD, KEPT]);
  assert.deepEqual(await captureLogs(() => deleteOldEvents({ DB: box.db }, NaN)), ['{"eventsCleanup":"failed"}']);
  assert.equal(box.count("events_simple"), 2);
});

test("共有データの掃除がいちばん多く動いても、1 回の起動の文は 50 まで", async () => {
  const box = openBoth();
  const insert = [box.sqlite.prepare("INSERT INTO handoff VALUES (?1, 'x', 0, 1)"), box.sqlite.prepare("INSERT INTO handoff_attempt VALUES (?1, 1, 1)")];
  for (const statement of insert) for (let i = 0; i < 1100; i++) statement.run(`many-${i}`);
  await runScheduled(box);
  assert.equal(box.statements.length, 41);
  assert.deepEqual(box.days(), [KEPT]);
});
