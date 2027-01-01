// 実描画 — 答えの板。場所を移ったあとの板が、その場所を初めから開いた板と同じこと。待つあいだは、前の答えを丸ごと残すこと。
//
// 国土地理院には行かない。地形分類と明治期の返事は、場所（経度）ごとに決めてある。境目は、初めの場所と「区分が在る場所」にだけ在る。
import { NEXT_BASE, must, photoPng, eraRoute, ERA_TILE_IDS, fakePart, mustUseFake } from "../lib.mjs";
import { LANDFORM, LAND_COVER, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";

const START = [35.6553, 139.7967];
const PLACES = {
  "区分が在る場所": { point: [35.6553, 139.8967], land: 200, answer: "台地", canShare: true },
  "区分の無い場所": { point: [35.6553, 139.9967], land: 404, answer: "まだ分類できていません" },
  "地形を読めない場所": { point: [35.6553, 140.0967], land: 500, answer: "うまく読み込めませんでした" },
  "どちらも読めない場所": { point: [35.6553, 140.1967], land: 500, cover: 500, answer: "うまく読み込めませんでした" },
};
const ALLOW = { "access-control-allow-origin": "*" };
const landOf = (code) => JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code },
  geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } }] });
// タイルの真ん中の経度から、どの場所の返事かを決める。粗い地図のタイルは広いので、その幅の半分まで
const placeOf = (url) => {
  const [, z, x] = url.match(/\/(\d+)\/(\d+)\/\d+\.\w+(?:\?.*)?$/).map(Number), lon = (x + .5) / 2 ** z * 360 - 180;
  return Object.values(PLACES).find(({ point }) => Math.abs(point[1] - lon) < Math.max(.01, 180 / 2 ** z));
};
const setup = async (page) => {
  page.held = null;
  await page.route((url) => url.hostname.endsWith("gsi.go.jp"), (route) => route.abort());
  for (const id of [...ERA_TILE_IDS, "pale"])
    await page.route(eraRoute(id), (route) => route.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
  await page.route(eraRoute("swale"), (route) => route.fulfill({ status: placeOf(route.request().url())?.cover ?? 404, headers: ALLOW, body: "" }));
  await page.route(/landformclassification.*\.geojson/, async (route) => {
    const place = placeOf(route.request().url()), status = place?.land ?? 200;
    if (place) await page.held;
    await route.fulfill({ status, contentType: "application/json", headers: ALLOW, body: status === 200 ? landOf(place ? "10301" : "10501") : "" });
  });
  await fakePart(page, "/pages/top.js", "start", "answerBorder");
  await page.addInitScript((borders) => {
    const distanceAt = (lon) => borders.find((border) => Math.abs(lon - border.lon) < .001)?.distance;
    // 境目を頼まない場所を初めから開いたときは、呼ばれない。境目の在る場所の画面にだけ入れる
    if (distanceAt(+new URLSearchParams(location.search).get("ll").split(",")[1])) fakes.answerBorder.run = async ({ lon, lat }) => {
      const distance = distanceAt(lon);
      await globalThis.heldBorder;
      return !distance ? { state: "empty", reason: "noBorderWithin", value: null }
        : { state: "ok", reason: null, value: { from: { key: "formerWater" }, to: { key: "waterBody" }, displacement: { distance, direction: "E" }, point: { lon: lon + distance / 90000, lat } } };
    };
    // 見えている字と、押せる物の行き先。名乗りは、来かたで違うので入れない
    globalThis.seePanel = () => {
      const isVisible = (e) => e.checkVisibility({ visibilityProperty: true }), panel = {};
      for (const id of ["kickNote", "say", "glossSrc", "gloss", "sub", "glossNote", "edgeText", "legend", "story", "name", "meijiRow", "photoRow", "save", "share", "tall", "deepLink"]) {
        const e = document.getElementById(id);
        panel[id] = isVisible(e) ? `${e.innerText} ${e.getAttribute("href") ?? ""}`.trim() : null;
      }
      return { ...panel, isRowSelected: document.getElementById("edge").hasAttribute("aria-current"), rings: [...document.querySelectorAll(".edge-mark .near-dot")].filter(isVisible).length };
    };
  }, [{ lon: START[1], distance: 60 }, { lon: PLACES["区分が在る場所"].point[1], distance: 90 }]);
};
const waitUntil = (page, condition, label, arg) => page.waitForFunction(condition, arg, { timeout: 15000 }).catch(() => { throw new Error(`${label}にならないまま 15 秒たった`); });
const answered = (page, text) => waitUntil(page, (text) => document.getElementById("gloss").textContent.includes(text), `「${text}」と答えた状態`, text);
const pressHere = async (page, [lat, lon]) => {
  await page.evaluate(([latitude, longitude]) => Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), [lat, lon]);
  await page.click("#here");
};
// 写真の答えが、いちばんあとに届く。そこまで待ってから、狭い幅では説明を上げて見る
const panelOf = async (page) => {
  await waitUntil(page, () => !document.getElementById("photoRow").hidden || document.querySelector("#eras .era"), "写真の答えが届いた状態");
  await page.waitForTimeout(300);   // 境目の輪が置かれるまで
  await page.evaluate(() => { document.getElementById("why").open = true; if (document.getElementById("app").dataset.tall === "map") document.getElementById("pin").click(); });
  if (await page.locator("#tall").isVisible() && await page.getAttribute("#tall", "aria-expanded") === "false") await page.click("#tall");
  return page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(seePanel())))));
};
const start = async (page) => {
  await waitUntil(page, () => document.getElementById("edgeText").textContent.includes("60m"), "初めの場所の境目が届いた状態");
  await panelOf(page);
  await waitUntil(page, () => seePanel().rings === 1, "境目の輪が出た状態");
  await page.evaluate(() => document.getElementById("edge").setAttribute("aria-current", "true"));   // 輪を押して、行を選んだときと同じ
};

