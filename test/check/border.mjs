// 静的検査 — 境目を探すときの、読めなかったタイル
//
// public/verify.js の border を、本物の border.js と配っている対照表につなぎ、
//   地理院の返事だけを差し替えて動かす。守っているのは 2 つ:
//     読めなかったタイルが 1 枚でも在れば、境目が「無い」と言わない
//     404（そこにタイルが無い）を、読めなかったことにしない

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head } from "./lib.mjs";
import { loadScript } from "../unit/lib.mjs";
import { placeAt } from "../map-math.mjs";

head("境目を探すときの、読めなかったタイル");

const 読む = (f) => readFileSync(join(ROOT, "public", f), "utf8");
const 表 = JSON.parse(読む("data/landform.json"));
const [自分, 向こう] = Object.keys(表.codes).filter((c, i, a) => a.findIndex((d) => 表.codes[d] === 表.codes[c]) === i);

// 春日部。真ん中のタイルのほぼ中央。下の面は、真ん中のタイルを丸ごと覆う。
const Z = 16, X = 58186, Y = 25727;
const at = (x, y) => placeAt(x, y, Z);
const [lon, lat] = at(X + 0.5, Y + 0.5), 点 = { lon, lat };
const 面 = (code, x0, y0, x1, y1) => ({ type: "Feature", properties: { code }, geometry: { type: "Polygon",
  coordinates: [[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]] } });

// 返事は "dx,dy" → 面の並び（読めた）・404・500・"切れた"。書いていないタイルは、自分の区分で埋まっている。
//   呼ぶたびに器を作るので、タイルの控えは残らない。
const 器を作る = (返事, 頼んだ = []) => {
  const KonjakuStatic = { 取る: async () => ({ state: "ok", data: 表 }), TIMEOUT_MS: 8000 };
  const fetch = async (url) => {
    頼んだ.push(url);
    const m = /classification1\/16\/(\d+)\/(\d+)\.geojson$/.exec(url);
    if (!m) throw new Error(`知らない相手: ${url}`);
    const x = +m[1], y = +m[2], k = `${x - X},${y - Y}`;
    const v = 返事[k] ?? 返事.ほか ?? [面(自分, x, y, x + 1, y + 1)];
    if (v === "切れた") throw new TypeError("Failed to fetch");
    return typeof v === "number" ? { ok: false, status: v }
      : { ok: true, status: 200, json: async () => ({ features: v }) };
  };
  return loadScript(["domain/point.js", "domain/displacement.js", "geo.js", "swale.js", "border.js", "domain/land/landform-keys.js", "domain/land/display-keys.js", "domain/answer.js", "domain/land/landform-table.js", "source/land/gsi-landform.js", "application/land/answer-landform.js", "verify.js"], { KonjakuStatic, fetch, AbortSignal, console }).Konjaku;
};
const 隣の境目 = [面(向こう, X + 1, Y, X + 2, Y + 1)];

{
  const 欠け = [];
  // 名: [返事, 状態, why, 読めた / 404 / 読めなかった]
  const 表に = {
    "全部読めて、境目が在る": [{ "1,0": 隣の境目 }, "ok", undefined, "9/0/0"],
    "全部読めて、範囲に無い": [{}, "absent", "見えない", "9/0/0"],
    "一部が 404 で、範囲に無い": [{ "-1,-1": 404, "0,-1": 404 }, "absent", "見えない", "7/2/0"],
    "一部が 404 で、境目が在る": [{ "1,0": 隣の境目, "-1,0": 404 }, "ok", undefined, "8/1/0"],
    "9 枚とも 404": [{ ほか: 404 }, "absent", "足元が無い", "0/9/0"],
    "足元に面が無い": [{ "0,0": [] }, "absent", "足元が無い", "9/0/0"],
    "1 枚だけ 500": [{ "1,1": 500 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ断られた（403）": [{ "1,1": 403 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ切れた": [{ "1,1": "切れた" }, "unreachable", undefined, "8/0/1"],
    "404 と 500 が混じる": [{ "-1,-1": 404, "1,1": 500 }, "unreachable", undefined, "7/1/1"],
    "足元のタイルを読めない": [{ "0,0": 500 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ読めず、残りは 404": [{ ほか: 404, "0,0": 500 }, "unreachable", undefined, "0/8/1"],
    "9 枚とも切れた": [{ ほか: "切れた" }, "unreachable", undefined, "0/0/9"],
    "一部を読めなくても、境目が在る": [{ "1,0": 隣の境目, "-1,0": 500 }, "ok", undefined, "8/0/1"],
  };
  for (const [名, [返事, state, why, 枚]] of Object.entries(表に)) {
    const 頼んだ = [], r = await 器を作る(返事, 頼んだ).border(点), e = r.evidence ?? {};
    if (r.state !== state || r.ok !== (state === "ok")) 欠け.push(`${名}: ${r.state}（${state} のはず）`);
    if (r.why !== why) 欠け.push(`${名}: why が ${r.why}`);
    if (`${e.tiles}/${e.absent}/${e.unread}` !== 枚) 欠け.push(`${名}: 枚数が ${e.tiles}/${e.absent}/${e.unread}（${枚} のはず）`);
    if (new Set(頼んだ).size !== 9 || 頼んだ.length !== 9) 欠け.push(`${名}: ${頼んだ.length} 本頼んでいる`);
    if (state === "ok" && (r.value !== 表.codes[向こう] || r.from !== 表.codes[自分] || r.方角 !== "E")) 欠け.push(`${名}: ${r.from} → ${r.value}・${r.方角}`);
  }
  欠け.length
    ? bad(`境目の答えが、読めたタイルと合わない: ${欠け.slice(0, 4).join(" ／ ")}`)
    : ok(`読めなかったタイルが在れば、境目が「無い」と言わない。404 は読めなかったことにしない（${Object.keys(表に).length} 通り）`);
}

{
  // 読めなかった 1 枚は控えに残らず、もう一度調べれば答えが変わる。読めた 8 枚は取り直さない。
  const 返事 = { "1,1": 500 }, 頼んだ = [], K = 器を作る(返事, 頼んだ);
  const 前 = await K.border(点);
  delete 返事["1,1"];
  const 後 = await K.border(点);
  前.state === "unreachable" && 後.state === "absent" && 頼んだ.length === 10
    ? ok("調べ直すと、読めなかったタイルだけを取り直し、読めれば「範囲に無い」と言う")
    : bad(`境目の調べ直し: ${前.state} → ${後.state}・${頼んだ.length} 本`);
}
