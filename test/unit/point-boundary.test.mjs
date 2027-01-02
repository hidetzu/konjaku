// 外との境で、地点の字と形が変わらないこと。URL、端末の控え、タブの控え、受け渡しの字、よそへの問い合わせを見る。
//
// 下の字は、決めて書いた物。いまのコードから作り直さない（作り直すと、形が変わっても気づけない）。
//   変わると、前に配ったリンクと、前から使っている人の保存した場所が読めなくなる。
// 相手にするのは、外に出る字と、外から来る字だけ。中の関数が地点をどう受け取るかには触れない。
//   読む部品も、画面の HTML に書いてある物を、その順で読む。
// 点は、小数 6 桁目が 5 の物を使う。きりのよい点や無作為の点では、丸め方が変わっても字が変わらない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext } from "node:vm";
import { loadScript, scriptsOf } from "./lib.mjs";

const TEXT = { TextEncoder, TextDecoder, atob, btoa };
const filesOf = (page) => scriptsOf(readFileSync(new URL(`../../public/${page}`, import.meta.url), "utf8"));
// 画面が target までに読む物のうち、target が使いうる計算の部品だけ
const loadFrom = (page, target, needs = [], globals = TEXT) => {
  const all = filesOf(page), end = all.indexOf(target);
  assert.ok(end >= 0, `${page} が ${target} を読んでいない`);
  return loadScript([...all.slice(0, end).filter((f) => f.startsWith("domain/") || needs.includes(f)), target], globals);
};
const createStore = (text = null) => ({ text, getItem() { return this.text; }, setItem(_, value) { this.text = value; } });

const Saved = loadFrom("take.html", "infra/saved/saved-places.js").KonjakuSaved;
const Place = loadFrom("index.html", "application/place/url.js").KonjakuPlaceArg;
const Start = loadFrom("index.html", "application/place/place.js").KonjakuPlace;
const read = (query) => Place.readPlace(new URLSearchParams(query));

// 端末の控え。いまの形、負の経緯度、名前や区分の無い古い行。点は丸めていない
const NOW = '{"lon":139.796705,"lat":35.655285,"name":"江東区 豊洲","value":"旧水部","meiji":"田","gloss":"もとは水面だった土地","at":1798615752951}';
const NEGATIVE = '{"lon":-151.215295,"lat":-33.856785,"name":null,"value":"台地･段丘","meiji":null,"gloss":null,"at":1798615752000}';
const OLD = '{"lon":139.5,"lat":35.61,"at":1798615751000}';
const KEPT = `[${NOW},${NEGATIVE},${OLD}]`;
const LINKS = ["?ll=35.65528,139.79671", "?ll=-33.85679,-151.21529", "?ll=35.61000,139.50000"];
// 受け渡しの中身。緯度が先で、5 桁の数
const PACKED = '[[35.65528,139.79671,"江東区 豊洲","旧水部",1798615752951,"田"],[-33.85679,-151.21529,null,"台地･段丘",1798615752000,null],[35.61,139.5,null,null,1798615751000,null]]';
const HANDED = "1" + Buffer.from(PACKED, "utf8").toString("base64url");

test("控えの 1 件から作るリンクは、緯度が先で、5 桁の字", () => {
  const { ok, list } = Saved.load(createStore(KEPT));
  assert.equal(ok, true);
  assert.deepEqual([...list].map((row) => Place.placeLink(row)), LINKS);
  assert.equal(Place.placeLink(list[0], true), `${LINKS[0]}&from=share`);
});

test("名前も区分も無い古い行も、丸めていない行も、読めて、書き直しても字が変わらない", () => {
  const store = createStore(KEPT), added = '{"lon":136.656305,"lat":36.561295,"name":null,"value":"台地･段丘","meiji":null,"gloss":null,"at":1798615760000}';
  assert.equal(Saved.update(store, (list) => Saved.add(list, JSON.parse(added))).ok, true);
  assert.equal(store.text, `[${added},${KEPT.slice(1)}`);
});

test("控えを受け渡しの字にすると、緯度が先で、5 桁の数になる", async () => {
  assert.equal(await Saved.toText([...Saved.load(createStore(KEPT)).list], null), HANDED);
});

