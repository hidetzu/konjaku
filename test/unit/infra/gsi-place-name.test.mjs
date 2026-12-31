// 点の市区町村と町名。返事は作り物で、外へは頼まない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createGsiPlaceName } from "../../../public/infra/place/gsi-place-name.js";
import { readOutsideWith } from "../lib.mjs";

const HERE = { lon: 139.7967, lat: 35.6553 }, TABLE = { muni: { 13108: "江東区" } }, CITY_TABLE = "./data/muni.json";
const HERE_URL = "https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=35.6553&lon=139.7967";
const reply = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const named = (lv01Nm, muniCd) => reply({ results: { lv01Nm, muniCd } });
const fail = (name) => async () => { throw Object.assign(new Error(name), { name }); };
const tableOk = reply(TABLE), tableUnread = reply({}, 503);

// 頼んだ住所を控える。表の返事は、頼んだ回ごとに替えられる
const setUp = (respond, ...tables) => {
  const asked = [], files = [];
  const { findAt } = createGsiPlaceName({ readOutside: readOutsideWith((url) => {
    if (url !== CITY_TABLE) { asked.push(url); return respond(); }
    files.push(url);
    return (tables[files.length - 1] ?? tables.at(-1) ?? tableOk)();
  }) });
  return { findAt, asked, files };
};

for (const [name, respond, table, expected] of [
  ["両方在る", named("豊洲三丁目", "13108"), tableOk, ["ok", { municipality: "江東区", town: "豊洲三丁目" }, null]],
  ["番号が数でも、引ける", named("豊洲三丁目", 13108), tableOk, ["ok", { municipality: "江東区", town: "豊洲三丁目" }, null]],
  ["町名が「-」なら、市区町村だけ", named("-", "13108"), tableOk, ["ok", { municipality: "江東区", town: null }, null]],
  ["番号が無ければ、町名だけ", named("豊洲三丁目", ""), tableOk, ["ok", { municipality: null, town: "豊洲三丁目" }, null]],
  ["表に無い番号なら、町名だけ", named("豊洲三丁目", "99999"), tableOk, ["ok", { municipality: null, town: "豊洲三丁目" }, null]],
  ["表を読めなくても、町名は返す", named("豊洲三丁目", "13108"), tableUnread, ["partial", { municipality: null, town: "豊洲三丁目" }, "serverError"]],
  ["表も町名も無ければ、読めない", named("-", "13108"), tableUnread, ["unreachable", null, "serverError"]],
  ["表の形が違い、町名も無ければ、読めない", named("-", "13108"), reply({}), ["unreachable", null, "badResponse"]],
  ["海の上（空の返事）は、無い", reply({}), tableOk, ["empty", null, null]],
  ["町名が「-」で番号も無ければ、無い", named("-", null), tableOk, ["empty", null, null]],
  ["表に無い番号で、町名も無ければ、無い", named("", "99999"), tableOk, ["empty", null, null]],
  ["503 は、読めない", reply({}, 503), tableOk, ["unreachable", null, "serverError"]],
  ["404 も、読めない", reply({}, 404), tableOk, ["unreachable", null, "badResponse"]],
  ["返事が物でなければ、読めない", reply([]), tableOk, ["unreachable", null, "badResponse"]],
  ["返事が null なら、読めない", reply(null), tableOk, ["unreachable", null, "badResponse"]],
  ["中身が物でなければ、読めない", reply({ results: "x" }), tableOk, ["unreachable", null, "badResponse"]],
  ["時間切れは、読めない", fail("TimeoutError"), tableOk, ["unreachable", null, "timeout"]],
  ["つながらなければ、読めない", fail("TypeError"), tableOk, ["unreachable", null, "noConnection"]],
]) test(`町名: ${name}。頼むのは 1 回だけ`, async () => {
  const { findAt, asked } = setUp(respond, table), { state, value, errorCode } = await findAt(HERE);
  assert.deepEqual([state, value, errorCode], expected);
  assert.deepEqual(asked, [HERE_URL]);
});

test("町名: 読めた点は、もう一度聞いても頼まない。読めなかった点は、次に頼み直す", async () => {
  const read = setUp(named("豊洲三丁目", null)), unread = setUp(reply({}, 503));
  for (const { findAt } of [read, unread]) for (let i = 0; i < 2; i++) await findAt(HERE);
  assert.deepEqual([read.asked.length, unread.asked.length], [1, 2]);
});

test("市区町村の表: 番号が返ったときだけ読み、読めたら 1 度きり。読めなければ、次に読み直す", async () => {
  const noCode = setUp(named("豊洲三丁目", null));
  await noCode.findAt(HERE);
  assert.deepEqual(noCode.files, []);
  const { findAt, files } = setUp(named("-", "13108"), tableUnread, tableOk), states = [];
  for (let i = 0; i < 3; i++) states.push((await findAt({ ...HERE, lat: HERE.lat + i })).state);
  assert.deepEqual([states, files.length], [["unreachable", "ok", "ok"], 2]);
});
