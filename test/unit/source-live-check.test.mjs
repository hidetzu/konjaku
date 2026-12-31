// 外のデータを本当に読みに行く検査（週 1 回）が、赤になるべきときに赤になり、頼みすぎないこと。外へは出ない。返事は手で書いた物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { REQUEST_COUNT, watch } from "../source-live-check.mjs";
import { toColors } from "../png.mjs";

const SIZE = 256, WIDE = SIZE * 4;
const chunk = (name, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(name, 4, "latin1"); return Buffer.concat([head, data, Buffer.alloc(4)]); };
// colorAt は (x, y) → 赤・緑・青・透明度。filterOf は、行ごとの詰め方の番号
const toPng = (colorAt, { filterOf = () => 0, colorType = 6 } = {}) => {
  const raw = Array.from({ length: SIZE }, (_, y) => Array.from({ length: SIZE }, (_, x) => colorAt(x, y)).flat()), lines = Buffer.alloc(SIZE * (WIDE + 1));
  for (const [y, row] of raw.entries()) {
    const kind = filterOf(y); lines[y * (WIDE + 1)] = kind;
    for (const [i, value] of row.entries()) {
      const left = row[i - 4] ?? 0, up = raw[y - 1]?.[i] ?? 0, corner = (i >= 4 && raw[y - 1]?.[i - 4]) || 0, sum = left + up - corner;
      const nearest = [left, up, corner].reduce((best, x) => (Math.abs(sum - x) < Math.abs(sum - best) ? x : best));
      lines[y * (WIDE + 1) + 1 + i] = value - [0, left, up, (left + up) >> 1, nearest][kind];
    }
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(SIZE); header.writeUInt32BE(SIZE, 4); header[8] = 8; header[9] = colorType;
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(lines)), chunk("IEND", Buffer.alloc(0))]);
};
const uneven = (x, y) => [(x * 7 + y * 3) % 256, (x * y) % 256, (x + y) % 256, 255 - (y % 2)];

test("PNG の読み方: 5 通りの詰め方のどれでも、元の色に戻る。形が違えば投げる", () => {
  assert.deepEqual(toColors(toPng(uneven, { filterOf: (y) => y % 5 })), Uint8Array.from(Array.from({ length: SIZE * SIZE }, (_, i) => uneven(i % SIZE, Math.floor(i / SIZE))).flat()));
  assert.throws(() => toColors(toPng(uneven, { colorType: 2 })));
  assert.throws(() => toColors(Buffer.from("<html>")));
});

// ---- 全部読めるときの返事 ----
const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const missing = () => new Response("", { status: 404 }), failed = () => new Response("", { status: 500 });
const EVERYWHERE = { type: "Polygon", coordinates: [[[130, 40], [145, 40], [145, 30], [130, 30], [130, 40]]] };
const face = (properties) => json({ features: [{ properties, geometry: EVERYWHERE }] });
const picture = (color) => { const png = toPng(color); return () => new Response(png); };
const PHOTO = picture(uneven), PADDY = picture(() => [251, 247, 176, 255]), JPEG = () => new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]));
const heights = (cell) => () => new Response(Array(SIZE).fill(Array(SIZE).fill(cell).join(",")).join("\n"));
const SOIL = { JNAME: "埋立地", ARV: "2.1" }, FORECAST = { T30_I45_PS: "0.9", T30_I50_PS: "0.7", T30_I55_PS: "0.3", T30_I60_PS: "0.05" };
const NOTHING_HERE = json({ error: { code: "NOT_FOUND" } }, 404);
const place = (title, coordinates = [139.7, 35.6]) => ({ properties: { title }, geometry: { coordinates } });
const FOUND = json([place("東京都渋谷区"), place("東京都渋谷区渋谷")]);