test("前に渡した字は、いまも同じ場所として読める", async () => {
  const rows = [...await Saved.fromText(HANDED, null)];
  assert.deepEqual(rows.map((row) => Place.placeLink(row)), LINKS);
  assert.deepEqual(rows.map(({ lat, lon }) => [lat, lon]), [[35.65528, 139.79671], [-33.85679, -151.21529], [35.61, 139.5]]);
});

test("5 桁に丸めて渡した場所を、丸めていない控えに足し合わせても、増えない", async () => {
  const merged = Saved.merge([...Saved.load(createStore(KEPT)).list], await Saved.fromText(HANDED, null));
  assert.deepEqual([merged.added, merged.duplicated], [0, 3]);
  assert.equal(JSON.stringify(merged.list), KEPT);
});

test("リンクの場所は、読んで作り直すと、同じ字になる", () => {
  for (const link of LINKS) assert.equal(Place.mapUrl(read(link), null), `./${link}`);
  assert.equal(Place.mapUrl(read("?ll=35.655285,139.796705"), null), `./${LINKS[0]}`);
});

test("5 桁の字と同じ場所に見えても、数として書けていないリンクは読まない", () => {
  for (const ll of ["+35.65528,139.79671", "35.65528,139.79671 ", "1e-7,139.79671", "35.65528;139.79671", "139.79671,35.65528", "35.65528"])
    assert.equal(Place.readPlace({ ll }).state, "bad", ll);
});

// タブの控え（地図が、選んだ場所を覚えておく字）。丸めない
const TAB = '{"lat":35.655285,"lon":139.796705,"from":"map","ll":"35.65529,139.79671","mode":"map","open":true,"saved":false}';
test("タブの控えは、読んで書き直しても、丸めも並べ替えもしない", () => {
  for (const text of [TAB, TAB.replace("35.655285", "-33.856785").replace("139.796705", "-151.215295"), TAB.replace("139.796705", "139.5")]) {
    const start = Start.decideStart({ remembered: text, linked: read(""), navigationType: "navigate", modeNames: ["map"], wasOnList: false });
    assert.equal(start.isFromMemory, true, text);
    assert.deepEqual({ ...JSON.parse(Start.serializeMemory(start)), ll: "" }, { ...JSON.parse(text), ll: "" });
  }
});

test("くわしく画面から戻るとき、丸めていないタブの控えを、同じ場所と見分ける", () => {
  assert.equal(Place.mapUrl(read(LINKS[0]), TAB), "./");
  assert.equal(Place.mapUrl(read("?ll=35.65529,139.79671"), TAB), "./?ll=35.65529,139.79671");
});

// くわしく画面の入口の「部品を作る行」だけを動かして、くわしく画面を描く関数を受け取る
const createDeepOf = (page) => {
  const lines = readFileSync(new URL("../../public/entries/deep-entry.js", import.meta.url), "utf8").split("\n").filter((line) => line.startsWith("const "));
  assert.ok(lines.some((line) => line.startsWith("const drawDeep = ")), "入口の行を読めていない");
  return runInContext(`(() => { const KonjakuTelemetry = {}, { createGsiBasemap } = importedParts["infra/basemap/gsi-basemap.js"], { createTownFiles } = importedParts["infra/town/town-files.js"]; ${lines.join("\n")}\nreturn drawDeep; })()`, page);
};