export const CASES = [];
const add = (name, width, check, prepare = setup) => CASES.push({ name: `答えの板: ${name}（${width}px）`, path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width, height: 800 }, setup: prepare,
  check: async (page) => { const seen = await check(page); must(await mustUseFake(page, "answerBorder"), "境目の答えを、作り物に替えていない"); return seen; } });

for (const width of [1280, 390]) add("移ったあとは、その場所を初めから開いた板と同じ。前の場所の物を残さない", width, async (page) => {
  for (const [i, [name, { point, answer, canShare = false }]] of Object.entries(PLACES).entries()) {
    if (i) { await page.evaluate(() => sessionStorage.clear()); await page.goto(`${NEXT_BASE}/?ll=${START}`); }
    await start(page);
    await pressHere(page, point); await answered(page, answer);
    const moved = await panelOf(page);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`${NEXT_BASE}/?ll=${point}`); await answered(page, answer);
    const opened = await panelOf(page), rest = Object.keys(opened).filter((key) => moved[key] !== opened[key]);
    must(!rest.length, `${name}へ移ったあとが、初めから開いた板と違う: ${rest.map((key) => `${key} は「${moved[key]}」、初めからなら「${opened[key]}」`).join(" ／ ")}`);
    must((moved.share !== null) === canShare, `${name}で、「共有」が${canShare ? "出ない" : "出ている"}`);
  }
  return `${Object.keys(PLACES).length} つの場所で同じ`;
});

add("次の答えを待つあいだは、名乗りも見出しも行き先も前の場所のまま。答えと一緒に替わる", 1280, async (page) => {
  await start(page);
  const see = () => page.evaluate(() => ({ origin: document.getElementById("kickText").textContent, answer: document.getElementById("gloss").textContent, link: document.getElementById("deepLink").href, pin: document.getElementById("pin").getAttribute("aria-label") }));
  const before = await see(), { point, answer } = PLACES["区分が在る場所"];
  let release; page.held = new Promise((done) => { release = done; });
  await pressHere(page, point);
  await waitUntil(page, () => document.getElementById("pin").getAttribute("aria-label") === "いまいる場所", "次の場所を調べ始めた状態");
  const waiting = await see();
  must(["origin", "answer", "link"].every((key) => waiting[key] === before[key]), `答えを待つあいだに、板の一部だけ替わった: ${JSON.stringify([before, waiting])}`);
  release(); await answered(page, answer);
  const after = await see();
  must(after.origin === "いまいる場所" && after.link !== before.link, `答えが出たのに、名乗りか行き先が前のまま: ${JSON.stringify(after)}`);
  return `「${before.origin}」→「${after.origin}」`;
});

