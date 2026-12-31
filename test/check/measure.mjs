// 静的検査 — 計測の印と、送って残す項目（public/source/measure/measure.js・measure-send.js・server/events.js を実際に動かす）
//
// ここが守っているもの:
//   印      日本時間の 0 時で替わる。開いたままのタブでも、時刻帯が違っても同じ
//   日付    記録につける日付も、読む側の「今日」も、印と同じ境目で替わる
//   項目    決めた項目のほかは、送らない・残さない。条件つきで足したものも見つける
//
// 外へは出ない（時計・置き場・fetch・D1 は、どれもここで作った偽物）。
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { ROOT, ok, bad, head, LINE_COMMENT } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";
import { route } from "../../server/events.js";

// 画面 1 つぶん。置き場を渡すと、同じ端末の別のタブになる。
const open = (timer, { storage = new Map(), canWrite = true } = {}) => {
  const sent = [];
  const c = loadScript(["source/measure/measure.js", "source/measure/measure-send.js"], {
    URL, crypto: { randomUUID: () => crypto.randomUUID() },
    location: { href: "https://example.test/" }, document: { referrer: "" },
    localStorage: { getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => { if (!canWrite) throw new Error("置けない"); storage.set(k, v); } },
    fetch: async (_, { body }) => { sent.push(JSON.parse(body)); },
    Date: class extends Date { static now() { return timer.now; } },
  });
  return { storage, M: c.KonjakuMeasure,
    send: () => { c.KonjakuTelemetry.track("page_load", { page: "map" }); return sent.at(-1)?.session_id; } };
};