const LANDFORM = "https://maps.gsi.go.jp/xyz/experimental_landformclassification", TILES = "https://cyberjapandata.gsi.go.jp/xyz", SHIS = "https://www.j-shis.bosai.go.jp/map/api";
const SOIL_AT = `${SHIS}/sstrct/V2/meshinfo.geojson?position=`, FORECAST_AT = `${SHIS}/pshm/Y2024/AVR/TTL_MTTL/meshinfo.geojson?position=`;
const SEARCH = "https://msearch.gsi.go.jp/address-search/AddressSearch?q=";
// 頼んでよい住所の全部。検査の場所か言葉を替えたら、ここも手で替える
const GOOD = {
  [`${LANDFORM}1/16/58217/25812.geojson`]: face({ code: "10301" }),
  [`${LANDFORM}2/16/58217/25812.geojson`]: face({ code: "11014" }),
  [`${LANDFORM}1/16/58005/25657.geojson`]: missing,
  [`${LANDFORM}1/13/7250/3207.geojson`]: face({ code: "10301" }),
  [`${TILES}/swale/16/58217/25812.png`]: PADDY,
  [`${TILES}/swale/16/58005/25657.png`]: missing,
  ...Object.fromEntries(["ort_riku10", "ort_USA10", "ort_old10"].map((layer) => [`${TILES}/${layer}/16/58217/25812.png`, PHOTO])),
  ...Object.fromEntries(["gazo1", "gazo2", "gazo3", "gazo4"].map((layer) => [`${TILES}/${layer}/16/58217/25812.jpg`, JPEG])),
  [`${TILES}/ort_riku10/16/58005/25657.png`]: missing,
  [`${TILES}/dem5a/15/29107/12908.txt`]: heights("e"),
  [`${TILES}/dem/14/14553/6454.txt`]: heights("0.16"),
  [`${SOIL_AT}139.7967,35.6553&epsg=4612`]: json({ features: [{ properties: SOIL }] }),
  [`${FORECAST_AT}139.7967,35.6553&epsg=4612`]: json({ features: [{ properties: FORECAST }] }),
  [`${SOIL_AT}135,40&epsg=4612`]: NOTHING_HERE,
  [`${FORECAST_AT}135,40&epsg=4612`]: NOTHING_HERE,
  [`${SEARCH}%E6%B8%8B%E8%B0%B7`]: FOUND,
  [`${SEARCH}%E6%96%B0%E5%AE%BF`]: FOUND,
};
const URLS = Object.keys(GOOD), urlOf = (part) => { const found = URLS.filter((url) => url.includes(part)); assert.equal(found.length, 1, part); return found[0]; };

// 時計は進めず、待った長さと頼んだ住所を、起きた順に書き留める
const run = async (changes = {}) => {
  const events = [], lines = [], options = [], tries = new Map();
  let running = 0;
  const isGreen = await watch({
    fetch: async (url, given) => {
      assert.equal(running++, 0, "2 本を同時に頼んでいる");
      events.push(url); options.push(given); tries.set(url, (tries.get(url) ?? 0) + 1);
      await new Promise((done) => setImmediate(done));
      running--;
      assert.ok(GOOD[url], `決めていない住所へ頼んだ: ${url}`);
      return (changes[url] ?? GOOD[url])(tries.get(url));
    },
    sleep: async (ms) => { events.push(ms); }, log: (line) => lines.push(line),
  });
  const asked = events.filter((event) => typeof event === "string");
  return { isGreen, events, asked, options, lines, text: lines.join("\n"), longWaits: events.filter((event) => event === 60_000).length };
};

test("全部読めれば緑。決めた 22 本を 1 回ずつ、1.5 秒あけて、1 本ずつ頼む", async () => {
  const { isGreen, asked, events, options, text, longWaits } = await run();
  assert.equal(isGreen, true, text);
  assert.equal(REQUEST_COUNT, 22); assert.equal(asked.length, 22); assert.deepEqual([...asked].sort(), [...URLS].sort());
  assert.deepEqual([asked.filter((url) => new URL(url).host.endsWith(".gsi.go.jp")).length, asked.filter((url) => url.startsWith(SHIS)).length], [18, 4]);
  assert.equal(longWaits, 0); assert.deepEqual(events, asked.flatMap((url, i) => (i ? [1500, url] : [url])));
  // 名乗りも見出しも足さない。時間で切り、ほかの住所へ回されても付いて行かない
  for (const given of options) { assert.deepEqual(Object.keys(given).sort(), ["redirect", "signal"]); assert.equal(given.redirect, "manual"); assert.ok(given.signal instanceof AbortSignal); }
});