// くわしく画面を、偽物の画面で動かして、よそへ頼む住所と、タブの控えの鍵を集める。よその返事は、どれも「無い」
const openDeep = async (query, isDone, kept = {}, reply = () => null) => {
  const asked = [], keys = [], links = [], fields = [];
  // どう触っても落ちない物。href に入れた字だけ覚える
  const createStub = () => {
    const kept = {};
    return new Proxy(function () {}, {
      get: (_, key) => key in kept ? kept[key] : key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]()
        : key === "then" ? undefined : (kept[key] = createStub()),
      set: (_, key, value) => { kept[key] = value; if (key === "href") links.push(String(value)); return true; },
      apply: () => createStub(),
    });
  };
  const tab = { getItem: (key) => kept[key] ?? null, setItem: (key, text) => { keys.push(key); fields.push(...Object.keys(JSON.parse(text)).map((field) => `${key} ${field}`)); }, removeItem: () => {} };
  // 入口の形のまま動かす。まわりの画面の部品だけは読まない
  const screens = ["pages/theme.js", "pages/back.js", "entries/deep-entry.js", "infra/measure/measure-send.js"];
  const page = loadScript(filesOf("deep.html").filter((f) => !screens.includes(f)), { navigator: {},
    ...TEXT, URL, URLSearchParams, AbortSignal, performance, setTimeout, clearTimeout, console, location: { search: query, href: "http://localhost/deep" + query },
    document: Object.assign(createStub(), { getElementById: () => null }), getComputedStyle: () => ({ fontSize: "16px" }), ResizeObserver: class { observe() {} },
    sessionStorage: tab, localStorage: tab, matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} },
    fetch: async (url) => {
      asked.push(String(url));
      const given = await reply(String(url), asked);
      if (given) return given;
      return String(url).startsWith("./data/") ? new Response(readFileSync(new URL(`../../public/${url}`, import.meta.url))) : new Response("{}", { status: 404 });
    },
  });
  // querySelector("#hazard") は「まだ無い」。ほかは在る
  const hidden = createStub(), root = new Proxy(hidden, { get: (t, key) => key === "querySelector" ? (q) => (q === "#hazard" ? null : createStub()) : hidden[key] });
  await createDeepOf(page)(root, page.KonjakuPlaceArg.readPlace(new URLSearchParams(query)), {});
  // そろうまで待つ。そろわなければ、3 秒で、集まった分を返す
  for (let i = 0; i < 300 && !isDone({ asked, keys, links }); i++) await new Promise((done) => setTimeout(done, 10));
  return { asked, keys, links, fields };
};

const GSI = "https://cyberjapandata.gsi.go.jp/xyz", LANDFORM = "https://maps.gsi.go.jp/xyz/experimental_landformclassification1";
for (const [query, { position, hazard, key, tiles }] of Object.entries({
  "?ll=35.655285,139.796705": { position: "139.796705,35.655285", hazard: "35.655285,139.796705", key: "35.65528,139.79671", tiles: { 16: "58217/25812", 15: "29108/12906", 14: "14554/6453", 13: "7277/3226" } },
  "?ll=-33.856785,-151.215295": { position: "-151.215295,-33.856785", hazard: "-33.856785,-151.215295", key: "-33.85679,-151.21529", tiles: { 16: "5240/39325", 15: "2620/19662", 14: "1310/9831", 13: "655/4915" } },
})) test(`くわしく画面がよそへ頼む住所と、タブの控えの鍵（${query}）`, async () => {
  const wanted = [`${GSI}/swale/16/${tiles[16]}.png`, `${LANDFORM}/16/${tiles[16]}.geojson`, `${LANDFORM}/13/${tiles[13]}.geojson`,
    `${GSI}/dem5a/15/${tiles[15]}.txt`, `${GSI}/dem/14/${tiles[14]}.txt`, `${GSI}/ort_old10/16/${tiles[16]}.png`, `${GSI}/gazo1/16/${tiles[16]}.jpg`];
  const link = `https://disaportal.gsi.go.jp/maps/index.html?ll=${hazard}&z=15`, isJshis = (url) => url.includes("j-shis");
  const { asked, keys, links, fields } = await openDeep(query, (got) =>
    wanted.every((url) => got.asked.includes(url)) && got.asked.filter(isJshis).length === 2 && got.keys.length >= 4 && got.links.includes(link));
  assert.deepEqual(wanted.filter((url) => !asked.includes(url)), [], `頼んでいない住所が在る。頼んだのは ${asked.join(" ")}`);
  assert.deepEqual(asked.filter(isJshis).map((url) => url.slice(url.indexOf("?"))), Array(2).fill(`?position=${position}&epsg=4612`));
  assert.ok(links.includes(link), `ハザードマップの行き先が違う: ${links.join(" ")}`);
  assert.deepEqual(asked.filter((url) => !url.startsWith("https://") && !url.startsWith("./data/")), [], "住所の形でない物を頼んでいる");
  assert.deepEqual([...new Set(fields)].filter((field) => field.includes(":v3:")).sort(), ["landCover", "landform", "photoHistory"].map((field) => `konjaku:land:v3:${key} ${field}`));
  assert.deepEqual([...new Set(keys)].sort(), [`konjaku:land:v2:${key}`, `konjaku:land:v3:${key}`]);
});