// ---------- 印 ----------
head("計測の印は、日本時間の 0 時で替わる");
{
  const failures = [], originalTimeZone = process.env.TZ;
  const hour = (s) => Date.parse(`${s}+09:00`);
  const verify = (good, caseName) => { if (!good) failures.push(caseName); };
  try {
    for (const TZ of ["Asia/Tokyo", "UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = TZ;
      const timer = { now: hour("2026-12-30T00:00:00") };
      const screen = open(timer), morning = screen.send();
      verify(morning, `${TZ}: 印が付いていない`);
      for (const t of ["2026-12-30T08:59:59", "2026-12-30T09:00:00", "2026-12-30T23:59:59.999"]) {
        timer.now = hour(t);
        verify(screen.send() === morning, `${TZ}: 同じ日（${t}）に印が替わった`);
      }
      timer.now = hour("2026-12-31T00:00:00");
      const nextDay = screen.send();
      verify(nextDay && nextDay !== morning, `${TZ}: 開いたままのタブが、日をまたいでも前の印を送る`);
      verify(screen.send() === nextDay, `${TZ}: 替わったあと、同じ日にまた替わった`);
      verify(open(timer, { storage: screen.storage }).send() === nextDay, `${TZ}: 同じ日の別のタブで、印が違う`);
    }
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ; else process.env.TZ = originalTimeZone;
  }
  // 置けない端末でも、同じ日のあいだは 1 つの訪問。日が替われば替わる。
  const timer = { now: hour("2026-12-30T12:00:00") };
  const screen = open(timer, { canWrite: false }), one = screen.send();
  verify(one && screen.send() === one, "印を置けない端末で、1 件ごとに印が替わる");
  timer.now = hour("2026-12-31T00:00:00");
  const two = screen.send();
  verify(two && two !== one, "印を置けない端末で、日をまたいでも替わらない");
  failures.length ? bad(failures.join(" ／ "))
    : ok("印は日本時間の 0 時で替わる（開いたままのタブ、4 つの時刻帯、置けない端末）");
}

// ---------- 日付 ----------
head("記録の日付と、読む側の「今日」は、日本時間の 0 時で替わる");
{
  const failures = [];
  const M = open({ now: 0 }).M;
  // 右の 2 つは手で書いた答え（その日と、その 14 日前）。式から作ると、式の間違いに気づけない。
  const hour = [
    ["2026-12-30T08:59:59.999", "2026-12-30", "2026-12-16"],
    ["2026-12-30T09:00:00.000", "2026-12-30", "2026-12-16"],
    ["2026-12-30T23:59:59.999", "2026-12-30", "2026-12-16"],
    ["2026-12-31T00:00:00.000", "2026-12-31", "2026-12-17"],
  ];
  // 本物の stats と gate を、時計だけ替えて走らせる。--sql は、打つ SQL を出すだけで叩かない。
  //   それでも叩きに行ったときのために、npx の無い PATH と、鍵の無い HOME を渡す（本番の D1 へ届かない）。
  const execute = (name, now, TZ, args = []) => {
    const timer = `const D = Date; globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(${now}); } static now() { return ${now}; } };`;
    const r = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(timer)}`,
      join(ROOT, "scripts", name), "--sql", ...args],
      { env: { PATH: "/nonexistent", HOME: "/nonexistent", npm_config_offline: "true", TZ }, encoding: "utf8", timeout: 20000 });
    return { actual: `${r.stdout ?? ""}${r.stderr ?? ""}`, finished: r.status };
  };
  // gate の「時点」は、叩いたあとにしか出ない。日付の式を自分で持っていないことを、字で見る。
  //   資料を作る道具と、検索の検査も同じ。UTC で作ると、朝 9 時までに動かしたとき、前の日の日付が付く。
  for (const name of [...(await readdir(join(ROOT, "scripts"))).filter((f) => f.endsWith(".mjs")).map((f) => `scripts/${f}`), "test/search-check.mjs"])
    if (/toISOString\(|toLocaleDateString\(/.test((await readFile(join(ROOT, name), "utf8")).replace(LINE_COMMENT, "$1")))
      failures.push(`${name} が、public/domain/record-date.js を通さずに日付を作っている`);
  for (const [t, today, before] of hour) {
    const now = Date.parse(`${t}+09:00`);
    let written = null;
    const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => {
      written = v[/\(([^)]+)\)/.exec(sql)[1].split(",").map((x) => x.trim()).indexOf("created_at")];
    } }) }) } };
    const body = JSON.stringify(M.body({ event: "page_load", page: "map" }));
    await route(new Request("https://example.test/api/events", { method: "POST", body,
      headers: { Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(body)) } }), env, now);
    if (written !== today) failures.push(`${t}: 記録の日付が ${written}（${today} のはず）`);
    const tokenDay = M.visit(null, { now }).day;
    if (tokenDay !== today) failures.push(`${t}: 印の日付が ${tokenDay}（${today} のはず）`);

    for (const TZ of ["Asia/Tokyo", "America/Los_Angeles"]) {
      const s = execute("stats.mjs", now, TZ), g = execute("gate.mjs", now, TZ);
      const whenAt = `${t}（${TZ}）`;
      if (s.finished !== 0 || g.finished !== 0) { failures.push(`${whenAt}: 走らない: ${(s.finished ? s : g).actual.slice(0, 200)}`); continue; }
      if (!s.actual.includes(`${today} 時点`)) failures.push(`${whenAt}: stats が今日を ${today} と言わない`);
      for (const [name, actual, exists] of [["stats", s.actual, [before]], ["gate", g.actual, [before, today]]]) {
        const dates = [...new Set(actual.replace(/^.*時点.*$/m, "").match(/'\d{4}-\d\d-\d\d'/g) ?? [])].map((x) => x.slice(1, -1)).sort();
        if (dates.join() !== exists.join()) failures.push(`${whenAt}: ${name} の SQL の日付が ${dates.join("・") || "無い"}（${exists.join("・")} のはず）`);
        if (/date\('now'/.test(actual)) failures.push(`${name} の SQL が、D1 の時計（UTC）で今日を決めている`);
      }
      // その日を --since に渡せるのは、日本時間でその日になってから
      const w = execute("gate.mjs", now, TZ, ["--since=2026-12-31"]);
      const passes = today === "2026-12-31";
      if ((w.finished === 0) !== passes) failures.push(`${whenAt}: --since=2026-12-31 が${passes ? "通らない" : "通る"}`);
      if (!passes && !w.actual.includes(`今日は ${today}`)) failures.push(`${whenAt}: 断るときに、今日を ${today} と言わない`);
    }
  }
  failures.length ? bad(failures.join(" ／ "))
    : ok("記録の日付・印・stats・gate は、同じ日本時間の 0 時で替わる（朝 9 時と 0 時の前後、2 つの時刻帯）");
}

// ---------- 項目 ----------
// 足すときは、プライバシーポリシーの「使ったことは、記録されますか？」も直してから、ここに足す。
//   画面は「ここに書いていないことは、していません」と言っている。
head("計測で送って残すものは、決めた項目だけ");
{
  const decided = {
    "渡す": ["event", "visitId", "referralSource", "entry", "page", "border"],
    "送る": ["event_type", "session_id", "referrer", "entry_point", "metadata"],
    metadata: ["page", "border"],
    "残す": ["created_at", "referrer", "session_id", "event_type", "entry_point", "metadata"],
  };
  const present = Object.fromEntries(Object.keys(decided).map((k) => [k, new Set()]));
  const M = open({ now: 0 }).M;

  // 受け取る引数の名は、読まれたところを見る。条件つきで足した引数も、必ず読まれる。
  M.body(new Proxy({}, { get: (_, k) => { present["渡す"].add(k); } }));

  // ありうる組をすべて作る。1 組だけ見ると、別の組のときだけ足す項目を見落とす。
  const pairs = [];
  for (const event of M.EVENTS) for (const referralSource of M.SOURCES) for (const entry of [null, ...M.ENTRIES])
    for (const [page, border] of [[null, null], ...[...M.PAGES].map((p) => [p, null]), ...[...M.BORDERS].map((b) => [null, b])])
      pairs.push(M.body({ event, visitId: "0123456789abcdef", referralSource, entry, page, border }));
  const insert = (linkTarget, feature) => { for (const k of Object.keys(feature ?? {})) linkTarget.add(k); };
  for (const b of pairs) { insert(present["送る"], b); insert(present.metadata, b.metadata); }

  // 受け側にも全部渡す。国や端末の種類など、画面が送らなくても受け側で足せるものも持たせておく。
  let listItems = [];
  const env = { DB: { prepare: (sql) => {
    listItems = /INSERT INTO events_simple\s*\(([^)]+)\)/.exec(sql)?.[1].split(",").map((x) => x.trim()) ?? [];
    return { bind: (...v) => ({ run: async () => {
      for (const k of listItems) present["残す"].add(k);
      insert(present.metadata, JSON.parse(v[listItems.indexOf("metadata")] ?? "null"));
    } }) };
  } } };
  for (const b of pairs) {
    const body = JSON.stringify(b);
    const req = new Request("https://example.test/api/events", { method: "POST", body, headers: {
      Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(body)),
      "User-Agent": "x", "Accept-Language": "ja", Referer: "https://example.test/", "CF-Connecting-IP": "192.0.2.1", "CF-IPCountry": "JP" } });
    Object.defineProperty(req, "cf", { value: { country: "JP", city: "x", colo: "x", timezone: "x" } });
    await route(req, env);
  }

  const failures = Object.entries(decided).flatMap(([k, name]) => [
    ...[...present[k]].filter((x) => !name.includes(x)).map((x) => `${k}に、決めていない項目 ${String(x)} が在る（プライバシーポリシーも直す）`),
    ...name.filter((x) => !present[k].has(x)).map((x) => `${k}に、${x} が見つからない（やめたのなら、ここからも外す）`),
  ]);
  failures.length ? bad(failures.join(" ／ "))
    : ok(`計測で送って残すのは、決めた項目だけ（ありうる ${pairs.length} 組をすべて動かした）`);
}
