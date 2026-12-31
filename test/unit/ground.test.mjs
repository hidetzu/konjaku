// 地盤と揺れ（J-SHIS）の返事を、「在る」「無い」「取れなかった」に分ける（public/ground.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { nearby, surfaceGround, shaking, level } = loadScript("ground.js").KonjakuGround;
const { GROUND } = loadScript("answer.js").KonjakuAnswer;

const 地盤の値 = { JNAME: "埋立地", ARV: "2.1", AVS: "150" };
const 揺れの値 = { T30_I45_PS: "0.9", T30_I50_PS: "0.8", T30_I55_PS: "0.4", T30_I60_PS: "0.05" };
const 返事 = (p) => ({ status: "Success", features: [{ properties: p }] });
const 投げる = (status, content = null) => () => { throw Object.assign(new Error(String(status)), { status, content }); };
// 資料の外で、相手が返す中身（2026-12-30 に、海の上 2 か所と国の外 1 か所で見た）
const mark = { status: "Error", type: "FeatureCollection", features: [{ geometry: { coordinates: [[]] } }],
  error: { code: "NOT_FOUND", message: "No data is found for the query" } };
// 表 と 揺 は、返事か、投げる関数
const inspect = async (table, 揺) => {
  const r = await nearby({ lon: 139.8, lat: 35.65 }, async (u) => { const v = u.startsWith(surfaceGround) ? table : 揺; return typeof v === "function" ? v() : v; });
  return [r.soil.state, r.forecast.state];
};

test("読めた", async () => {
  assert.deepEqual(await inspect(返事(地盤の値), 返事(揺れの値)), ["ok", "ok"]);
  // 名か値の片方だけでも、出すものは在る
  assert.deepEqual(await inspect(返事({ JNAME: "埋立地" }), 返事(揺れの値)), ["ok", "ok"]);
  assert.deepEqual(await inspect(返事({ ARV: "2.1" }), 返事(揺れの値)), ["ok", "ok"]);
});

test("NOT_FOUND の印が付いた 404 は「無い」。ほかの失敗は「取れなかった」。2 つは別々に決まる", async () => {
  assert.deepEqual(await inspect(投げる(404, mark), 投げる(404, mark)), ["absent", "absent"]);
  for (const s of [500, 503, 403, undefined]) assert.deepEqual(await inspect(投げる(s), 投げる(s)), ["unreachable", "unreachable"], `状態 ${s}`);
  assert.deepEqual(await inspect(投げる(404, mark), 返事(揺れの値)), ["absent", "ok"]);
  assert.deepEqual(await inspect(返事(地盤の値), 投げる(500)), ["ok", "unreachable"]);
});

test("印の無い 404 と、404 でない NOT_FOUND は、「無い」と言わない", async () => {
  for (const content of [null, "字", {}, { error: null }, { error: { code: "GONE" } }, { ...mark, error: undefined }])
    assert.deepEqual(await inspect(投げる(404, content), 投げる(404, content)), ["unreachable", "unreachable"], JSON.stringify(content));
  assert.deepEqual(await inspect(投げる(500, mark), 投げる(503, mark)), ["unreachable", "unreachable"]);
});

test("200 なのに中身が壊れていれば、「無い」と言わない", async () => {
  for (const v of [null, {}, "字", { features: null }, { features: [] }, { features: [null] }, { features: [{}] }, 返事({})])
    assert.deepEqual(await inspect(v, v), ["unreachable", "unreachable"], JSON.stringify(v));
});

test("4 段そろわない揺れは、「取れなかった」", async () => {
  const { T30_I55_PS: _, ...欠けた } = 揺れの値;
  assert.deepEqual(await inspect(返事(地盤の値), 返事(欠けた)), ["ok", "unreachable"]);
});

test("読む 4 段と資料の版に、画面に出す字がそろっている", () => {
  assert.deepEqual([...level].map((x) => GROUND.intensity(x.key)), ["震度5弱以上", "震度5強以上", "震度6弱以上", "震度6強以上"]);
  assert.ok(GROUND.credit.includes(`表層地盤 ${surfaceGround.match(/sstrct\/(\w+)/)[1]}`) && GROUND.credit.includes(`${shaking.match(/pshm\/Y(\d+)/)[1]} 年版`), GROUND.credit);
});