add("答えを待つあいだに、板の高さを替えるボタンへ移した焦点は、答えが届いても外れない", 390, async (page) => {
  await start(page);
  const { point, answer } = PLACES["区分が在る場所"];
  let release; page.held = new Promise((done) => { release = done; });
  await pressHere(page, point);
  await waitUntil(page, () => document.getElementById("pin").getAttribute("aria-label") === "いまいる場所", "次の場所を調べ始めた状態");
  await page.focus("#tall");
  must(await page.evaluate(() => document.activeElement.id) === "tall", "待つあいだに、ボタンへ焦点を移せていない");
  release(); await answered(page, answer);
  const focused = await page.evaluate(() => document.activeElement.id);
  must(focused === "tall", `答えが届いたら、焦点が ${focused || "どこにも無い所"} へ移った`);
  return "焦点はボタンのまま";
});

add("「近く」の見出しは、場所が替わるたびに 1 度ずつ読み上げる。地形を読めない場所では、断りが最後に残る", 1280, async (page) => {
  await start(page);
  await page.evaluate(() => { globalThis.spoken = []; new MutationObserver(() => spoken.push(document.getElementById("voice").textContent)).observe(document.getElementById("voice"), { childList: true }); });
  // 帯は、席が入れ替わってから 0.3 秒、押しを受けない
  await page.waitForTimeout(400); await page.click("#modes [data-mode=near]");
  await answered(page, "東へ 60m 先");
  const first = await page.textContent("#gloss");
  await pressHere(page, PLACES["区分が在る場所"].point);
  await answered(page, "東へ 90m 先");
  const heads = [first, await page.textContent("#gloss")], counts = await page.evaluate((heads) => heads.map((head) => spoken.filter((text) => text === head).length), heads);
  must(counts.every((count) => count === 1), `読み上げた数が 1 度ずつでない: ${counts}`);
  await pressHere(page, PLACES["地形を読めない場所"].point);
  await waitUntil(page, () => spoken.some((text) => text.endsWith("もう一度お試しください")), "断りを読み上げた状態");
  await answered(page, "うまく読み込めませんでした"); await page.waitForTimeout(300);   // あとから上書きする物が無いか
  const last = await page.evaluate(() => spoken.at(-1));
  must(last.endsWith("もう一度お試しください"), `最後に残ったのが断りでない: ${last}`);
  return [...heads, last].join(" → ");
});

add("「明治期」で近い昔の水面が見つかると、見出しをもう 1 度読み上げ、あとから境目が届いても消えない", 1280, async (page) => {
  await answered(page, "扇状地");
  await page.evaluate(() => { globalThis.spoken = []; new MutationObserver(() => spoken.push(document.getElementById("voice").textContent)).observe(document.getElementById("voice"), { childList: true }); });
  // 帯は、席が入れ替わってから少しのあいだ、押しを受けない。替わるまで押す
  const toMode = (mode) => waitUntil(page, (mode) => document.getElementById("app").dataset.mode === mode || void document.querySelector(`#modes [data-mode=${mode}]`).click(), `見かたが ${mode} の状態`, mode);
  await toMode("meiji");
  await waitUntil(page, () => document.getElementById("sub").textContent.startsWith("東へ"), "近い昔の水面が出た状態");
  const line = await page.textContent("#sub");
  await waitUntil(page, (line) => spoken.at(-1)?.includes(line), "近い昔の水面を読み上げた状態", line);
  await page.evaluate(() => { globalThis.releaseBorder(); return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
  const after = await page.textContent("#sub");
  must(after === line, `境目が届いたら、「${line}」が「${after}」になった`);
  await toMode("map"); await waitUntil(page, () => document.getElementById("edgeText").textContent.includes("60m"), "境目が届いた状態");
  return line;
}, async (page) => {
  await setup(page);
  await page.addInitScript(() => { globalThis.heldBorder = new Promise((done) => { globalThis.releaseBorder = done; }); });
  // どの 1 枚も、「ここ」の少し東だけが水面
  const tile = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.fillStyle = "rgb(147,200,254)"; g.fillRect(100, 0, 20, 256); return c.toDataURL("image/png").split(",")[1]; });
  await page.route(eraRoute("swale"), (route) => route.fulfill({ status: 200, contentType: "image/png", headers: ALLOW, body: Buffer.from(tile, "base64") }));
});