// [何が起きたか, 住所, 返事, 出るはずの字]
const CHANGED = [
  ["知らない番号", "tion1/16/58217", face({ code: "99999" }), "区分の表に無い番号 99999"],
  ["番号の項目が消えた", "tion1/13", face({ kind: "10301" }), "区分の番号が読めない"],
  ["面の並びが無い", "tion2/16", json({}), "読めない中身"],
  ["地形の、在るはずの物が 404", "tion1/16/58217", missing, "在るはずの地図が無い"],
  ["無いはずの所に地図が在る", "tion1/16/58005", face({ code: "10301" }), "無いはずの物が在る"],
  ["知らない色", "swale/16/58217", picture(() => [255, 0, 0, 255]), "凡例に無い色"],
  ["絵の形が違う", "swale/16/58217", () => new Response(toPng(uneven, { colorType: 2 })), "読めない中身"],
  ["写真が 404", "gazo2", missing, "在るはずの写真が無い"],
  ["写真が白紙", "ort_old10", picture(() => [255, 255, 255, 255]), "写真が白紙"],
  ["JPEG でない中身", "gazo3", () => new Response("<html>"), "読めない中身"],
  ["測っていない印が替わった", "dem5a", heights("x"), "5m ごとの地図が無いか、読めない"],
  ["その所だけ、印が替わった", "dem5a", () => new Response(`e\n${Array(SIZE).fill(Array(SIZE).fill("x").join(",")).join("\n")}`), "の印が e でない: x"],
  ["5m の地図が 404", "dem5a", missing, "5m ごとの地図が無いか、読めない"],
  ["5m の地図に数が在る", "dem5a", heights("3.2"), "の印が e でない: 3.2"],
  ["10m の地図にも数が無い", "dem/14", heights("e"), "10m ごとの地図に数が無い"],
  ["微地形の項目が消えた", "sstrct/V2/meshinfo.geojson?position=139", json({ features: [{ properties: { ...SOIL, JNAME: undefined } }] }), "微地形の名（JNAME）が無い"],
  ["増幅率の項目が消えた", "sstrct/V2/meshinfo.geojson?position=139", json({ features: [{ properties: { ...SOIL, ARV: undefined } }] }), "増幅率（ARV）が数でない"],
  ["見込みの 1 段が消えた", "Y2024/AVR/TTL_MTTL/meshinfo.geojson?position=139", json({ features: [{ properties: { ...FORECAST, T30_I60_PS: undefined } }] }), "読めない中身"],
  ["見込みが百分率に替わった", "Y2024/AVR/TTL_MTTL/meshinfo.geojson?position=139", json({ features: [{ properties: { ...FORECAST, T30_I45_PS: "90" } }] }), "見込みが、0 より大きく 1 までの数でない"],
  ["海の上の 404 に、印が無い", "sstrct/V2/meshinfo.geojson?position=135", json({}, 404), "断り方が替わった（404）"],
  ["在るはずの地盤が「無い」", "sstrct/V2/meshinfo.geojson?position=139", NOTHING_HERE, "在るはずの地盤が無い"],
  ["住所検索が 0 件", "%E6%B8%8B", json([]), "1 件より多く返るはず"],
  ["住所検索が 1 件", "%E6%B8%8B", json([place("渋谷")]), "1 件より多く返るはず"],
];
for (const [name, part, reply, said] of CHANGED) test(`形が替わった: ${name}。赤にして、頼み直さない`, async () => {
  const url = urlOf(part), { isGreen, asked, text, lines, longWaits } = await run({ [url]: reply });
  assert.equal(isGreen, false); assert.equal(longWaits, 0); assert.ok(text.includes(said), text);
  assert.deepEqual([lines.filter((line) => line.startsWith("✗")).length, lines.some((line) => line.startsWith("✗") && line.includes("形が替わった")), text.includes("届かない")], [1, true, false], text);
  assert.deepEqual([asked.length, asked.filter((other) => other === url).length], [REQUEST_COUNT - (part === "dem5a" && said.endsWith("3.2") ? 1 : 0), 1]);
});

