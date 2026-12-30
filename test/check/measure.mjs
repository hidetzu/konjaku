// 静的検査 — 計測の印と、送って残す項目（public/measure.js・measure-send.js・events.js を実際に動かす）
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
import { createContext, runInContext } from "node:vm";
import { ROOT, PUB, ok, bad, head, LINE_COMMENT } from "./lib.mjs";
import { route } from "../../events.js";

const [決める側, 送る側] = await Promise.all(["measure.js", "measure-send.js"].map((f) => readFile(join(PUB, f), "utf8")));

// 画面 1 つぶん。置き場を渡すと、同じ端末の別のタブになる。
const 開く = (時計, { 置き場 = new Map(), 書ける = true } = {}) => {
  const 送った = [];
  const c = createContext({
    URL, crypto: { randomUUID: () => crypto.randomUUID() },
    location: { href: "https://example.test/" }, document: { referrer: "" },
    localStorage: { getItem: (k) => 置き場.get(k) ?? null,
      setItem: (k, v) => { if (!書ける) throw new Error("置けない"); 置き場.set(k, v); } },
    fetch: async (_, { body }) => { 送った.push(JSON.parse(body)); },
    いま: () => 時計.now,
  });
  runInContext("globalThis.window = globalThis; Date.now = いま;", c);
  runInContext(決める側, c);
  runInContext(送る側, c);
  return { 置き場, M: c.KonjakuMeasure,
    送る: () => { c.Konjaku計測.起こす("page_load", { page: "map" }); return 送った.at(-1)?.session_id; } };
};