// 届く順の全部は、計算の検査が見る。ここでは、読み上げの欄に本当に 1 回だけ書かれることを見る。同じ処理の中で上書きした字も拾う
const AGAIN = "少し待って、もう一度お試しください", WATER = "ここは 河川・湖沼・海面 でした", LAND = { artificialLandform: "absent", landCover: LAND_COVER.openWater, photos: "absent", elevation: 3 };
const NEXT = [35.6553, 139.9], UNREAD_LAND = { places: [createPlace("地形を読めない場所", START.join(), { ...LAND, landform: { error: "serverError" } }), createPlace("次の場所", NEXT.join(), { ...LAND, landform: LANDFORM.terrace })], addresses: { "無い町": [] } };
const watchVoice = (page) => page.addInitScript(() => { globalThis.spoken = []; addEventListener("DOMContentLoaded", () => new MutationObserver((changes) => {
  for (const { addedNodes } of changes) for (const node of addedNodes) spoken.push(node.textContent);
}).observe(document.getElementById("voice"), { childList: true })); });
const mustSpeak = async (page, expected, when) => { const spoken = await page.evaluate(() => globalThis.spoken); must(JSON.stringify(spoken) === JSON.stringify(expected), `${when}、読み上げの欄に書かれた字が違う: ${JSON.stringify(spoken)}`); };
for (const last of ["landform.findAt", "landCover.findAt"]) CASES.push(withFakeLand(UNREAD_LAND, {
  name: `地形を読めないとき、${last.startsWith("landform") ? "地形" : "明治期"}があとに届いても、読み上げの欄には、見出しと断りが 1 回だけ書かれる。もう一度検索しても、断りは読み直さない`,
  path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page, replies) { page.held = replies.hold(last); await watchVoice(page); },
  async check(page, _requests, replies) {
    const NOT_FOUND = "その名前では見つかりませんでした";
    await replies.waitForEnd({ isHeldFine: true }); await mustSpeak(page, [], "片方を待つあいだ");
    page.held.release(); await replies.waitForEnd(); await mustSpeak(page, [`${WATER}。${AGAIN}`], "両方届いたあと");
    for (let i = 0; i < 2; i++) { await page.fill("#q", "無い町"); await page.press("#q", "Enter"); await replies.waitForEnd(); }
    await mustSpeak(page, [`${WATER}。${AGAIN}`, NOT_FOUND, NOT_FOUND], "2 回検索したあと");
    return `${WATER}。${AGAIN}`;
  },
}));
CASES.push(withFakeLand(UNREAD_LAND, {
  name: "現在地を待つあいだに地形を読めなくても、見えていない断りは読み上げない。現在地が届いて、次の場所の答えが出ても",
  path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page, replies) {
    page.held = replies.hold("landform.findAt"); await watchVoice(page);
    await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (done) => { globalThis.arrive = done; }; });
  },
  async check(page, _requests, replies) {
    const WAITING = "いまいる場所を調べています";
    await replies.waitForEnd({ isHeldFine: true }); await page.click("#here");
    page.held.release(); await replies.waitForEnd(); await mustSpeak(page, [WAITING, WATER], "現在地を待つあいだ");
    await page.evaluate(([latitude, longitude]) => globalThis.arrive({ coords: { latitude, longitude } }), NEXT); await replies.waitForEnd();
    const spoken = await page.evaluate(() => globalThis.spoken);
    must(spoken.length === 3 && spoken[2].startsWith(WATER) && !spoken[2].includes(AGAIN), `次の場所の読み上げが違う: ${JSON.stringify(spoken)}`);
    return spoken.join(" → ");
  },
}));
CASES.push(withFakeLand({ ...UNREAD_LAND, places: [createPlace("地形を読めない場所", START.join(), { ...LAND, photos: "ok", landform: { error: "serverError" } })] }, {
  name: "地形を読めず、明治期を待つあいだに「写真」へ替えても、断りは年代に続けて 1 度読まれる",
  path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page, replies) { page.held = replies.hold("landCover.findAt"); await watchVoice(page); },
  async check(page, _requests, replies) {
    const PHOTO = "空中写真 1936–42（陸軍撮影）";
    await replies.waitForEnd({ isHeldFine: true }); await mustSpeak(page, [], "明治期を待つあいだ");
    await page.click("#modes [data-mode=photo]"); await replies.waitForEnd({ isHeldFine: true });
    const last = await page.evaluate(() => spoken.at(-1)); must(last === `${PHOTO}。${AGAIN}`, `「写真」へ替えたあとの読み上げが違う: ${last}`);
    page.held.release(); await replies.waitForEnd();
    must(await page.evaluate(() => spoken.at(-1)) === last, "明治期が届いたら、また読んだ");
    return last;
  },
}));
