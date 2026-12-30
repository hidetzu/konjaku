// 足元の地盤と揺れ（public/ground.js）。資料の外と、読めなかったを、取り違えない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

const G = 読み込む("ground.js").KonjakuGround;
const 地盤 = { features: [{ properties: { JNAME: "埋立地", ARV: "2.1", AVS: "180" } }] };
const 揺れ = { features: [{ properties: Object.fromEntries(G.段.map((x, i) => [x.key, String(0.9 - i / 5)])) }] };
const 失敗 = (status) => () => { throw Object.assign(new Error("取れない"), { status }); };

// 2 つの口に、別々の返事をさせる
const 引く = async (地盤の口, 揺れの口) => {
  const r = await G.nearby(139.79, 35.65, async (url) => (url.startsWith(G.表層) ? 地盤の口 : 揺れの口)());
  return [r.地盤.state, r.見込み.state];
};

test("地盤と揺れは、資料の外（404）を「無い」、ほかの失敗を「読めなかった」にする", async () => {
  assert.deepEqual(await 引く(失敗(404), 失敗(404)), ["absent", "absent"]);
  for (const s of [500, 503, 403, undefined]) assert.deepEqual(await 引く(失敗(s), 失敗(s)), ["unreachable", "unreachable"], `状態 ${s}`);
});

test("地盤と揺れは、片方だけ読めないとき、もう片方を巻き込まない", async () => {
  assert.deepEqual(await 引く(() => 地盤, 失敗(500)), ["ok", "unreachable"]);
  assert.deepEqual(await 引く(失敗(404), () => 揺れ), ["absent", "ok"]);
});

test("地盤と揺れは、中身の無い返事を「無い」、4 段そろわない揺れを「読めなかった」にする", async () => {
  assert.deepEqual(await 引く(() => ({ features: [] }), () => ({ features: [] })), ["absent", "absent"]);
  const 欠けた = structuredClone(揺れ);
  delete 欠けた.features[0].properties[G.段[2].key];
  assert.deepEqual(await 引く(() => 地盤, () => 欠けた), ["ok", "unreachable"]);
});
