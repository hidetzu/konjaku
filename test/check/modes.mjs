// 静的検査 — 見かた（地図・成り立ち・明治期・写真）が在るかの見分け
//
// public/modes.js を、ブラウザ抜きで実際に動かして確かめる。
//   守っているのは 3 つ:
//     読めなかった・まだ返っていない を「無い」と言わない（CLAUDE.md §1）
//     1 つの資料の結果で、ほかの見かたを決めない
//     DOM・通信・時計・画面の字を持たない

import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { join } from "node:path";
import { ROOT, ok, bad, head, LINE_COMMENT } from "./lib.mjs";

head("見かたの見分け");

const 読む = (f) => readFileSync(join(ROOT, "public", f), "utf8");
const src = 読む("modes.js"), VERIFY = 読む("verify.js");

// 器には何も渡さない。DOM・fetch・時計に依っていれば、ここか下の呼び出しで落ちる。
const 器 = createContext({});
runInContext(読む("land.js"), 器);   // 残っている年代の数え方
runInContext(src, 器);
const M = 器.KonjakuModes;

// 生の読み取りから通すため、land.js の正規化も本物を使う（置き場も通信も渡さない）。
const STATE = { OK: "ok", ABSENT: "absent", UNREACHABLE: "unreachable" };
const 器L = createContext({ Konjaku: { STATE } });
runInContext(読む("land.js"), 器L);
const 明治期 = 器L.KonjakuLand.明治期の答え;

const 並べる = (r) => `${r.map.state}/${r.land.state}/${r.meiji.state}/${r.photo.state}`;
const 年 = (state, blank = false, id = "e") => ({ id, state, blank });
const 七 = (...s) => ({ state: "x", eras: Array.from({ length: 7 }, (_, i) => 年(s[i] ?? s.at(-1), false, `e${i}`)) });

const 地形 = {
  在る: [{ ok: true, state: "ok", value: "旧水部", fine: true }, "ok", null],
  "在る（人工地形だけ読めない）": [{ ok: true, state: "ok", value: "旧水部", artificialUnread: true }, "ok", null],
  無い: [{ ok: false, state: "absent", value: null, hasMap: false }, "absent"],
  "地図は在るが、この点に区分が無い": [{ ok: false, state: "absent", value: null, hasMap: true }, "ok", "noClass"],
  "印の無い、前の控え": [{ ok: false, state: "absent", value: null }, "absent"],
  読めない: [{ ok: false, state: "unreachable", value: null }, "unreachable"],
  失敗: [null, "unreachable"],
  途中: [undefined, "pending"],
  "読めたと言うのに値が無い": [{ ok: true, state: "ok", value: null }, "unreachable"],
};
const 明治 = {
  面の区分: [明治期({ state: "ok", ok: true, value: "田" }), "ok", null],
  堤防: [明治期({ state: "ok", ok: true, value: "堤防", line: true }), "ok", null],
  "この点に区分が無い": [明治期({ state: "ok", ok: true, value: null, none: true }), "ok", "noClass"],
  "この点の色を読み取れない": [明治期({ state: "ok", ok: false, value: null, unmatched: true }), "ok", "unmatched"],
  無い: [明治期({ state: "absent", value: "データなし" }), "absent"],
  読めない: [明治期({ state: "unreachable", value: null }), "unreachable"],
  失敗: [null, "unreachable"],
  途中: [undefined, "pending"],
  "知らない訳": [{ kind: "none", reason: "まだ無い訳" }, "unreachable"],
  "知らない種類": [{ kind: "まだ無い種類" }, "unreachable"],
};
const 写真 = {
  "7 年代とも在る": [七("ok"), "ok", 7, 0],
  "1 年代だけ在る": [七("ok", "absent"), "ok", 1, 0],
  "1 年代だけ在り、ほかは読めない": [七("ok", "unreachable"), "ok", 1, 6],
  "7 年代とも無い": [七("absent"), "absent", 0, 0],
  "7 年代とも白紙": [{ eras: 七("ok").eras.map((e) => ({ ...e, blank: true })) }, "absent", 0, 0],
  "7 年代とも読めない": [七("unreachable"), "unreachable", 0, 7],
  "6 年代が無く、1 年代を読めない": [七("unreachable", "absent"), "unreachable", 0, 1],
  "白紙と、読めない年代だけ": [{ eras: [年("ok", true), 年("unreachable")] }, "unreachable", 0, 1],
  "年代の結果が無い": [{ state: "ok" }, "unreachable", 0, 0],
  "年代が 0 件": [{ state: "ok", eras: [] }, "unreachable", 0, 0],
  失敗: [null, "unreachable", 0, 0],
  途中: [undefined, "pending", 0, 0],
};

