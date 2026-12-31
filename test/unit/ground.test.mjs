// 地盤と揺れ（J-SHIS）の返事を、「在る」「無い」「取れなかった」に分ける。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript, readOutsideWith } from "./lib.mjs";

const { createGround, surfaceGround, shaking, level } = loadScript("infra/land/ground.js").KonjakuGround;
const { GROUND } = loadScript("text/answer.js").KonjakuAnswer;

const soilValues = { JNAME: "埋立地", ARV: "2.1", AVS: "150" };
const shakingValues = { T30_I45_PS: "0.9", T30_I50_PS: "0.8", T30_I55_PS: "0.4", T30_I60_PS: "0.05" };
const reply = (p) => ({ status: "Success", features: [{ properties: p }] });
// 番号が無ければ、つながらない
const throwError = (status, content = null) => () => { if (!status) throw new TypeError("failed"); return new Response(JSON.stringify(content), { status }); };
// 資料の外で、相手が返す中身（2026-12-30 に、海の上 2 か所と国の外 1 か所で見た）
const mark = { status: "Error", type: "FeatureCollection", features: [{ geometry: { coordinates: [[]] } }],
  error: { code: "NOT_FOUND", message: "No data is found for the query" } };
// 表 と 揺 は、返事か、投げる関数
const inspect = async (table, shakingItem) => {
  const { findSoilAt, findForecastAt } = createGround({ readOutside: readOutsideWith(async (u) => { const v = u.startsWith(surfaceGround) ? table : shakingItem; return typeof v === "function" ? v() : new Response(JSON.stringify(v)); }) });
  const point = { lon: 139.8, lat: 35.65 };
  return [(await findSoilAt(point)).state, (await findForecastAt(point)).state];
};

test("読めた", async () => {
  assert.deepEqual(await inspect(reply(soilValues), reply(shakingValues)), ["ok", "ok"]);
  // 名か値の片方だけでも、出すものは在る
  assert.deepEqual(await inspect(reply({ JNAME: "埋立地" }), reply(shakingValues)), ["ok", "ok"]);
  assert.deepEqual(await inspect(reply({ ARV: "2.1" }), reply(shakingValues)), ["ok", "ok"]);
});

test("NOT_FOUND の印が付いた 404 は「無い」。ほかの失敗は「取れなかった」。2 つは別々に決まる", async () => {
  assert.deepEqual(await inspect(throwError(404, mark), throwError(404, mark)), ["absent", "absent"]);
  for (const s of [500, 503, 403, undefined]) assert.deepEqual(await inspect(throwError(s), throwError(s)), ["unreachable", "unreachable"], `状態 ${s}`);
  assert.deepEqual(await inspect(throwError(404, mark), reply(shakingValues)), ["absent", "ok"]);
  assert.deepEqual(await inspect(reply(soilValues), throwError(500)), ["ok", "unreachable"]);
});

test("印の無い 404 と、404 でない NOT_FOUND は、「無い」と言わない", async () => {
  for (const content of [null, "字", {}, { error: null }, { error: { code: "GONE" } }, { ...mark, error: undefined }])
    assert.deepEqual(await inspect(throwError(404, content), throwError(404, content)), ["unreachable", "unreachable"], JSON.stringify(content));
  assert.deepEqual(await inspect(throwError(500, mark), throwError(503, mark)), ["unreachable", "unreachable"]);
});

test("200 なのに中身が壊れていれば、「無い」と言わない", async () => {
  for (const v of [null, {}, "字", { features: null }, { features: [] }, { features: [null] }, { features: [{}] }, reply({})])
    assert.deepEqual(await inspect(v, v), ["unreachable", "unreachable"], JSON.stringify(v));
});

test("4 段そろわない揺れは、「取れなかった」", async () => {
  const { T30_I55_PS: _, ...lacking } = shakingValues;
  assert.deepEqual(await inspect(reply(soilValues), reply(lacking)), ["ok", "unreachable"]);
});

// Number に渡すと 0 か 1 になる、数でない物
const NOT_NUMBERS = [null, "", " ", "\u3000", "\n", [], ["0.9"], false, true, {}];
test("見込みが 1 つでも空か、数でなければ、0 にせず「取れなかった」。数の 0 と、数の字の 0 は通す", async () => {
  for (const key of Object.keys(shakingValues)) for (const v of NOT_NUMBERS)
    assert.deepEqual(await inspect(reply(soilValues), reply({ ...shakingValues, [key]: v })), ["ok", "unreachable"], `${key}: ${JSON.stringify(v)}`);
  for (const v of [0, "0", "0.0", 0.05]) assert.deepEqual(await inspect(reply(soilValues), reply({ ...shakingValues, T30_I60_PS: v })), ["ok", "ok"], JSON.stringify(v));
});

test("増幅率が空か、数でなければ、0 にせず名だけを返す。名も空なら「取れなかった」", async () => {
  const readSoil = (properties) => createGround({ readOutside: readOutsideWith(async () => new Response(JSON.stringify(reply(properties)))) }).findSoilAt({ lon: 139.8, lat: 35.65 });
  for (const ARV of NOT_NUMBERS) {
    const named = await readSoil({ JNAME: "埋立地", ARV });
    assert.deepEqual([named.state, named.value?.microLandform, named.value?.amplification], ["ok", "埋立地", null], JSON.stringify(ARV));
    for (const JNAME of [null, ""]) assert.equal((await readSoil({ JNAME, ARV })).state, "unreachable", JSON.stringify([JNAME, ARV]));
  }
  for (const ARV of [2.1, "2.1"]) assert.equal((await readSoil({ JNAME: "埋立地", ARV })).value.amplification, 2.1);
});

test("区分の名が空白だけか、字でなければ、名が無いのと同じ。在る名は、届いた字のまま", async () => {
  const readSoil = (properties) => createGround({ readOutside: readOutsideWith(async () => new Response(JSON.stringify(reply(properties)))) }).findSoilAt({ lon: 139.8, lat: 35.65 });
  for (const JNAME of [undefined, null, "", " ", "\u3000", "\n\t", 0, 5, true, [], {}]) {
    assert.equal((await readSoil({ JNAME, ARV: "" })).state, "unreachable", JSON.stringify(JNAME));
    const { state, value } = await readSoil({ JNAME, ARV: "2.1" });
    assert.deepEqual([state, value?.microLandform, value?.amplification], ["ok", null, 2.1], JSON.stringify(JNAME));
  }
  for (const JNAME of ["埋立地", " 埋立地 ", "砂州・砂礫洲"]) assert.equal((await readSoil({ JNAME, ARV: "" })).value.microLandform, JNAME);
});

test("読む 4 段と資料の版に、画面に出す字がそろっている", () => {
  assert.deepEqual([...level].map((x) => GROUND.intensity(x.intensity)), ["震度5弱以上", "震度5強以上", "震度6弱以上", "震度6強以上"]);
  assert.ok(GROUND.credit.includes(`表層地盤 ${surfaceGround.match(/sstrct\/(\w+)/)[1]}`) && GROUND.credit.includes(`${shaking.match(/pshm\/Y(\d+)/)[1]} 年版`), GROUND.credit);
});
