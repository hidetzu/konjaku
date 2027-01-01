// 標高、地盤と揺れ、碑、散歩道、住所を読む所。取れなかったときの答えと、頼む数を見る。待たない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript, readOutsideWith } from "../lib.mjs";

const page = loadScript(["infra/land.js", "infra/land/ground.js", "infra/land/gsi-elevation.js", "infra/nearby/monuments.js", "infra/nearby/walks.js", "infra/place/gsi-address-search.js", "infra/place/gsi-place-name.js"], { sessionStorage: null });
const POINT = { lon: 139.7996, lat: 35.6719 }, WORD = "深川", GSI = "https://example.test/xyz";
const readData = (path) => JSON.parse(readFileSync(new URL(`../../../public/data/${path}`, import.meta.url), "utf8"));

const reply = (body, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const fail = (error) => async () => { throw error; };
const failBody = (error) => async () => ({ ok: true, status: 200, json: fail(error), text: fail(error) });
const LATE = Object.assign(new Error("late"), { name: "TimeoutError" }), CUT = new TypeError("cut");
const NOT_FOUND = reply({ error: { code: "NOT_FOUND" } }, 404);
const mapOf = (cell) => reply(Array(256).fill(Array(256).fill(cell).join(",")).join("\n"));

// reply は、住所と、その住所を頼まれた回数 → 返事
const openWith = (respond) => {
  const asked = [], readOutside = readOutsideWith((url) => { asked.push(url); return respond(url, asked.filter((x) => x === url).length)(); });
  return { asked, readOutside };
};
const openElevation = (readOutside) => page.KonjakuGsiElevation.createGsiElevation({ tilesUrl: GSI, readOutside }).findAt;
const readGroundPart = (name) => (readOutside) => () => page.KonjakuGround.createGround({ readOutside })[name](POINT);

// 地盤と揺れの、どちらにも足りる返事
const GROUND = reply({ features: [{ properties: { JNAME: "埋立地", ARV: "2.1", AVS: "150", T30_I45_PS: "0.9", T30_I50_PS: "0.8", T30_I55_PS: "0.4", T30_I60_PS: "0.05" } }] });

// 取得先ごとの、作り方・答えを引くこと・「無い」と約束した 404 の答え・頼む数（だめだったとき）
const SOURCES = {
  elevation: { open: (readOutside) => () => openElevation(readOutside)(POINT), on404: ["absent", "notFound"], good: mapOf("3.25"), value: 3.25,
    // 届かなければ、粗い地図は頼まない
    count: (errorCode) => (["badResponse", "notFound"].includes(errorCode) ? 2 : 1) },
  soil: { open: readGroundPart("findSoilAt"), on404: ["unreachable", "badResponse"], good: GROUND, value: { microLandform: "埋立地", amplification: 2.1 }, count: () => 1 },
  forecast: { open: readGroundPart("findForecastAt"), on404: ["unreachable", "badResponse"], good: GROUND,
    value: [["lower5", 0.9], ["upper5", 0.8], ["lower6", 0.4], ["upper6", 0.05]].map(([intensity, probability]) => ({ intensity, probability })), count: () => 1 },
  monuments: { open: (readOutside) => page.KonjakuMonument.createMonuments({ readOutside }).readAll, on404: ["unreachable", "badResponse"], good: reply(readData("monument/all.json")), count: () => 1 },
  walks: { open: (readOutside) => page.KonjakuWalk.createWalks({ readOutside }).readAll, on404: ["unreachable", "badResponse"], good: reply(readData("walk.json")), count: () => 1 },
  addressSearch: { open: (readOutside) => () => page.KonjakuGsiAddressSearch.createGsiAddressSearch({ readOutside }).searchAddress(WORD), on404: ["unreachable", "badResponse"],
    good: reply([{ properties: { title: "東京都江東区深川" }, geometry: { coordinates: [139.8, 35.67] } }]), value: [{ title: "東京都江東区深川", point: { lon: 139.8, lat: 35.67 } }], count: () => 1 },
};
const REPLIES = [
  ["404", reply("{}", 404), null],
  ["400", reply("{}", 400), "refused"],
  ["403", reply("{}", 403), "refused"],
  ["429", reply("{}", 429), "tooManyRequests"],
  ["500", reply("{}", 500), "serverError"],
  ["503", reply("{}", 503), "serverError"],
  ["500 で「無い」の印", reply({ error: { code: "NOT_FOUND" } }, 500), "serverError"],
  ["つながらない", fail(CUT), "noConnection"],
  ["本文の途中で切れた", failBody(CUT), "noConnection"],
  ["時間切れ", fail(LATE), "timeout"],
  ["本文を待つあいだに時間切れ", failBody(LATE), "timeout"],
  ["決まった書き方でない", reply("<p>"), "badResponse"],
  ["空", reply(""), "badResponse"],
  ["中身が null", reply("null"), "badResponse"],
  ["中身の形が違う", reply({}), "badResponse"],
];

for (const [source, { open, on404, good, value, count }] of Object.entries(SOURCES)) {
  for (const [name, answer, code] of REPLIES) test(`${source}: ${name}`, async () => {
    const [state, errorCode] = code ? ["unreachable", code] : on404, { asked, readOutside } = openWith(() => answer), found = await open(readOutside)();
    assert.deepEqual([found.state, found.errorCode, found.value, found.reason, found.source], [state, errorCode, null, null, source]);
    assert.equal(asked.length, count(errorCode), "頼む数");
    assert.doesNotMatch(JSON.stringify(found), /139\.|35\.|深川|example|%E/, "答えに、場所か探した字か住所が入っている");
  });
  for (const [name, bad] of [["断られた", reply("", 500)], ["崩れていた", reply("<p>")]]) test(`${source}: ${name}あとに読めれば、答えが出る。読めた物は覚えて、もう頼まない`, async () => {
    let isBroken = true;
    const { asked, readOutside } = openWith(() => (isBroken ? bad : good)), read = open(readOutside);
    assert.equal((await read()).state, "unreachable");
    isBroken = false; asked.length = 0;
    const found = await read(), first = asked.length;
    assert.deepEqual([found.state, found.errorCode, found.source], ["ok", null, source]);
    if (value) assert.deepEqual(JSON.parse(JSON.stringify(found.value)), value);
    assert.deepEqual([first > 0, (await read()).state, asked.length], [true, "ok", first]);
  });
}

// 地盤の住所には場所が、住所検索の住所には探した字が入る。答えは計測や控えへ渡りうるので、読めたときも、どの欄にも入れない
const HIDDEN = ["139.7996", "35.6719", "position=", "まぼろし", encodeURIComponent("まぼろし"), "https://"];
test("読めた答えと「無い」の、どの欄にも、頼んだ場所・探した字・住所が入らない", async () => {
  const groundOf = async (readOutside) => { const ground = page.KonjakuGround.createGround({ readOutside }); return [await ground.findSoilAt(POINT), await ground.findForecastAt(POINT)]; }, searchOf = (readOutside) => page.KonjakuGsiAddressSearch.createGsiAddressSearch({ readOutside }).searchAddress("まぼろし");
  const rawOf = (readOutside) => readOutside(`https://example.test/?position=139.7996,35.6719&q=${encodeURIComponent("まぼろし")}`, { source: "soil", isNotFound: ({ status }) => status === 404 });
  // 市区町村の表は配信元の物で、場所を送らない。頼んだ住所には数えない
  const nameOf = (table) => (readOutside) => page.KonjakuGsiPlaceName.createGsiPlaceName({ readOutside: (url, options) => (url.startsWith("./data/") ? readOutsideWith(table)(url, options) : readOutside(url, options)) }).findAt(POINT);
  const cities = reply({ muni: { 13108: "江東区" } }), named = reply({ results: { muniCd: "13108", lv01Nm: "豊洲三丁目" } });
  for (const [name, read, answer, states] of [
    ["読む口・読めた", rawOf, reply({ a: 1 }), ["ok"]], ["読む口・無い", rawOf, reply("", 404), ["absent"]],
    ["地盤と揺れ・読めた", groundOf, GROUND, ["ok", "ok"]], ["地盤と揺れ・無い", groundOf, NOT_FOUND, ["absent", "absent"]],
    ["住所・読めた", searchOf, SOURCES.addressSearch.good, ["ok"]], ["住所・0 件", searchOf, reply([]), ["empty"]],
    ["町名・読めた", nameOf(cities), named, ["ok"]], ["町名・表を読めない", nameOf(reply("", 503)), named, ["partial"]], ["町名・無い", nameOf(cities), reply({}), ["empty"]],
  ]) {
    const { asked, readOutside } = openWith(() => answer), found = await read(readOutside), text = JSON.stringify(found);
    assert.ok(asked.length && asked.every((url) => HIDDEN.some((part) => url.includes(part))), `${name}: 頼んだ住所に、隠す物が入っていない（この検査は何も見ていない）`);
    assert.deepEqual(found.state ? [found.state] : Object.values(found).map(({ state }) => state), states, name);
    assert.deepEqual(HIDDEN.filter((part) => text.includes(part)), [], name);
  }
});

test("地盤と揺れ: 印の付いた 404 だけが「無い」。片方だけでも決まり、片方だけ頼み直せる", async () => {
  const { asked, readOutside } = openWith((url) => (url.includes("sstrct") ? NOT_FOUND : reply("", 500))), ground = page.KonjakuGround.createGround({ readOutside }), soil = await ground.findSoilAt(POINT), forecast = await ground.findForecastAt(POINT);
  assert.deepEqual([soil.state, soil.errorCode, forecast.state, forecast.errorCode], ["absent", "notFound", "unreachable", "serverError"]);
  asked.length = 0;
  await ground.findForecastAt(POINT);
  assert.deepEqual(asked.map((url) => url.includes("sstrct")), [false], "読めなかったほうだけを、頼み直していない");
});

const GONE = reply("", 404), SHORT = reply("1,2\n3,4");
for (const [name, fine, rough, expected, count] of [
  ["細かい地図に無ければ、粗い地図の値", GONE, mapOf("3.25"), ["ok", null, null, 3.25], 2],
  ["測っていない印なら、粗い地図の値", mapOf("e"), mapOf("-1.5"), ["ok", null, null, -1.5], 2],
  ["どちらにも、測っていない印", mapOf("e"), mapOf("e"), ["empty", "noValue", null, null], 2],
  ["印と、地図が無いのと", mapOf("e"), GONE, ["empty", "noValue", null, null], 2],
  ["細かい地図が崩れていても、粗い地図の値", reply("<p>"), mapOf("3.25"), ["ok", null, null, 3.25], 2],
  ["崩れたのと、測っていない印とでは、「無い」と言わない", reply("<p>"), mapOf("e"), ["unreachable", null, "badResponse", null], 2],
  ["この点の行が無ければ、「無い」と言わない", SHORT, GONE, ["unreachable", null, "badResponse", null], 2],
  ["この点が数でなければ、「無い」と言わない", GONE, mapOf("?"), ["unreachable", null, "badResponse", null], 2],
  ["粗い地図に届かなければ、「無い」と言わない", mapOf("e"), reply("", 503), ["unreachable", null, "serverError", null], 2],
]) test(`標高: ${name}`, async () => {
  const { asked, readOutside } = openWith((url) => (url.includes("/dem5a/") ? fine : rough)), { state, reason, errorCode, value } = await openElevation(readOutside)(POINT);
  assert.deepEqual([state, reason, errorCode, value], expected);
  assert.equal(asked.length, count);
});

test("標高: 読めなかったわけが、控えの口を通っても残る", async () => {
  const { createFindElevation } = loadScript("infra/land.js", { sessionStorage: null }).KonjakuLand;
  const { state, errorCode } = await createFindElevation(async () => ({ state: "unreachable", value: null, evidence: null, errorCode: "timeout" }))(POINT);
  assert.deepEqual([state, errorCode], ["unreachable", "timeout"]);
});

test("標高の控え: 形は前と同じ。読めなかった物は控えない", async () => {
  const keep = async (answer) => {
    const kept = {};
    const { KonjakuLand } = loadScript("infra/land.js", { sessionStorage: { getItem: (key) => kept[key] ?? null, setItem: (key, text) => { kept[key] = text; } } });
    let asked = 0;
    const find = KonjakuLand.createFindElevation(async () => { asked++; return answer; });
    await Promise.all([find(POINT), find(POINT)]); await find(POINT);
    return { kept, asked };
  };
  const key = "konjaku:land:v2:35.67190,139.79960", head = '{"elevation":{"key":"elevation","label":"標高","method":"read",';
  const none = `${head}"evidence":{},"caveat":null,"ok":false,"state":"absent","value":null,"note":"この地点の標高データが無い"}}`;
  assert.deepEqual(await keep({ state: "ok", value: 3.25, evidence: { tile: "t", pixel: [1, 2, 3, 4], raw: "3.25", meshMeters: 5 } }),
    { kept: { [key]: `${head}"evidence":{"tile":"t","pixel":[1,2,3,4],"raw":"3.25","source":"5mメッシュ"},"caveat":null,"ok":true,"state":"ok","value":3.25}}` }, asked: 1 });
  for (const state of ["empty", "absent"]) assert.deepEqual(await keep({ state, value: null, evidence: null }), { kept: { [key]: none }, asked: 1 }, state);
  assert.deepEqual(await keep({ state: "unreachable", value: null, evidence: null }), { kept: {}, asked: 2 });
});

test("住所: 0 件は「当てはまる物が無い」。覚えて、もう頼まない", async () => {
  const { asked, readOutside } = openWith(() => reply([])), search = SOURCES.addressSearch.open(readOutside), { state, reason, errorCode } = await search();
  assert.deepEqual([state, reason, errorCode, (await search()).state, asked.length], ["empty", "noMatch", null, "empty", 1]);
});

test("住所: 位置が 1 件もおかしくない物でなければ、読めない形。覚えないので、次に探せば頼み直す", async () => {
  const place = (coordinates) => ({ properties: { title: "東京都江東区深川" }, geometry: { coordinates } });
  const { asked, readOutside } = openWith((url, n) => reply([place([999, 35]), ...(n === 1 ? [] : [place([139.8, 35.67])])])), search = SOURCES.addressSearch.open(readOutside);
  assert.equal((await search()).errorCode, "badResponse");
  assert.deepEqual([(await search()).value.length, asked.length], [1, 2]);
});

test("住所: 断られたら番号を、形が違えば形のことを言う", async () => {
  const { addressNote } = loadScript("text/words.js").KonjakuWords;
  for (const [answer, text] of [[reply("", 404), "サーバが 404 を返しました"], [reply("", 403), "サーバが 403 を返しました"], [reply("", 429), "サーバが 429 を返しました"], [reply("", 500), "サーバが 500 を返しました"],
    [fail(CUT), "通信できません"], [failBody(CUT), "通信できません"], [fail(LATE), "時間切れ"], [failBody(LATE), "時間切れ"], [reply("<p>"), "応答が一覧の形をしていません"], [reply({}), "応答が一覧の形をしていません"]])
    assert.equal(addressNote(await SOURCES.addressSearch.open(openWith(() => answer).readOutside)()), text);
});