// 全部の組み合わせを通す。1 つの資料が、ほかの見かたの答えを変えないことも、これで見える。
{
  const 違い = [];
  let 数 = 0;
  for (const [a, [terrain, 地, 地の訳]] of Object.entries(地形))
    for (const [b, [meiji, 明, 訳]] of Object.entries(明治))
      for (const [c, [photos, 写, 枚, 不明]] of Object.entries(写真)) {
        数++;
        const r = M.見分ける({ terrain, meiji, photos });
        const 名 = `地形=${a}・明治期=${b}・写真=${c}`;
        if (並べる(r) !== `ok/${地}/${明}/${写}`) 違い.push(`${名}: ${並べる(r)}`);
        else if (r.land.reason !== 地の訳) 違い.push(`${名}: 成り立ちの訳が ${r.land.reason}`);
        else if (r.meiji.reason !== 訳) 違い.push(`${名}: 明治期の訳が ${r.meiji.reason}`);
        else if (r.photo.eras.length !== 枚 || r.photo.unread !== 不明)
          違い.push(`${名}: 出せる ${r.photo.eras.length}・読めない ${r.photo.unread}`);
      }
  違い.length
    ? bad(`見かたの見分けが違う（${違い.length}/${数}）: ${違い.slice(0, 3).join(" ／ ")}`)
    : ok(`見かたの見分けは、資料ごとに独立で、読めない・途中を「無い」と言わない（${数} 通り）`);
}

{
  const 欠け = [];
  // 何も渡さない = 全部これから
  if (並べる(M.見分ける()) !== "ok/pending/pending/pending") 欠け.push(`何も渡さないとき ${並べる(M.見分ける())}`);
  // 古い順のまま、渡された年代そのものを返し、渡したものを書き換えない
  const v = 七("ok", "absent", "ok", "unreachable", "ok"), 前 = JSON.stringify(v);
  const 出せる = M.見分ける({ photos: v }).photo.eras;
  if (出せる.map((e) => e.id).join() !== "e0,e2,e4,e5,e6" || 出せる[0] !== v.eras[0]) 欠け.push(`年代の並びが変わった: ${出せる.map((e) => e.id)}`);
  if (JSON.stringify(v) !== 前) 欠け.push("渡した結果を書き換えている");
  // 場所を替えても同じ年代。無ければ、残る中でいちばん古いもの
  const 選 = (前, 列 = 出せる) => M.年代を選ぶ(列, 前)?.id ?? null;
  const 選んだ = [選("e4"), 選("e1"), 選(null), 選("e4", [])].join();
  if (選んだ !== "e4,e0,e0,") 欠け.push(`出す年代の選び方が違う: ${選んだ}`);
  // 状態の字は verify.js と同じもの
  if (!VERIFY.includes(`const OK = "${M.OK}", ABSENT = "${M.ABSENT}", UNREACHABLE = "${M.UNREACHABLE}";`))
    欠け.push("状態の字が verify.js と違う");
  // どの年代も、地図の縮尺（top.js の Z）で出せること。出せない年代が混じると「在るのに出せない」が生まれ、
  //   この見分けでは言い分けられない。
  const Z = 読む("top.js").includes("const Z = Konjaku.landformTiles.FINE;")
    && Number(VERIFY.match(/\bLFC_FINE = (\d+)/)?.[1]);
  const 縮尺 = [...VERIFY.matchAll(/id: "(?:ort_|gazo)\w+".*?min: (\d+), max: (\d+)/g)].map((m) => [+m[1], +m[2]]);
  if (!Z || 縮尺.length !== 7) 欠け.push(`縮尺を読めていない（この検査が何も見ていない）: Z=${Z}・${縮尺.length} 年代`);
  else if (縮尺.some(([min, max]) => Z < min || Z > max)) 欠け.push(`地図の縮尺 ${Z} で出せない年代がある`);
  // 持たないもの（コメントを除いて見る）
  const 素 = src.replace(LINE_COMMENT, "$1");
  for (const 禁 of ["document", "fetch", "setTimeout", "Date", "Storage", "KonjakuAnswer", "innerWidth"])
    if (素.includes(禁)) 欠け.push(`modes.js が ${禁} を触っている`);
  欠け.length
    ? bad(`見かたの見分けの作り: ${欠け.join(" ／ ")}`)
    : ok("見かたの見分けは、画面・通信・時計を持たず、渡されたものを変えない");
}