// 空の値を、部品が 0 と読んでも、読めないと言っても、赤になる。わけの字は、部品の読み方で替わるので決めない
for (const [name, empty] of [["null", null], ["空の字", ""], ["空白だけの字", " "]]) test(`形が替わった: 増幅率や、見込みの 1 段が ${name}。赤にして、頼み直さない`, async () => {
  for (const [part, given, field] of [["sstrct/V2/meshinfo.geojson?position=139", SOIL, "ARV"], ...Object.keys(FORECAST).map((key) => ["TTL_MTTL/meshinfo.geojson?position=139", FORECAST, key])]) {
    const { isGreen, asked, text, longWaits } = await run({ [urlOf(part)]: json({ features: [{ properties: { ...given, [field]: empty } }] }) });
    assert.deepEqual([isGreen, asked.length, longWaits, text.includes("形が替わった"), text.includes("届かない")], [false, 22, 0, true, false], `${field}: ${text}`);
  }
});

test("形が替わった: 住所検索の返事が並びでないと、部品が自分で頼み直す 1 回だけで赤", async () => {
  const { isGreen, asked, text, longWaits } = await run({ [urlOf("%E6%B8%8B")]: json({}) });
  assert.deepEqual([isGreen, asked.length, longWaits, text.includes("形が替わった")], [false, 23, 0, true], text);
});

const timeout = () => { throw Object.assign(new Error("late"), { name: "TimeoutError" }); }, cut = () => { throw new TypeError("cut"); };
for (const [name, reply, said] of [["500", failed, "serverError 500"], ["時間切れ", timeout, "timeout"], ["つながらない", cut, "noConnection"]]) {
  test(`届かない（${name}）: 60 秒おいて 1 回だけ頼み直す。まだなら赤、読めたら緑`, async () => {
    const url = urlOf("gazo1"), still = await run({ [url]: reply });
    assert.deepEqual([still.isGreen, still.asked.length, still.asked.filter((other) => other === url).length, still.longWaits], [false, 23, 2, 1], still.text);
    assert.ok(still.text.includes(`届かない — ${said}`), still.text); assert.ok(!still.text.includes("形が替わった"));
    const later = await run({ [url]: (attempt) => (attempt > 1 ? JPEG() : reply()) });
    assert.deepEqual([later.isGreen, later.asked.length, later.longWaits], [true, 23, 1], later.text);
  });
}

test("頼んだ 1 本ごとに、相手のサーバー名・番号・返事までの秒を出す。間の待ちは入れず、遅くても赤にしない", async (t) => {
  let now = 0; t.mock.method(performance, "now", () => now);
  const url = urlOf("gazo1"), slow = () => { now += 7500; return JPEG(); };
  const { isGreen, asked, text, lines } = await run({ [url]: slow }), trips = [...text.matchAll(/([\w.-]+) (\d{3}) (\d+\.\d\d) 秒/g)];
  assert.equal(isGreen, true, text);
  assert.deepEqual(trips.map(([, host]) => host), asked.map((other) => new URL(other).host));
  assert.deepEqual(trips.filter(([, , , seconds]) => seconds !== "0.00").map(([, , , seconds]) => seconds), ["7.50"]);
  assert.ok(lines.some((line) => line.startsWith("✓ 写真 1974（豊洲）") && line.endsWith("［cyberjapandata.gsi.go.jp 200 7.50 秒］")), text);
  const lost = await run({ [url]: timeout });
  assert.equal(lost.text.match(/cyberjapandata\.gsi\.go\.jp 返事なし 0\.00 秒/g).length, 2, lost.text);
});