// ---------- 印 ----------
head("計測の印は、日本時間の 0 時で替わる");
{
  const 欠け = [], 元の時刻帯 = process.env.TZ;
  const 時 = (s) => Date.parse(`${s}+09:00`);
  const 確かめる = (よい, 何) => { if (!よい) 欠け.push(何); };
  try {
    for (const TZ of ["Asia/Tokyo", "UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = TZ;
      const 時計 = { now: 時("2026-12-30T00:00:00") };
      const 画面 = 開く(時計), 朝 = 画面.送る();
      確かめる(朝, `${TZ}: 印が付いていない`);
      for (const t of ["2026-12-30T08:59:59", "2026-12-30T09:00:00", "2026-12-30T23:59:59.999"]) {
        時計.now = 時(t);
        確かめる(画面.送る() === 朝, `${TZ}: 同じ日（${t}）に印が替わった`);
      }
      時計.now = 時("2026-12-31T00:00:00");
      const 次の日 = 画面.送る();
      確かめる(次の日 && 次の日 !== 朝, `${TZ}: 開いたままのタブが、日をまたいでも前の印を送る`);
      確かめる(画面.送る() === 次の日, `${TZ}: 替わったあと、同じ日にまた替わった`);
      確かめる(開く(時計, { 置き場: 画面.置き場 }).送る() === 次の日, `${TZ}: 同じ日の別のタブで、印が違う`);
    }
  } finally {
    if (元の時刻帯 === undefined) delete process.env.TZ; else process.env.TZ = 元の時刻帯;
  }
  // 置けない端末でも、同じ日のあいだは 1 つの訪問。日が替われば替わる。
  const 時計 = { now: 時("2026-12-30T12:00:00") };
  const 画面 = 開く(時計, { 書ける: false }), 一 = 画面.送る();
  確かめる(一 && 画面.送る() === 一, "印を置けない端末で、1 件ごとに印が替わる");
  時計.now = 時("2026-12-31T00:00:00");
  const 二 = 画面.送る();
  確かめる(二 && 二 !== 一, "印を置けない端末で、日をまたいでも替わらない");
  欠け.length ? bad(欠け.join(" ／ "))
    : ok("印は日本時間の 0 時で替わる（開いたままのタブ、4 つの時刻帯、置けない端末）");
}

// ---------- 日付 ----------
head("記録の日付と、読む側の「今日」は、日本時間の 0 時で替わる");
{
  const 欠け = [];
  const M = 開く({ now: 0 }).M;
  // 右の 2 つは手で書いた答え（その日と、その 14 日前）。式から作ると、式の間違いに気づけない。
  const 時 = [
    ["2026-12-30T08:59:59.999", "2026-12-30", "2026-12-16"],
    ["2026-12-30T09:00:00.000", "2026-12-30", "2026-12-16"],
    ["2026-12-30T23:59:59.999", "2026-12-30", "2026-12-16"],
    ["2026-12-31T00:00:00.000", "2026-12-31", "2026-12-17"],
  ];
  // 本物の stats と gate を、時計だけ替えて走らせる。--sql は、打つ SQL を出すだけで叩かない。
  //   それでも叩きに行ったときのために、npx の無い PATH と、鍵の無い HOME を渡す（本番の D1 へ届かない）。
  const 走らせる = (名, now, TZ, 引数 = []) => {
    const 時計 = `const D = Date; globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(${now}); } static now() { return ${now}; } };`;
    const r = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(時計)}`,
      join(ROOT, "scripts", 名), "--sql", ...引数],
      { env: { PATH: "/nonexistent", HOME: "/nonexistent", npm_config_offline: "true", TZ }, encoding: "utf8", timeout: 20000 });
    return { 出た: `${r.stdout ?? ""}${r.stderr ?? ""}`, 終わり: r.status };
  };
  // gate の「時点」は、叩いたあとにしか出ない。日付の式を自分で持っていないことを、字で見る。
  //   資料を作る道具と、検索の検査も同じ。UTC で作ると、朝 9 時までに動かしたとき、前の日の日付が付く。
  for (const 名 of [...(await readdir(join(ROOT, "scripts"))).filter((f) => f.endsWith(".mjs")).map((f) => `scripts/${f}`), "test/search-check.mjs"])
    if (/toISOString\(|toLocaleDateString\(/.test((await readFile(join(ROOT, 名), "utf8")).replace(LINE_COMMENT, "$1")))
      欠け.push(`${名} が、record-date.js を通さずに日付を作っている`);
  for (const [t, 今日, 前] of 時) {
    const now = Date.parse(`${t}+09:00`);
    let 書いた = null;
    const env = { DB: { prepare: (sql) => ({ bind: (...v) => ({ run: async () => {
      書いた = v[/\(([^)]+)\)/.exec(sql)[1].split(",").map((x) => x.trim()).indexOf("created_at")];
    } }) }) } };
    const body = JSON.stringify(M.本文({ event: "page_load", page: "map" }));
    await route(new Request("https://example.test/api/events", { method: "POST", body,
      headers: { Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(body)) } }), env, now);
    if (書いた !== 今日) 欠け.push(`${t}: 記録の日付が ${書いた}（${今日} のはず）`);
    const 印の日 = M.訪問(null, { now }).day;
    if (印の日 !== 今日) 欠け.push(`${t}: 印の日付が ${印の日}（${今日} のはず）`);

    for (const TZ of ["Asia/Tokyo", "America/Los_Angeles"]) {
      const s = 走らせる("stats.mjs", now, TZ), g = 走らせる("gate.mjs", now, TZ);
      const いつ = `${t}（${TZ}）`;
      if (s.終わり !== 0 || g.終わり !== 0) { 欠け.push(`${いつ}: 走らない: ${(s.終わり ? s : g).出た.slice(0, 200)}`); continue; }
      if (!s.出た.includes(`${今日} 時点`)) 欠け.push(`${いつ}: stats が今日を ${今日} と言わない`);
      for (const [名, 出た, ある] of [["stats", s.出た, [前]], ["gate", g.出た, [前, 今日]]]) {
        const 日々 = [...new Set(出た.replace(/^.*時点.*$/m, "").match(/'\d{4}-\d\d-\d\d'/g) ?? [])].map((x) => x.slice(1, -1)).sort();
        if (日々.join() !== ある.join()) 欠け.push(`${いつ}: ${名} の SQL の日付が ${日々.join("・") || "無い"}（${ある.join("・")} のはず）`);
        if (/date\('now'/.test(出た)) 欠け.push(`${名} の SQL が、D1 の時計（UTC）で今日を決めている`);
      }
      // その日を --since に渡せるのは、日本時間でその日になってから
      const w = 走らせる("gate.mjs", now, TZ, ["--since=2026-12-31"]);
      const 通る = 今日 === "2026-12-31";
      if ((w.終わり === 0) !== 通る) 欠け.push(`${いつ}: --since=2026-12-31 が${通る ? "通らない" : "通る"}`);
      if (!通る && !w.出た.includes(`今日は ${今日}`)) 欠け.push(`${いつ}: 断るときに、今日を ${今日} と言わない`);
    }
  }
  欠け.length ? bad(欠け.join(" ／ "))
    : ok("記録の日付・印・stats・gate は、同じ日本時間の 0 時で替わる（朝 9 時と 0 時の前後、2 つの時刻帯）");
}

// ---------- 項目 ----------
// 足すときは、プライバシーポリシーの「使ったことは、記録されますか？」も直してから、ここに足す。
//   画面は「ここに書いていないことは、していません」と言っている。
head("計測で送って残すものは、決めた項目だけ");
{
  const 決めた = {
    渡す: ["event", "訪問ID", "流入元", "入口", "page", "境目"],
    送る: ["event_type", "session_id", "referrer", "entry_point", "metadata"],
    metadata: ["page", "border"],
    残す: ["created_at", "referrer", "session_id", "event_type", "entry_point", "metadata"],
  };
  const 在る = Object.fromEntries(Object.keys(決めた).map((k) => [k, new Set()]));
  const M = 開く({ now: 0 }).M;

  // 受け取る引数の名は、読まれたところを見る。条件つきで足した引数も、必ず読まれる。
  M.本文(new Proxy({}, { get: (_, k) => { 在る.渡す.add(k); } }));

  // ありうる組をすべて作る。1 組だけ見ると、別の組のときだけ足す項目を見落とす。
  const 組 = [];
  for (const event of M.EVENTS) for (const 流入元 of M.SOURCES) for (const 入口 of [null, ...M.ENTRIES])
    for (const [page, 境目] of [[null, null], ...[...M.PAGES].map((p) => [p, null]), ...[...M.BORDERS].map((b) => [null, b])])
      組.push(M.本文({ event, 訪問ID: "0123456789abcdef", 流入元, 入口, page, 境目 }));
  const 入れる = (先, 物) => { for (const k of Object.keys(物 ?? {})) 先.add(k); };
  for (const b of 組) { 入れる(在る.送る, b); 入れる(在る.metadata, b.metadata); }

  // 受け側にも全部渡す。国や端末の種類など、画面が送らなくても受け側で足せるものも持たせておく。
  let 列 = [];
  const env = { DB: { prepare: (sql) => {
    列 = /INSERT INTO events_simple\s*\(([^)]+)\)/.exec(sql)?.[1].split(",").map((x) => x.trim()) ?? [];
    return { bind: (...v) => ({ run: async () => {
      for (const k of 列) 在る.残す.add(k);
      入れる(在る.metadata, JSON.parse(v[列.indexOf("metadata")] ?? "null"));
    } }) };
  } } };
  for (const b of 組) {
    const body = JSON.stringify(b);
    const req = new Request("https://example.test/api/events", { method: "POST", body, headers: {
      Origin: "https://example.test", "Content-Length": String(Buffer.byteLength(body)),
      "User-Agent": "x", "Accept-Language": "ja", Referer: "https://example.test/", "CF-Connecting-IP": "192.0.2.1", "CF-IPCountry": "JP" } });
    Object.defineProperty(req, "cf", { value: { country: "JP", city: "x", colo: "x", timezone: "x" } });
    await route(req, env);
  }

  const 欠け = Object.entries(決めた).flatMap(([k, 名]) => [
    ...[...在る[k]].filter((x) => !名.includes(x)).map((x) => `${k}に、決めていない項目 ${String(x)} が在る（プライバシーポリシーも直す）`),
    ...名.filter((x) => !在る[k].has(x)).map((x) => `${k}に、${x} が見つからない（やめたのなら、ここからも外す）`),
  ]);
  欠け.length ? bad(欠け.join(" ／ "))
    : ok(`計測で送って残すのは、決めた項目だけ（ありうる ${組.length} 組をすべて動かした）`);
}