test("くわしく画面は、地盤と揺れの 2 つを、並べて頼む", async () => {
  const isJshis = (url) => url.includes("j-shis"), seen = [];
  await openDeep("?ll=35.655285,139.796705", () => seen.length === 2, {}, async (url, all) => {
    if (!isJshis(url)) return null;
    await new Promise((done) => setTimeout(done, 50));
    seen.push(all.filter(isJshis).length);   // 返すまでに、いくつ頼まれていたか
    return null;
  });
  assert.deepEqual(seen, [2, 2], "片方の返事を待ってから、もう片方を頼んでいる");
});

const isPhoto = (url) => /\/xyz\/(ort_|gazo)/.test(url), isLandCover = (url) => url.includes("/xyz/swale/16/");
const timeOut = () => { throw Object.assign(new Error("時間切れ"), { name: "TimeoutError" }); };   // 読む口が、自動では頼み直さないわけ
test("くわしく画面は、明治期の返事を待ってから、写真を頼む。読めなくても、写真は頼む", async () => {
  const log = [];
  const { asked } = await openDeep("?ll=35.655285,139.796705", (got) => got.asked.filter(isPhoto).length >= 7, {}, async (url, all) => {
    if (isPhoto(url)) log.push("写真");
    if (!isLandCover(url) || all.filter(isLandCover).length > 1) return null;
    await new Promise((done) => setTimeout(done, 60));
    log.push("明治期の返事");
    return timeOut();
  });
  assert.deepEqual([log[0], log.filter((line) => line === "写真").length, asked.filter(isPhoto).length], ["明治期の返事", 7, 7]);
});

// 1 回目がだめな物を、画面が黙ってもう一度頼むと、見出しと節が別々の答えを言う
test("くわしく画面は、読めなかった物を、黙ってもう一度頼まない", async () => {
  const isElevation = (url) => url.includes("/xyz/dem");
  // 一帯は、数えるために、この場所の 1 枚も自分で読む
  for (const [name, isTarget, count] of [["写真", isPhoto, 7], ["標高", isElevation, 1], ["明治期の、この場所の 1 枚", (url) => url.endsWith("/swale/16/58217/25812.png"), 2]]) {
    const { asked } = await openDeep("?ll=35.655285,139.796705", () => false, {}, (url) => (isTarget(url) ? timeOut() : null));
    assert.equal(asked.filter(isTarget).length, count, name);
  }
});