test("届かない: 標高の 2 枚目だけが届かなければ、2 枚目だけを頼み直す", async () => {
  const url = urlOf("dem/14"), { isGreen, asked } = await run({ [url]: (attempt) => (attempt > 1 ? GOOD[url]() : failed()) });
  assert.deepEqual([isGreen, asked.length, asked.at(-1)], [true, 23, url]);
});

test("届かない: 住所検索は、部品が自分で頼み直すので足さない。時間切れなら頼み直さない", async () => {
  const url = urlOf("%E6%B8%8B");
  for (const [reply, count] of [[failed, 23], [timeout, 22]]) { const { isGreen, asked, longWaits } = await run({ [url]: reply }); assert.deepEqual([isGreen, asked.length, longWaits], [false, count, 0]); }
});

const isShis = (url) => url.startsWith(SHIS);
for (const status of [403, 429]) test(`${status}: その組織には、別のサーバーにも、もう頼まない。頼み直しもしない。ほかの組織は見る`, async () => {
  const refused = () => new Response("", { status });
  // 国土地理院の、3 つのサーバーのどれが断っても同じ。数は、断られるまでに頼んだ本数と、頼まずにやめた件数
  for (const [part, count, held] of [["tion2/16", 2, 15], ["swale/16/58217", 5, 12], ["%E6%B8%8B", 17, 1]]) {
    const url = urlOf(part), { isGreen, asked, text, longWaits } = await run({ [url]: refused }), ofGsi = asked.filter((other) => !isShis(other));
    assert.deepEqual([isGreen, longWaits, ofGsi.length, ofGsi.at(-1), asked.filter(isShis).length], [false, 0, count, url, 4], text);
    // 住所検索は、断られた 1 件目も、部品の頼み直しを口が止めるので、字が付く
    assert.equal(text.match(/頼んでいない/g).length, held + (part.startsWith("%") ? 1 : 0), text); assert.ok(!text.includes("形が替わった"), text);
  }
  const { asked, longWaits, text } = await run({ [urlOf("sstrct/V2/meshinfo.geojson?position=139")]: refused });
  assert.deepEqual([asked.filter(isShis).length, asked.filter((url) => !isShis(url)).length, longWaits, text.match(/頼んでいない/g).length], [1, 18, 0, 3], text);
});

test("1 本も届かなくても、頼むのは 44 本まで", async () => {
  const { isGreen, asked, longWaits } = await run(Object.fromEntries(URLS.map((url) => [url, cut])));
  assert.deepEqual([isGreen, longWaits, asked.length], [false, 1, 42]);   // 標高の 2 枚目は、1 枚目が届かなければ頼まない
});

test("引数を渡したら、1 本も頼まずに止まる", () => {
  // 止まらなかったときも、外へは出さない
  const block = "data:text/javascript,globalThis.fetch=()=>{console.log('ASKED');throw new TypeError('blocked')}";
  const { status, stdout } = spawnSync(process.execPath, ["--import", block, new URL("../source-live-check.mjs", import.meta.url).pathname, "135,35"], { encoding: "utf8", timeout: 20_000 });
  assert.deepEqual([status, stdout.trim()], [1, "引数は取らない"]);
});

test("流すのは、週 1 回と手動のときだけ。本番に出す段は、これを待たない", () => {
  const folder = new URL("../../.github/workflows/", import.meta.url), found = [];
  for (const file of readdirSync(folder)) {
    const jobs = readFileSync(new URL(file, folder), "utf8").split(/^jobs:$/m)[1]?.split(/^(?= {2}[\w-]+:$)/m) ?? [];
    for (const job of jobs) {
      const code = job.replace(/^\s*#.*$/gm, "");
      if (code.includes("source-live-check")) found.push([file, code.trim().split("\n")[0], /^ {4}if: (.*)$/m.exec(code)?.[1]]);
      assert.doesNotMatch(/^ {4}needs: .*$/m.exec(code)?.[0] ?? "", /source-live/);
    }
  }
  assert.deepEqual(found, [["check.yml", "source-live:", "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'"]]);
});
