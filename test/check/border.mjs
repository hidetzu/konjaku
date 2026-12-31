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

const read = (f) => readFileSync(join(ROOT, "public", f), "utf8");
const table = JSON.parse(read("data/landform.json"));
const [own, otherSide] = Object.keys(table.codes).filter((c, i, a) => a.findIndex((d) => table.codes[d] === table.codes[c]) === i);

// 春日部。真ん中のタイルのほぼ中央。下の面は、真ん中のタイルを丸ごと覆う。
const Z = 16, X = 58186, Y = 25727;
const at = (x, y) => placeAt(x, y, Z);
const [lon, lat] = at(X + 0.5, Y + 0.5), point = { lon, lat };
const polygon = (code, x0, y0, x1, y1) => ({ type: "Feature", properties: { code }, geometry: { type: "Polygon",
  coordinates: [[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]] } });

// 返事は "dx,dy" → 面の並び（読めた）・404・500・"切れた"。書いていないタイルは、自分の区分で埋まっている。
//   呼ぶたびに器を作るので、タイルの控えは残らない。
const createContainer = (reply, requested = []) => {
  const KonjakuStatic = { fetchFile: async () => ({ state: "ok", data: table }), TIMEOUT_MS: 8000 };
  const fetch = async (url) => {
    requested.push(url);
    const m = /classification1\/16\/(\d+)\/(\d+)\.geojson$/.exec(url);
    if (!m) throw new Error(`知らない相手: ${url}`);
    const x = +m[1], y = +m[2], k = `${x - X},${y - Y}`;
    const v = reply[k] ?? reply.others ?? [polygon(own, x, y, x + 1, y + 1)];
    if (v === "切れた") throw new TypeError("Failed to fetch");
    return typeof v === "number" ? { ok: false, status: v }
      : { ok: true, status: 200, json: async () => ({ features: v }) };
  };
  return loadScript(["domain/point.js", "domain/displacement.js", "geo.js", "swale.js", "border.js", "domain/land/landform-keys.js", "domain/land/display-keys.js", "domain/answer.js", "domain/land/landform-table.js", "source/land/gsi-landform.js", "application/land/answer-landform.js", "verify.js"], { KonjakuStatic, fetch, AbortSignal, console }).Konjaku;
};
const neighborBorder = [polygon(otherSide, X + 1, Y, X + 2, Y + 1)];

{
  const failures = [];
  // 名: [返事, 状態, why, 読めた / 404 / 読めなかった]
  const intoTable = {
    "全部読めて、境目が在る": [{ "1,0": neighborBorder }, "ok", undefined, "9/0/0"],
    "全部読めて、範囲に無い": [{}, "absent", "見えない", "9/0/0"],
    "一部が 404 で、範囲に無い": [{ "-1,-1": 404, "0,-1": 404 }, "absent", "見えない", "7/2/0"],
    "一部が 404 で、境目が在る": [{ "1,0": neighborBorder, "-1,0": 404 }, "ok", undefined, "8/1/0"],
    "9 枚とも 404": [{ others: 404 }, "absent", "足元が無い", "0/9/0"],
    "足元に面が無い": [{ "0,0": [] }, "absent", "足元が無い", "9/0/0"],
    "1 枚だけ 500": [{ "1,1": 500 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ断られた（403）": [{ "1,1": 403 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ切れた": [{ "1,1": "切れた" }, "unreachable", undefined, "8/0/1"],
    "404 と 500 が混じる": [{ "-1,-1": 404, "1,1": 500 }, "unreachable", undefined, "7/1/1"],
    "足元のタイルを読めない": [{ "0,0": 500 }, "unreachable", undefined, "8/0/1"],
    "1 枚だけ読めず、残りは 404": [{ others: 404, "0,0": 500 }, "unreachable", undefined, "0/8/1"],
    "9 枚とも切れた": [{ others: "切れた" }, "unreachable", undefined, "0/0/9"],
    "一部を読めなくても、境目が在る": [{ "1,0": neighborBorder, "-1,0": 500 }, "ok", undefined, "8/0/1"],
  };
  for (const [name, [reply, state, why, tileCount]] of Object.entries(intoTable)) {
    const requested = [], r = await createContainer(reply, requested).border(point), e = r.evidence ?? {};
    if (r.state !== state || r.ok !== (state === "ok")) failures.push(`${name}: ${r.state}（${state} のはず）`);
    if (r.why !== why) failures.push(`${name}: why が ${r.why}`);
    if (`${e.tiles}/${e.absent}/${e.unread}` !== tileCount) failures.push(`${name}: 枚数が ${e.tiles}/${e.absent}/${e.unread}（${tileCount} のはず）`);
    if (new Set(requested).size !== 9 || requested.length !== 9) failures.push(`${name}: ${requested.length} 本頼んでいる`);
    if (state === "ok" && (r.value !== table.codes[otherSide] || r.from !== table.codes[own] || r.bearing !== "E")) failures.push(`${name}: ${r.from} → ${r.value}・${r.bearing}`);
  }
  failures.length
    ? bad(`境目の答えが、読めたタイルと合わない: ${failures.slice(0, 4).join(" ／ ")}`)
    : ok(`読めなかったタイルが在れば、境目が「無い」と言わない。404 は読めなかったことにしない（${Object.keys(intoTable).length} 通り）`);
}

{
  // 読めなかった 1 枚は控えに残らず、もう一度調べれば答えが変わる。読めた 8 枚は取り直さない。
  const reply = { "1,1": 500 }, requested = [], K = createContainer(reply, requested);
  const before = await K.border(point);
  delete reply["1,1"];
  const after = await K.border(point);
  before.state === "unreachable" && after.state === "absent" && requested.length === 10
    ? ok("調べ直すと、読めなかったタイルだけを取り直し、読めれば「範囲に無い」と言う")
    : bad(`境目の調べ直し: ${before.state} → ${after.state}・${requested.length} 本`);
}