// 地図画面の入口を、つなぐ所まで動かして、画面が受け取る部品を 1 つ取る。画面は作らない。reply が何も返さなければ「無い」
const createIndexPart = (name, reply = () => null) => {
  const lines = readFileSync(new URL("../../public/entries/index-entry.js", import.meta.url), "utf8").split("\n").filter((line) => /^(?:const |KonjakuMapWiring\.start\()/.test(line)), asked = [];
  let given = null;
  const page = loadScript([...filesOf("index.html").filter((f) => (f.startsWith("application/") || f.startsWith("infra/")) && f !== "infra/measure/measure-send.js"), "pages/map-wiring.js"], { ...TEXT, URL, AbortSignal, console, performance, setTimeout, clearTimeout,
    KonjakuTop: { start: (parts) => { given = parts; } },
    sessionStorage: createStore(), localStorage: createStore(), location: { search: "" }, fetch: async (url) => { asked.push(String(url)); return await reply(String(url)) ?? new Response("{}", { status: 404 }); } });
  runInContext(`(() => { const KonjakuTelemetry = {}, writeTheme = null, createGsiBasemap = () => null; ${lines.join("\n")} })()`, page);
  assert.ok(given?.[name], `画面に ${name} が渡っていない`);
  return { asked, ask: given[name] };
};

test("保存に書き足すための部品は、写真を頼まない。答えを出す部品は、同じ場所で 7 年代を頼む", async () => {
  const countPhotos = async (name) => {
    const { asked, ask } = createIndexPart(name);
    await ask({ lon: 139.796705, lat: 35.655285 }).done;
    assert.ok(asked.some(isLandCover), `${name}: 明治期を頼んでいない（この検査が何も見ていない）`);
    return asked.filter(isPhoto).length;
  };
  assert.deepEqual([await countPhotos("answerLand"), await countPhotos("answerPoint")], [0, 7]);
});

// 同じ絵は、読む口の側でも 1 回にまとまる。外への本数では見えないので、読む口を呼んだ数で見る
test("同じ場所の写真を、読んでいる途中でもう一度聞いても、写真を読む口は 1 度分しか呼ばない", async () => {
  const { createTabCache, mergeRequests } = loadScript("infra/tab-cache.js").KonjakuTabCache, { createLandAnswers } = loadScript("application/land/answer-point.js").KonjakuAnswerPoint;
  let count = 0;
  const readNone = async () => { count++; return { state: "absent", value: null, reason: "noTile" }; }, photos = { findAt: readNone };
  const { answerPhotoHistory } = createLandAnswers({ landforms: {}, landCovers: {}, photos, keep: createTabCache(createStore), mergeRequests }), point = { lon: 139.796705, lat: 35.655285 };
  await answerPhotoHistory(point);
  const once = count; count = 0;
  await Promise.all([answerPhotoHistory(point), answerPhotoHistory(point)]);
  assert.deepEqual([once, count], [7, 7]);
});

test("地図画面は、明治期がいつまでも届かなくても、写真を頼み、選べるかを言う", async () => {
  const { asked, ask } = createIndexPart("answerPoint", (url) => (isLandCover(url) ? new Promise(() => {}) : null)), updates = [];
  ask({ lon: 139.796705, lat: 35.655285 }, { onUpdate: ({ availability }) => { updates.push({ ...availability }); } });
  for (let i = 0; i < 100 && !updates.at(-1)?.photo; i++) await new Promise((done) => setTimeout(done, 5));
  assert.ok(asked.some(isLandCover), "明治期を頼んでいない（この検査が何も見ていない）");
  assert.deepEqual([asked.filter(isPhoto).length, updates.at(-1)?.landCover, updates.at(-1)?.photo], [7, null, "absent"]);
});

test("地図画面とくわしく画面は、1 点の答えを同じ部品で作る（控えも同じ所を使う）", () => {
  const linesOf = (file) => readFileSync(new URL(`../../public/${file}`, import.meta.url), "utf8").split("\n");
  const makers = ["map", "deep"].map((name) => linesOf(`pages/${name}-wiring.js`).filter((line) => line.includes("createLandAnswers(")).map((line) => line.trim().replace(/^const \{[^}]*\} = /, "")));
  assert.deepEqual(makers, Array(2).fill(["KonjakuAnswerPoint.createLandAnswers({ landforms, landCovers, photos, keep, mergeRequests });"]));
  // 渡す物も、2 つの入口で同じ。ほかの所で、控えに包んだり、答えを作ったりしない
  const partsOf = (page) => linesOf(`entries/${page}`).filter((line) => /createTabCache\(|createGsiLandCover\(|createGsiPhotos\(/.test(line));
  assert.equal(partsOf("index-entry.js").length, 3);
  assert.deepEqual(partsOf("index-entry.js"), partsOf("deep-entry.js"));
  for (const file of ["entries/index-entry.js", "pages/map-wiring.js", "entries/deep-entry.js", "pages/deep-wiring.js"]) assert.doesNotMatch(linesOf(file).join("\n"), /\bkeep\("|createAnswer(?:Landform|PhotoHistory|Border)\(/, file);
  // 写真を頼まない口は、2 つの画面で同じ。くわしく画面の写真は、画面が自分で頼む
  assert.ok(linesOf("pages/deep-wiring.js").some((line) => line.startsWith("    answerPoint: answerLand,")));
});

test("くわしく画面は、控えの明治期から、読んだ所の記録が欠けていても、写真まで読み進む", async () => {
  const landCover = { state: "ok", value: { key: "paddy", displayKey: "paddy", isLine: false } }, tile = `${GSI}/swale/16/58217/25812.png`;
  for (const evidence of [undefined, null, {}, { pixel: [58217, 25812, 54, 114] }, { tile }, { tile, pixel: null }, { tile, pixel: [58217] }]) {
    const { asked } = await openDeep("?ll=35.655285,139.796705", (got) => got.asked.some((url) => url.includes("/gazo1/")), { "konjaku:land:v3:35.65528,139.79671": JSON.stringify({ landCover: { ...landCover, evidence } }) });
    assert.ok(asked.some((url) => url.includes("/gazo1/")), JSON.stringify(evidence));
  }
});
