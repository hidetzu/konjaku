// 静的検査 — 境目を探すときの、読めなかったタイル
//
// 画面の入口と同じ組み立てを、配っている対照表につなぎ、
//   地理院の返事だけを差し替えて動かす。守っているのは 2 つ:
//     読めなかったタイルが 1 枚でも在れば、境目が「無い」と言わない
//     404（そこにタイルが無い）を、読めなかったことにしない

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, bad, head } from "./lib.mjs";
import { QUICK_RETRY, loadScript } from "../unit/lib.mjs";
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
  const fetch = async (url) => {
    if (url === "./data/landform.json") return { ok: true, status: 200, json: async () => table };
    requested.push(url);
    const m = /classification1\/16\/(\d+)\/(\d+)\.geojson$/.exec(url);
    if (!m) throw new Error(`知らない相手: ${url}`);
    const x = +m[1], y = +m[2], k = `${x - X},${y - Y}`;
    const v = reply[k] ?? reply.others ?? [polygon(own, x, y, x + 1, y + 1)];
    if (v === "切れた") throw new TypeError("Failed to fetch");
    return typeof v === "number" ? { ok: false, status: v }
      : { ok: true, status: 200, json: async () => ({ features: v }) };
  };
  const { Konjaku, KonjakuAnswerPoint } = loadScript(["infra/verify.js", "application/land/answer-point.js"], { ...QUICK_RETRY, fetch, AbortSignal, console });
  return KonjakuAnswerPoint.createAnswerBorder(Konjaku.landforms);
};
const neighborBorder = [polygon(otherSide, X + 1, Y, X + 2, Y + 1)];
const { findLandformName } = loadScript("text/land-names.js").KonjakuLandNames, nameOf = (landform) => findLandformName(landform?.key);
// 番号は違うが、名は足元と同じ区分
const sameName = Object.keys(table.codes).find((c) => c !== own && table.codes[c] === table.codes[own]);

{
  const failures = [];
  // 名: [返事, 状態, わけ, 取れなかったわけの名]。「無い」と言うのは、empty で noBorderWithin か borderBeyondLimit のときだけ
  const intoTable = {
    "全部読めて、境目が在る": [{ "1,0": neighborBorder }, "ok", null],
    "全部読めて、範囲に無い": [{}, "empty", "noBorderWithin"],
    "一部が 404 で、範囲に無い": [{ "-1,-1": 404, "0,-1": 404 }, "empty", "notFullySeen"],
    "一部が 404 で、境目が在る": [{ "1,0": neighborBorder, "-1,0": 404 }, "ok", null],
    "9 枚とも 404": [{ others: 404 }, "empty", "noLandformHere"],
    "足元に面が無い": [{ "0,0": [] }, "empty", "noLandformHere"],
    "1 枚だけ 500": [{ "1,1": 500 }, "unreachable", null, "serverError"],
    "1 枚だけ断られた（403）": [{ "1,1": 403 }, "unreachable", null, "refused"],
    "1 枚だけ切れた": [{ "1,1": "切れた" }, "unreachable", null, "noConnection"],
    "404 と 500 が混じる": [{ "-1,-1": 404, "1,1": 500 }, "unreachable", null, "serverError"],
    "足元のタイルを読めない": [{ "0,0": 500 }, "unreachable", null, "serverError"],
    "1 枚だけ読めず、残りは 404": [{ others: 404, "0,0": 500 }, "unreachable", null, "serverError"],
    "9 枚とも切れた": [{ others: "切れた" }, "unreachable", null, "noConnection"],
    "一部を読めなくても、境目が在る": [{ "1,0": neighborBorder, "-1,0": 500 }, "partial", null, "serverError"],
    "番号が違っても、名が同じなら境目ではない": [{ "1,0": [polygon(sameName, X + 1, Y, X + 2, Y + 1)] }, "empty", "noBorderWithin"],
  };
  for (const [name, [reply, state, reason, errorCode = null]] of Object.entries(intoTable)) {
    const requested = [], r = await createContainer(reply, requested)(point), { value } = r, hasBorder = reply["1,0"] === neighborBorder;
    if (r.state !== state || !!value !== hasBorder) failures.push(`${name}: ${r.state}（${state} のはず）`);
    if (r.reason !== reason) failures.push(`${name}: わけが ${r.reason}`);
    if (r.errorCode !== errorCode) failures.push(`${name}: 取れなかったわけが ${r.errorCode}`);
    // つながらないときと 500 番台は、読む口が、全部で 1 回だけ、もう一度頼む
    const expected = ["serverError", "noConnection"].includes(errorCode) ? 10 : 9;
    if (new Set(requested).size !== 9 || requested.length !== expected) failures.push(`${name}: ${requested.length} 本頼んでいる`);
    if (hasBorder && (nameOf(value?.to) !== table.codes[otherSide] || nameOf(value?.from) !== table.codes[own] || value?.displacement.direction !== "E")) failures.push(`${name}: ${JSON.stringify(value)}`);
  }
  failures.length
    ? bad(`境目の答えが、読めたタイルと合わない: ${failures.slice(0, 4).join(" ／ ")}`)
    : ok(`読めなかったタイルが在れば、境目が「無い」と言わない。404 は読めなかったことにしない（${Object.keys(intoTable).length} 通り）`);
}

{
  // 読めなかった 1 枚は控えに残らず、もう一度調べれば答えが変わる。読めた 8 枚は取り直さない。
  const reply = { "1,1": 500 }, requested = [], answerBorder = createContainer(reply, requested);
  const before = await answerBorder(point);
  delete reply["1,1"];
  const after = await answerBorder(point);
  before.state === "unreachable" && after.state === "empty" && after.reason === "noBorderWithin" && requested.length === 11   // 9 枚と、自動の 1 回と、調べ直した 1 枚
    ? ok("調べ直すと、読めなかったタイルだけを取り直し、読めれば「範囲に無い」と言う")
    : bad(`境目の調べ直し: ${before.state} → ${after.state}・${requested.length} 本`);
}
