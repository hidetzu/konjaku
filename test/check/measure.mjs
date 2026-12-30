// 静的検査 — 計測の印と、送って残す項目（public/measure.js・measure-send.js・events.js を実際に動かす）
//
// ここが守っているもの:
//   印      日本時間の 0 時で替わる。開いたままのタブでも、時刻帯が違っても同じ
//   項目    決めた項目のほかは、送らない・残さない。条件つきで足したものも見つける
//
// 外へは出ない（時計・置き場・fetch・D1 は、どれもここで作った偽物）。
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { PUB, ok, bad, head } from "./lib.mjs";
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

// ---------- 項目 ----------
// 足すときは、プライバシーポリシーの「数えているもの」も直してから、ここに足す。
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
