// 実描画 — 地図の下の帯の「近く」。画面につないだ全体を見る（印だけは walk.mjs、一覧だけは nearby-parts.mjs）。
//
// addFakeCase の件は、作り物の土地で流す。外から読む物（地形・明治期・写真・碑・散歩道）は LAND に書いた物で、近い順・方角・字・印は、本物が動く。
// addCase の件は、本物の入口のまま。碑と散歩道は配っているデータ。境目は、場所で決まる返事が要る所だけ、answerBorder を作り物に替える（同じ場所で答えを替えるので、地形の返事では作れない）。
import { crc32, deflateSync } from "node:zlib";
import { NEXT_BASE, must, watchTime, passTime, fakePart, mustUseFake, withMotion, pressTwice } from "../lib.mjs";
import { map, respondWith, tile, addCopyOf, annotation } from "../basemap-fake.mjs";
import { modesOnWay, pressSeat } from "../lib-map.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { sayNoMonument } from "../lib-page.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn, watchPress } from "../watch-drawn.mjs";
import { METERS_PER_DEGREE, metersPerPixel } from "../../map-math.mjs";

export const CASES = [];
const bundle = "/data/monument/all.json", path = "/data/walk.json";
const spot = { "深川": [35.672062, 139.799647], "富岡": [35.672062, 139.799647], "豊洲": [35.6553, 139.7967], besideStop: [35.6730, 139.7985], "東陽": [35.67355, 139.81303], "点線だけ": [35.67281, 139.80396],   // 番号 7 と 8 のまん中。320px では、どちらも画面の外
  "金沢": [36.5613, 136.6563], "帯広": [42.924, 143.196], "山": [43.45, 142.95] };
const createCase = (name, setup, check, more = {}) => ({ name: `「近く」の画面: ${name}`, path: setup ? `/?ll=${spot[setup]}` : "/",
  origin: NEXT_BASE, viewport: { width: 390, height: 664 }, ...more,
  check: async (page, reqs, replies) => { const seen = await check(page, reqs, replies); await mustUseFake(page, "answerBorder"); return seen; },
  setup: async (page, replies) => { await fakePart(page, "/pages/top.js", "start", "answerBorder"); await page.addInitScript(recordSeatChange); await page.addInitScript(installNearLook); await more.setup?.(page, replies); } });
const addCase = (...given) => CASES.push(createCase(...given));

// ---- 作り物の土地。番号・色・座標は、手で書く
// 深川の一帯。富岡・東陽・豊洲・番号のそば・点線だけの所が、全部入る。富岡から東へ 100m に、土地の境目
const FUKAGAWA = createPlace("深川", "35.672062,139.799647", { reach: 5000, landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater, photos: "ok",
  eastSide: { from: 100, landform: LANDFORM.floodPlain, landCover: LAND_COVER.paddy } });
// 境目だけが在る。碑も目印も、500m より遠い
const TOYOSU = createPlace("豊洲", "35.6553,139.7967", { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater, photos: "ok", eastSide: { from: 60, landform: LANDFORM.floodPlain } });
const KANAZAWA = createPlace("金沢", "36.5613,136.6563", { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: "ok", eastSide: { from: 60, landform: LANDFORM.floodPlain } });
const OBIHIRO = createPlace("帯広", "42.924,143.196", { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: "absent", photos: "ok" });   // 近くに何も無い、ただの行き先
const createMonument = (id, name, lat, lon) => ({ id, name, point: { lon, lat }, disasterName: "関東大震災", disasterKind: "地震", builtYear: 1936 });
// 富岡から 25m・154m・441m
const MONUMENTS = [createMonument("a", "復興記念碑", 35.67201, 139.79938), createMonument("b", "地蔵菩薩大慈大悲碑", 35.67205, 139.79794), createMonument("c", "波除碑", 35.6684, 139.80152)];
const createWalk = (id, name, stops) => ({ id, name, landmarks: stops.map(([label, lat, lon], i) => ({ id: `${id}-${i + 1}`, number: i + 1, name: label, point: { lon, lat } })) });
const WALKS = { note: "目印の名前と位置: 作り物", walks: [
  createWalk("fukagawa", "深川", [["旧安田庭園", 35.69857, 139.79369], ["回向院", 35.69335, 139.791981], ["新大橋", 35.687527, 139.792206], ["高橋", 35.683719, 139.798577],
    ["清澄庭園", 35.679777, 139.797783], ["深川不動尊", 35.672966, 139.798217], ["富岡八幡宮", 35.672062, 139.799647], ["木場公園", 35.67355, 139.808275]]),
  createWalk("kanazawa", "金沢", [["金沢駅", 36.578, 136.647815], ["東別院", 36.575047, 136.654853], ["尾山神社", 36.566028, 136.655891], ["金沢城跡", 36.565913, 136.658788],
    ["兼六園", 36.56281, 136.66322], ["堂形のシイノキ", 36.562152, 136.657675], ["犀川大橋", 36.558569, 136.650516], ["妙立寺", 36.555408, 136.649036]]),
] };
const LAND = { places: [FUKAGAWA, KANAZAWA, OBIHIRO], monuments: MONUMENTS, walks: WALKS, townName: "偽物町" };
const addFakeCase = (name, setup, check, { land, ...more } = {}) => CASES.push(withFakeLand({ ...LAND, ...land }, createCase(name, setup, check, more)));
// 下の帯の席が、最後に入れ替わった時刻を控える
const recordSeatChange = () => new MutationObserver((records) => {
  if (records.some((r) => r.target.matches?.("#modes [data-mode]"))) window.seatsChangedAt = performance.now();
}).observe(document, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
// ---- 途中の見張り（watchDrawn）と、終わりの確かめの、両方が使う読み方
// 画面の中に置く部品。読み方（look…）は画面の中で動き、外の物を使えないので、共通の分をここから引く
const installNearLook = () => {
  const boxOf = (e) => { const r = e?.checkVisibility() ? e.getBoundingClientRect() : null; return r?.width && r.height ? r : null; }, middleOf = (r) => [r.x + r.width / 2, r.y + r.height / 2];
  const textOf = (selector) => { const e = document.querySelector(selector); return e?.checkVisibility() ? e.textContent : ""; };
  window.nearLook = { boxOf, middleOf, textOf,
    isHit: (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
    // その点の、いちばん上に在るか。押しを受けない印は、見る間だけ受けるようにする
    isOnTop: (e, [x, y]) => { const before = e.style.pointerEvents; e.style.pointerEvents = "auto"; const isTop = e.contains(document.elementFromPoint(x, y)); e.style.pointerEvents = before; return isTop; },
    // 画面を一様に探って、地図が押しを受ける所が 1 つでも在るか。画面じゅうに何かがかぶさると、無くなる
    isMapOpen: () => [.1, .5, .9].some((x) => Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some((y) => document.elementFromPoint(innerWidth * x, innerHeight * y)?.closest("#map"))),
    // どの件でも読む物。見かたと、地図・答えの板・下の帯の場所と、地図を押せるか。isMoving は、地図だけが次の場所へ移り、板がまだ前の場所の答えのあいだ（「くわしく」の行き先が、答えの出た場所）
    base: () => {
      const map = document.getElementById("map").getBoundingClientRect(), card = boxOf(document.getElementById("card")), modes = document.getElementById("modes").getBoundingClientRect(), isWide = innerWidth >= 700;
      const place = JSON.parse(sessionStorage.getItem("konjaku-place-v1") ?? "null"), answered = new URL(document.getElementById("deepLink").href).searchParams.get("ll")?.split(",");
      return { mode: document.getElementById("app").dataset.submode ?? document.getElementById("app").dataset.mode, isWide, answered: answered?.map(Number) ?? null, isMoving: !!place && !!answered && [place.lat, place.lon].some((v, i) => Math.abs(v - answered[i]) > .0001), frame: { isOpen: window.nearLook.isMapOpen(), width: innerWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), map: [map.left, map.top, innerWidth - map.right, innerHeight - map.bottom],
        cardLeft: card?.left ?? 0, cardFoot: card && !isWide ? modes.top - card.bottom : 0, modesFoot: isWide ? 0 : innerHeight - modes.bottom } };
    } };
};
// 地図・板・帯が、決まった所に在り、地図を押せる。器ごとずれるか、画面じゅうに何かがかぶさったら落とす
//   狭い幅は、地図が画面いっぱいで、板は下の帯のすぐ上。幅 700 からは板が左に 320px、1024 からは 400px。上の帯は字の 2.75 倍
const isFramed = ({ frame: { isOpen, width, rem, map, cardLeft, cardFoot, modesFoot } }) => {
  const expected = [width >= 1024 ? 400 : width >= 700 ? 320 : 0, width >= 700 ? 2.75 * rem : 0, 0, 0, 0, 0, 0];
  return isOpen && [...map, cardLeft, cardFoot, modesFoot].every((value, i) => Math.abs(value - expected[i]) < .6);
};
// 前の姿から後の姿へ、1 度だけ替わる。後の姿が出たあとで、前の姿へ戻るのは許さない。途中の姿を順に渡す
const turnsOnce = (isBefore, isAfter) => { let hasTurned = false; return (r) => { if (isAfter(r)) { hasTurned = true; return true; } return !hasTurned && isBefore(r); }; };
// 板に出ているのが、その場所の答えか
const isAnswerOf = (r, name) => !r.isMoving && !!r.answered && r.answered.every((v, i) => Math.abs(v - spot[name][i]) < .0001);
const LOADING = "この場所を調べています", SEQUENCE = "点線は、散歩道の順番です";
// 答えの字と、散歩道の 1 行と、番号
const lookNote = () => {
  const { base, boxOf, textOf } = window.nearLook, card = boxOf(document.getElementById("card")), note = boxOf(document.getElementById("nearNote")), numbers = [...document.querySelectorAll(".near-mark")].map(boxOf).filter(Boolean);
  return { ...base(), tall: document.getElementById("app").dataset.tall, lead: textOf("#gloss"), note: textOf("#nearNote"), numberCount: numbers.length, hasLine: !!document.querySelector(".near-marks__dots")?.checkVisibility() && document.querySelector(".near-marks__dots").points.length > 0, hasMarks: !!boxOf(document.querySelector(":not(.edge-mark) > .near-marks")),
    current: [...document.querySelectorAll(".near-mark[aria-current]")].filter((e) => e.checkVisibility()).map((e) => e.querySelector(".near-mark__n").textContent).join(),
    isNumberOpen: numbers.some((q) => q.top + 22 < (card?.top ?? innerHeight)), isNoteInCard: !!note && !!card && note.top >= card.top && note.bottom <= innerHeight };
};
// 一覧で選ばれている行の、印の種類
const lookSelected = () => ({ ...window.nearLook.base(), isSliding: document.getElementById("map").hasAttribute("data-sliding"),
  selected: [...document.querySelectorAll(".near-list [aria-current] .near-list__mark")].map((e) => e.className.match(/--(\w+)/)?.[1]).join() });
// 印の説明と、いま見えている印と、重なっている物
const lookLegend = () => {
  const { base, boxOf, middleOf, isHit } = window.nearLook, legend = document.getElementById("legend"), legendBox = boxOf(legend), cardTop = boxOf(document.getElementById("card"))?.top ?? innerHeight, searchFoot = document.getElementById("bar").getBoundingClientRect().bottom;
  // 真ん中が、板と検索欄に隠れていない印
  const isSeen = (selector) => [...document.querySelectorAll(`#nearby ${selector}`)].map(boxOf).filter(Boolean).map(middleOf).some(([x, y]) => x >= 0 && x <= innerWidth && y <= innerHeight && y > searchFoot && y < cardTop);
  const colorOf = (e) => getComputedStyle(e).backgroundColor, mark = document.querySelector("#nearby .near-mark__n");
  return { ...base(), label: legend.getAttribute("aria-label"), isShown: !!legendBox, names: [...legend.querySelectorAll("li")].map((e) => e.innerText.trim()).join(),
    expected: [[".near-dot--monument", "災害の碑"], [".near-dot--border", "土地の境目"], [".near-mark", "散歩道の目印"]].filter(([selector]) => isSeen(selector)).map(([, name]) => name).join(),
    hits: ["#heightKey > *", "#attrib", ".me", ".me-label", "#bar"].filter((selector) => { const box = boxOf(document.querySelector(selector)); return legendBox && box && isHit(box, legendBox); }).join(),
    isSameColor: [...legend.querySelectorAll(".near-mark__n")].every((e) => mark && colorOf(e) === colorOf(mark)), hasHeight: !!boxOf(document.querySelector(".near-height-key")), hasColor: !!boxOf(document.querySelector(".near-height")), hasMe: !!boxOf(document.querySelector(".me")) };
};
const countNames = (r) => (r.names ? r.names.split(",").length : 0);
const waitFor = (page, fn, name, provide = null, timeout = 20000) => page.waitForFunction(fn, provide, { timeout }).catch(() => { throw new Error(`${name}（待っても、そうならない）`); });
const waitAnswerShown = (page) => waitFor(page, () => { const t = document.getElementById("gloss").textContent.trim(); return t.length > 2 && !t.endsWith("調べています"); }, "答えが出る");
const slot = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join());
// 帯は、席が入れ替わってから 0.3 秒、押しを受けない（mode-bar.js）。受けるようになってから押す。近くへ は、見かたが替わったことも見る
const waitSeat = (page) => waitFor(page, () => performance.now() - (window.seatsChangedAt ?? -Infinity) > 300, "下の帯が、押しを受ける");
const pressNear = async (page) => {
  await waitSeat(page);
  await page.locator('#modes [data-mode="near"]').click();
};
const toNearby = async (page) => {
  await pressNear(page);
  await waitFor(page, () => document.getElementById("app").dataset.mode === "near", "「近く」を押して、見かたが替わる", null, 5000);
};
// 現在地のボタンで、その場所へ動かす。URL の ll は使わない
const moveTo = async (page, name) => {
  await page.evaluate(([la, lo]) => { Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: la, longitude: lo } }) } }); }, spot[name]);
  await page.click("#here");
  // 「くわしく」の行き先は、その場所の答えが届いたときに替わる。前の場所の答えを、読み違えない
  await waitFor(page, ([la, lo]) => { const ll = new URL(document.getElementById("deepLink").href).searchParams.get("ll")?.split(","); return ll && Math.abs(ll[0] - la) < .0001 && Math.abs(ll[1] - lo) < .0001; }, `${name}へ動く`, spot[name]);
};
// 席の並びが変わってから 300 ミリ秒は、帯が押しを受けない（mode-bar.js）。それが過ぎるまで待つ
// 動かして、答えが出るまで。帯が押しを受けるようになるのは、次に「近く」を押す pressNear が待つ
const moveToAnswer = async (page, name) => { await moveTo(page, name); await waitAnswerShown(page); };
const move = async (page, name) => { await moveTo(page, name); await waitAnswerShown(page); await page.waitForTimeout(320); };   // 短い待ちは、時計を進めるより待つほうが速い
// 無い、のときは、500m より先まで全部見えた形。読めなければ null
const provideBorder = (page, v) => page.evaluate(([v, perDegree]) => {
  fakes.answerBorder.run = async (point) => {
    if (v === null) return null;
    if (v === "無い") return { state: "empty", reason: "borderBeyondLimit", value: null };
    const to = { lon: point.lon + v[0] / (perDegree * Math.cos(point.lat * Math.PI / 180)), lat: point.lat + v[1] / perDegree };
    return { state: "ok", reason: null, value: { from: { key: "formerWater" }, to: { key: "waterBody" }, displacement: { distance: Math.hypot(...v), direction: KonjakuDisplacement.directionBetween(point, to) }, point: to } };
  };
}, [v, METERS_PER_DEGREE]);
// 計測（/api/events）は、場所を送らないことを別の検査が見ている
const ownOne = (reqs) => reqs.filter((u) => u.startsWith(NEXT_BASE) && u !== `${NEXT_BASE}/api/events`).map((u) => u.slice(NEXT_BASE.length));
const inspect = (page) => page.evaluate(() => ({ lead: document.getElementById("gloss").textContent, label: document.getElementById("nearNote").checkVisibility() ? document.getElementById("nearNote").textContent : "",
  oneLine: document.getElementById("say").checkVisibility() ? document.getElementById("say").textContent : "", shownMarks: document.getElementById("app").dataset.mode,
  number: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).length, stateOf: [...document.querySelectorAll(".near-list__status")].map((e) => e.textContent), button: document.querySelectorAll(".near-list__retry").length }));

const nothingNear = "この近くに、災害の碑も土地の境目もありません";
const noMonument = sayNoMonument("500m");
// 山のまわりの地形分類 9 枚は、本物でも 404。返事の速さに頼らないよう、ここで返す
const emptyMountain = (page) => page.route(/\/experimental_landformclassification1\/16\/5879[0-2]\/2396[7-9]\.geojson/, (r) => r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }));
// 「近く」の押し、見かたの変わり、境目の答えの届きを、起きた順に控える。境目の答えは変えない（差し替えるなら、これより先に）
const watchNear = (page) => page.evaluate(() => {
  const app = document.getElementById("app"), ask = fakes.answerBorder.run;
  window.nearTrail = [];
  new MutationObserver((list) => list.forEach((m, i) => {
    const to = list[i + 1]?.oldValue ?? app.dataset.mode;
    if (m.oldValue !== to) nearTrail.push(`${m.oldValue}→${to}`);
  })).observe(app, { attributes: true, attributeOldValue: true, attributeFilter: ["data-mode"] });
  addEventListener("pointerup", (e) => { if (e.target.closest('#modes [data-mode="near"]')) nearTrail.push("押す"); }, true);
  fakes.answerBorder.run = async ({ lon, lat }) => {
    const here = window.borderHere = { lat, state: "" };
    let v = null;
    try { v = await ask({ lon, lat }); return v; } finally { here.state = v?.value ? "在る" : v && v.state !== "unreachable" ? "無い" : "読めない"; nearTrail.push(`境目が${here.state}`); }
  };
});
// 落ちたときに、押す前に「地図」へ戻っていたのか、押して替わったあとに戻ったのかを言う
const nearTrail = async (page) => {
  const t = await page.evaluate(() => nearTrail), press = t.lastIndexOf("押す"), back = t.lastIndexOf("near→map");
  return `${press < 0 ? "押していない" : back < 0 ? "「地図」へ戻っていない" : back < press ? "押す前に「地図」へ戻っていた" : "押して替わったあと「地図」へ戻った"}（${t.join("、")}）`;
};

addCase("地図をどこへ動かしても、このサイトへ頼むものは同じで、碑の束と散歩道は 1 回ずつ", null, async (page, reqs) => {
  await waitAnswerShown(page); await passTime(page, 2500);
  const initially = ownOne(reqs);
  must(initially.filter((p) => p === bundle).length === 1 && initially.filter((p) => p === path).length === 1, `「近く」を押す前に、束と散歩道を 1 回ずつ読んでいない: ${initially.filter((p) => p.startsWith("/data/"))}`);
  await watchNear(page);
  for (const name of ["富岡", "金沢", "帯広", "山"]) {
    await page.evaluate(() => { nearTrail.length = 0; });
    await move(page, name);
    if (name !== "山") {
      must((await slot(page)).includes("near"), `${name}で、「近く」の席が無い: ${await nearTrail(page)}`);
      await toNearby(page); await passTime(page, 500);
      must((await inspect(page)).shownMarks === "near", `${name}で「近く」を押しても、替わらない（この検査が何も見ていない）: ${await nearTrail(page)}`);
    } else {
      // 山のまわりには、詳しい地形の地図が無い。境目が無いとは言えないので、「近く」のまま、席も残る
      await waitFor(page, (la) => Math.abs(borderHere.lat - la) < .0001 && borderHere.state, "山の境目の答えが届く", spot["山"][0]);
      await passTime(page, 2400);
      const r = await inspect(page), seat = (await slot(page)).includes("near");
      must(await page.evaluate(() => borderHere.state) === "無い", `山の境目が「無い」にならない（この検査が何も見ていない）: ${await nearTrail(page)}`);
      must(seat && r.shownMarks === "near" && r.lead === noMonument && !r.oneLine, `地形の地図が無い山で、「近く」が消えたか、碑のほかのことを言った: ${await nearTrail(page)} ${JSON.stringify(r)}・席は${seat ? "残る" : "外れる"}`);
    }
    await passTime(page, 1200);
    const after = ownOne(reqs).slice(initially.length);
    must(!after.length, `${name}へ動かしたら、このサイトへ頼んだ: ${after}`);
  }
  const whole = ownOne(reqs);
  must(!whole.some((p) => /\d+\/\d+\.json|tiles\.json|[?&]ll=/.test(p)), `地方の番号か座標が、このサイトへの要求に出ている: ${whole}`);
  return `4 か所へ動かして、増えた要求 0（初めに ${initially.length}）`;
}, { setup: async (page) => { await watchTime(page); await emptyMountain(page); } });

// 境目の答えを止めておき、無いと分かる時を、押しの前と後に決めて作る
for (const before of [true, false])
  addCase(`何も無いと分かるのが、${before ? "押す前（席が決まったあと）" : "押したすぐあと"}でも、「地図」へ戻って「ありません」と言い、前の印も一覧も高さの色も残らない`, "金沢", async (page) => {
    const left = async () => ({ heightMode: await readHeight(page), ...await page.evaluate(() => ({ mark: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).length, rows: document.querySelectorAll("#nearList li").length, markLegend: document.querySelectorAll("#legend li").length })) });
    const back = async (when) => {
      const r = await inspect(page), l = await left();
      must(r.shownMarks === "map" && r.oneLine === nothingNear, `${when}、「地図」へ戻らないか、無いと言わない: ${await nearTrail(page)} ${JSON.stringify(r)}`);
      must(!l.mark && !l.rows && !l.markLegend && !l.heightMode.color && !l.heightMode.description && l.heightMode.credit === "ふつう" && !r.label, `${when}、前の印・一覧・印の説明・高さの色のどれかが残っている: ${await nearTrail(page)} ${JSON.stringify([l, r.label])}`);
    };
    await waitAnswerShown(page); await toNearby(page); await colorsOf(page, "ok");
    await waitFor(page, () => document.querySelector("#nearList li"), "金沢の一覧が出る");   // 境目の答えが届くまで、行は出ない
    const had = await left();
    must(had.mark && had.rows && had.markLegend && had.heightMode.color && had.heightMode.description, `金沢で、印・一覧・印の説明・高さの色が出ていない（この検査が何も見ていない）: ${JSON.stringify(had)}`);
    if (!before) await page.locator('#modes [data-mode="map"]').click();
    await page.evaluate(() => { fakes.answerBorder.run = () => new Promise((ok) => { window.sendNone = () => ok({ state: "empty", reason: "borderBeyondLimit", value: null }); }); });
    await watchNear(page);
    await moveTo(page, "豊洲"); await passTime(page, before ? 2400 : 320);
    if (!before) await toNearby(page);
    const wait = await inspect(page);
    must(wait.shownMarks === "near" && wait.lead === "この場所を調べています", `境目を待つあいだの形が違う（この検査が何も見ていない）: ${await nearTrail(page)} ${JSON.stringify(wait)}`);
    await page.evaluate(() => sendNone());
    await waitFor(page, () => document.getElementById("app").dataset.mode === "map", "無いと分かったら、「地図」へ戻る").catch(async (e) => { throw new Error(`${e.message}: ${await nearTrail(page)}`); });
    await passTime(page, 500); await back("無いと分かったとき");
    if (before) {
      must((await slot(page)).includes("near"), "席が決まったあとなのに、「近く」の席が動いた");
      await pressNear(page); await passTime(page, 500); await back("残った席を押したとき");   // 替わってすぐ「地図」へ戻るので、替わったところは待たない
    }
    const t = await nearTrail(page);
    must(t.startsWith(before ? "押す前に" : "押して替わったあと"), `作りたかった順になっていない（この検査が何も見ていない）: ${t}`);
    return t;
  }, { setup: async (page) => { await watchTime(page); await replyElevation(page); } });

// 軽井沢のように、詳しい地形の地図が 1 枚も配られていない土地。開いたときから席が在り、押すと碑のことだけを言う
addCase("詳しい地形の地図が無い土地でも、席は残り、押すと碑のことだけを言う", "山", async (page) => {
  await waitAnswerShown(page); await passTime(page, 2600);
  must((await slot(page)).includes("near"), `開いたとき、「近く」の席が消えた: ${await slot(page)}`);
  await toNearby(page); await passTime(page, 500);
  const r = await inspect(page);
  must(r.shownMarks === "near" && r.lead === noMonument && !r.oneLine && !r.button && !r.stateOf.length, `押したあとの字が違う: ${JSON.stringify(r)}`);
  return r.lead;
}, { setup: async (page) => { await watchTime(page); await emptyMountain(page); } });

addCase("地図の無いタイルに、読めないタイルが 1 枚混ざれば「読み込めませんでした」と言い、調べ直して読めたら替わる", "山", async (page) => {
  await waitAnswerShown(page); await passTime(page, 2600);
  must((await slot(page)).includes("near"), `「近く」の席が消えた: ${await slot(page)}`);
  await toNearby(page); await passTime(page, 500);
  const mixed = await inspect(page);
  must(page.brokenCount && mixed.lead === "土地の境目を、うまく読み込めませんでした" && mixed.button === 1, `読めないと言わないか、調べ直せない: ${page.brokenCount} ${JSON.stringify(mixed)}`);
  page.isBroken = false;
  await page.evaluate(() => document.querySelector(".near-list__retry").click());   // 口は、上げる前の説明の中に在る
  await waitFor(page, (t) => document.getElementById("gloss").textContent === t, "調べ直すと、碑のことだけを言う形に替わる", noMonument);
  must(!(await inspect(page)).button, "読めたのに、調べ直す口が残っている");
  return `${mixed.lead} → ${noMonument}`;
}, { setup: async (page) => {
  await watchTime(page); await emptyMountain(page);
  page.isBroken = true; page.brokenCount = 0;
  await page.route(/\/experimental_landformclassification1\/16\/58792\/23969\.geojson/, (r) => (page.isBroken ? (page.brokenCount++, r.abort()) : r.fallback()));
} });

// 場所ごとに名の違う碑と境目を出し、出ている字がどの場所のものかを見る。豊洲には碑が無く、境目は分からない
const placeNames = ["富岡", "東陽"], placeKeys = { "富岡": "karst", "東陽": "sandDune" }, landNames = { "富岡": "カルスト地形", "東陽": "砂丘" };   // 境目の向こうの区分。どちらの場所の答えにも出ない名
for (const [width, viewport] of [["狭い幅", { width: 390, height: 664 }], ["広い幅", { width: 1280, height: 800 }]])
  addCase(`場所を続けて 2 回替え、前の場所の返事が遅れて届いても、出る字は後の場所のものだけ（${width}）`, "富岡", async (page) => {
    await page.evaluate((placeKeys) => { window.held = [];
      fakes.answerBorder.run = ({ lon, lat }) => new Promise((ok) => held.push({ lat, answer: (name) => ok(name
        ? { state: "ok", reason: null, value: { from: { key: "terrace" }, to: { key: placeKeys[name] }, displacement: { distance: 40, direction: "E" }, point: { lon: lon + .0004, lat } } }
        : { state: "empty", reason: "noLandformHere", value: null }) })); }, placeKeys);
    const release = async (place, name) => {
      await waitFor(page, (lat) => held.some((h) => Math.abs(h.lat - lat) < .0001), `${place}の境目を頼む`, spot[place][0]);
      await page.evaluate(([lat, name]) => { const isHere = (h) => Math.abs(h.lat - lat) < .0001; for (const h of held.filter(isHere)) h.answer(name); held = held.filter((h) => !isHere(h)); }, [spot[place][0], name]);
    };
    const onlyFrom = async (place, when) => {
      const text = await page.evaluate(() => ["gloss", "nearNote", "nearList", "say"].map((id) => document.getElementById(id)).filter((e) => !e.hidden).map((e) => e.textContent).join("｜"));
      for (const name of placeNames) for (const [kind, shown] of [["碑", `${name}の碑`], ["境目", `${landNames[name]}の境目`]]) must(text.includes(shown) === (name === place), `${when}: ${name}の${kind}が${name === place ? "無い" : "残っている"}: ${text}`);
      return text;
    };
    const settled = () => waitFor(page, () => /カルスト地形の境目/.test(document.getElementById("nearList").textContent), "富岡の碑と境目が出る");
    // 初めの場所の境目は、差し替える前に頼んでいる。いちど離れて戻り、作りものの返事にそろえる
    await waitAnswerShown(page); await moveTo(page, "東陽"); await moveTo(page, "富岡"); await release("富岡", "富岡");
    await toNearby(page); await settled(); await onlyFrom("富岡", "はじめ");
    // 境目の返事が、後の場所、前の場所の順に届く
    await release("東陽", "東陽"); await moveTo(page, "東陽"); await moveTo(page, "豊洲"); await release("豊洲", null);
    await waitFor(page, (t) => document.getElementById("gloss").textContent === t, "豊洲の答えが出る", noMonument);
    const first = await onlyFrom("豊洲", "後の場所の返事が届いたとき");
    await release("東陽", "東陽"); await passTime(page, 600);
    must(await onlyFrom("豊洲", "前の境目が遅れて届いたとき") === first, "前の場所の境目の返事で、字が替わった");
    // 地形の返事が遅れ、前の場所の答えが出ないうちに、次へ動く
    page.holdsLand = true; page.heldLand = [];
    await page.evaluate(([la, lo]) => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok) => ok({ coords: { latitude: la, longitude: lo } }) } }), spot["帯広"]);
    await page.click("#here");
    for (let i = 0; i < 50 && !page.heldLand.length; i++) await page.waitForTimeout(100);
    must(page.heldLand.length, "帯広の地形を止められていない（この検査が何も見ていない）");
    page.holdsLand = false;
    await moveTo(page, "富岡"); await release("富岡", "富岡"); await settled();
    const again = await onlyFrom("富岡", "戻ったとき");
    for (const r of page.heldLand.splice(0)) await r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
    await passTime(page, 600);
    must(await onlyFrom("富岡", "前の地形が遅れて届いたとき") === again, "前の場所の地形の返事で、字が替わった");
    return `豊洲は「${noMonument}」だけ・富岡は自分の碑と境目だけ`;
  }, { viewport, setup: async (page) => {
    await watchTime(page);
    // 碑の束を、2 か所に 1 つずつの作り物にする。位置は、前の碑からの差（100 万分の 1 度）で入っている
    await page.route(`**${bundle}`, async (r) => {
      const response = await r.fetch(), whole = await response.json(), micro = (list) => list.map((v) => Math.round(v * 1e6)).map((v, i, all) => v - (all[i - 1] ?? 0));
      const columns = Object.entries(whole).map(([key, list]) => [key, Array.isArray(list) ? placeNames.map(() => list[0]) : list]);
      await r.fulfill({ response, json: { ...Object.fromEntries(columns), count: placeNames.length, id: placeNames, name: placeNames.map((name) => `${name}の碑`),
        lat: micro(placeNames.map((name) => spot[name][0] + .0005)), lon: micro(placeNames.map((name) => spot[name][1])) } });
    });
    await page.route("**/*.geojson", (r) => (page.holdsLand ? void page.heldLand.push(r) : r.fallback()));
  } });

// 初めの場所の地形だけが読めない
const UNREAD_HOME = createPlace("初めの場所", "35.6553,139.7967", { landform: { error: "noConnection" }, coarseLandform: { error: "noConnection" }, artificialLandform: { error: "noConnection" }, landCover: LAND_COVER.openWater, photos: "ok" });
addFakeCase("碑の束は、最初の答えより先に頼まない。答えが読めない場所でも、同じように頼む", null, async (page, _requests, replies) => {
  const lists = () => ["monuments", "walks"].map((name) => replies.countAsked(name)).join();
  await waitUntil(() => replies.countAsked("landform.findAt"), (count) => count === 1, { label: "地形を止められていない（この検査が何も見ていない）" });
  await passTime(page, 1200);
  must(lists() === "0,0", `答えが出る前に、束か散歩道を頼んでいる: ${lists()}`);
  page.heldLand.release();
  await waitUntil(lists, (counts) => counts === "1,1", { label: "答えを読めなかった場所で、束を頼んでいない（読む・読まないが、場所で変わる）" });
  return "答えのあとに頼む";
}, { land: { places: [UNREAD_HOME] }, setup: async (page, replies) => { await watchTime(page); page.heldLand = replies.hold("landform.findAt"); } });

addCase("碑も境目も散歩道も無いと確かめた場所でだけ、席を外して「ありません」と言う", "富岡", async (page) => {
  await waitAnswerShown(page); await toNearby(page); await provideBorder(page, "無い");
  await move(page, "豊洲");
  await waitFor(page, () => document.querySelector('#modes [data-mode="near"]').hidden, "何も無い場所で、「近く」の席が外れる");
  const r = await inspect(page);
  must(r.shownMarks === "map" && r.oneLine === "この近くに、災害の碑も土地の境目もありません", `無いことを言っていない: ${JSON.stringify(r)}`);
  await provideBorder(page, null); await move(page, "東陽"); await move(page, "豊洲"); await passTime(page, 2600);
  must((await slot(page)).includes("near"), "境目を読めないのに、「近く」の席を外した");
  await toNearby(page);
  const loadedCount = await inspect(page);
  must(!/ありません/.test(loadedCount.oneLine + loadedCount.lead) && loadedCount.lead === "土地の境目を、うまく読み込めませんでした", `読めないのに「無い」と言ったか、黙った: ${JSON.stringify(loadedCount)}`);
  return r.oneLine;
}, { setup: watchTime });

addCase("碑の束を読めるまでと、読めなかったときは、席を残して「読み込めませんでした」と言い、1 つの口で読み直せる", "豊洲", async (page, reqs) => {
  const held = (url) => url.endsWith(bundle);
  await waitAnswerShown(page); await provideBorder(page, "無い"); await move(page, "東陽"); await move(page, "豊洲"); await passTime(page, 2600, held);
  must(page.waitForBundle, "束を止められていない（この検査が何も見ていない）");
  must((await slot(page)).includes("near"), "束を読んでいるあいだに、「近く」の席を外した");
  await toNearby(page);
  const loading = await inspect(page);
  must(loading.lead === "この場所を調べています" && !/ありません/.test(loading.oneLine), `途中なのに、無いと言っている: ${JSON.stringify(loading)}`);
  page.isBroken = true; await page.waitForBundle.abort(); page.waitForBundle = null;
  await waitFor(page, () => /災害の碑を、うまく読み込めませんでした/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
  await page.locator("#tall").click();
  const after = await inspect(page);
  must(after.stateOf.join() === "災害の碑を、うまく読み込めませんでした" && after.button === 1 && (await slot(page)).includes("near"), `読めなかったときの形が違う: ${JSON.stringify(after)}`);
  // 読めないまま、動かすたびに取りに行かない
  for (const name of ["東陽", "富岡", "豊洲"]) await move(page, name);
  await passTime(page, 500);
  must(ownOne(reqs).filter((p) => p === bundle).length === 2, "読めなかった束を、動かすたびに取りに行っている");   // 1 回は、つながらないときの自動の分
  page.letThrough = true;
  await page.locator(".near-list__retry").click();
  await waitFor(page, () => document.getElementById("app").dataset.mode === "map" && /ありません/.test(document.getElementById("say").textContent), "読み直して、無いと分かったら、そう言う");
  must(ownOne(reqs).filter((p) => p === bundle).length === 3 && ownOne(reqs).filter((p) => p === path).length === 1, "読めた散歩道まで、読み直している");
  return "途中 → 読めない → 読み直し";
}, { setup: async (page) => { await watchTime(page); await page.route(`**${bundle}`, (r) => (page.letThrough ? r.fallback() : page.isBroken ? r.abort() : void (page.waitForBundle = r))); } });

addFakeCase("「点線は、散歩道の順番です」は、番号か点線が見えているあいだだけ出る。遠ければ、いちばん近い目印の方角を言う", "富岡", async (page, _requests, replies) => {
  const FAR = "いちばん近い目印は、木場公園（西へ 430m）";
  // まだ届いていないときは、番号も点線も断りも無い。番号が見えていれば、断りも在る
  const isNone = (r) => isFramed(r) && !r.note && !r.numberCount && !r.hasLine, isNumbered = (r) => isFramed(r) && r.mode === "near" && r.numberCount >= 1 && r.note === SEQUENCE;
  await waitAnswerShown(page); await provideBorder(page, "無い");
  const drawn = await watchDrawn(page, lookNote);
  await toNearby(page); await replies.waitForEnd();
  await drawn.wait("番号が見えているのに、断りが無い", isNumbered, { isAllowed: turnsOnce(isNone, isNumbered) });
  // 説明を上げると地図が狭くなる。残った地図に線が見えるなら、断りも見える
  await page.locator("#tall").click(); await replies.waitForEnd();
  const isRaised = (r) => isNumbered(r) && r.tall === "more" && (!r.isNumberOpen || r.isNoteInCard), isLow = (r) => isNumbered(r) && r.tall === "hint";
  await drawn.wait("説明を上げたら、番号は見えているのに断りが隠れた", isRaised, { isAllowed: turnsOnce(isLow, isRaised) });
  await page.locator("#tall").click(); await replies.waitForEnd();
  await drawn.wait("説明を下げたら、断りが消えた", isLow, { isAllowed: turnsOnce(isRaised, isLow) });
  await moveToAnswer(page, "東陽"); await replies.waitForEnd();
  const isFar = (r) => isFramed(r) && r.mode === "near" && !r.numberCount && r.note === FAR;
  // 移るまでは、前の場所の番号と断り。画面は、動きが 0.35 秒止まるのを待って答えを頼む。それまで地図だけが先に移り、板は前の場所のまま。その字も、前の場所に合った物だけ
  const isBehind = (r) => isFramed(r) && r.mode === "near" && r.isMoving && !r.numberCount && r.note === "いちばん近い目印は、富岡八幡宮（すぐそば）";
  await drawn.wait("遠い目印の字が違う", isFar, { isAllowed: turnsOnce((r) => isNumbered(r) || isNone(r) || isBehind(r), isFar) });
  await waitSeat(page); await page.locator('#modes [data-mode="map"]').click(); await replies.waitForEnd();
  const isGone = (r) => isNone(r) && r.mode === "map" && !r.hasMarks;
  await drawn.wait("「地図」へ戻っても、断りか印が残っている", isGone, { isAllowed: turnsOnce(isFar, isGone) });
  return FAR;
});

addFakeCase("番号が 1 つも見えず、点線だけが見える所でも、「点線は、散歩道の順番です」と言う", "点線だけ", async (page, _requests, replies) => {
  const drawn = await watchDrawn(page, lookNote), isSaid = (r) => isFramed(r) && /^点線は、散歩道の順番です。いちばん近い目印は、.+（.+）$/.test(r.note);
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  const r = await drawn.wait("点線が見えているのに、順番だと言っていない", isSaid, { isAllowed: turnsOnce((r) => isFramed(r) && !r.note && !r.hasLine && !r.numberCount, isSaid) });
  // 場面に本当になったかだけを見るので、途中は見ない
  const line = await page.evaluate(() => { const l = document.querySelector(".near-marks__dots"), m = l.getScreenCTM(), pointList = [...l.points].map((p) => p.matrixTransform(m)), bottom = document.getElementById("card").getBoundingClientRect().top;
    return l.checkVisibility() && pointList.some((b, i) => { const a = pointList[i - 1]; return a && Math.min(a.x, b.x) < 0 && Math.max(a.x, b.x) > innerWidth && [a, b].every((p) => p.y > 80 && p.y < bottom); }); });
  must(line && !r.numberCount, `点線だけが見える形になっていない（この検査が何も見ていない）: 線 ${line} ${JSON.stringify(r)}`);
  return r.note;
}, { viewport: { width: 320, height: 568 } });

addFakeCase("番号を押すと、そこがふつうの答えになり、番号は選ばれたまま残る", "富岡", async (page, _requests, replies) => {
  const number = "深川不動尊", at = { x: 8, y: 36 };
  await waitAnswerShown(page);
  const pressing = await watchPress(page, { selector: ".near-mark", text: number, at }); await toNearby(page);
  await waitFor(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 押す所の端のほうを押す。地図も同じ押しを受けると、目印から外れた所へ動いてしまう
  await page.evaluate(() => { window.taken = 0; window.glided = false; new MutationObserver(() => { glided = true; }).observe(document.getElementById("map"), { attributeFilter: ["data-sliding"] });
    document.getElementById("map").addEventListener("gotpointercapture", () => { taken++; }); });
  await pressing.check("番号を押すまで");   // 次の click は、押せるまで待ってから押すので、かぶさっていても落ちない
  const drawn = await watchDrawn(page, lookNote);
  await page.locator(".near-mark:visible", { hasText: number }).click({ position: at });
  must(await page.evaluate(() => glided), "番号を押したとき、地図がすべらずに飛んだ");
  await waitFor(page, () => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6"), "押した番号が選ばれる");
  await waitAnswerShown(page); await replies.waitForEnd();
  // 見かたと断りは、替わらない。選ばれている番号は、前に居た 7 番から、押した 6 番へ。すべる間は、どれも選ばれていないことがある
  const isSteady = (r) => isFramed(r) && r.mode === "near" && r.note === SEQUENCE, isRight = (r) => isSteady(r) && r.current === "6" && r.lead.startsWith("ここは");
  const turn = turnsOnce((r) => ["7", ""].includes(r.current), (r) => r.current === "6"), isSaying = (r) => r.lead.startsWith("ここは");
  const keepsAnswer = turnsOnce((r) => r.lead === LOADING || (r.current !== "6" && isSaying(r)), (r) => r.current === "6" && isSaying(r));   // 6 番の答えが出たら、「調べています」へ戻らない
  const r = await drawn.wait("ふつうの答えになっていないか、断りが消えた", isRight, { isAllowed: (r) => isSteady(r) && turn(r) && keepsAnswer(r) });
  must(await page.evaluate(() => taken) === 0, "番号の押しを、下の地図も受けている");
  return r.lead;
}, { setup: withMotion });

// 「ここ」から [東, 南] px の所に、境目の印が来るまで待つ（前の場所の印を拾わない）
const onePx = metersPerPixel(35.672, 16);   // 富岡で、地図の 1px が何 m か
const borderArrives = (page, difference) => waitFor(page, ([a, b]) => { const inside = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, d = document.querySelector(".near-dot--border");
  return d && Math.hypot(inside(d)[0] - inside(document.querySelector(".me"))[0] - a, inside(d)[1] - inside(document.querySelector(".me"))[1] - b) < 4; }, "境目の印が来る", difference);
for (const [name, width, height] of [["スマホ", 390, 664], ["字の大きい小さな端末", 320, 568]])
addCase(`碑と境目の印を押すと、「ここ」は動かず、一覧のその行が選ばれて見える（${name}）`, "富岡", async (page) => {
  if (width === 320) await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
  await waitAnswerShown(page); await provideBorder(page, [80, 40]); await move(page, "東陽"); await move(page, "富岡"); await toNearby(page);
  // 字が大きいと印がずれるので、位置ではなく、富岡の答えと、渡した境目の行で見る
  await waitFor(page, (ll) => document.getElementById("deepLink").href.includes(ll) && document.querySelector(".near-dot--border")
    && / 90m/.test(document.querySelector(".near-list__item:has(.near-list__mark--border)")?.textContent), "渡した境目の行", spot["富岡"][0].toFixed(5));
  const place = () => page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1")); return `${v.lat},${v.lon}`; });
  const original = await place(), seen = [];
  for (const type of ["border", "monument"]) {
    // 印の真ん中から 9px 外れた所。印の絵の外でも、押せる広さの中
    const point = await page.evaluate((type) => [...document.querySelectorAll(`.near-dot--${type}`)].flatMap((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [[9, 0], [-9, 0], [0, -9], [0, 9]].map(([a, b]) => ({ x: x + a, y: y + b, id: e.dataset.id })); }).find((p) => { const e = document.elementFromPoint(p.x, p.y); return e?.closest("#map") && !e.closest("button,details,a"); }), type);
    if (!point) { must(type === "monument" && width === 320, `${type}: 押せる印が無い（この検査が何も見ていない）`); continue; }
    await page.waitForTimeout(500);   // 前の押しの「続けて 2 回」に入れない
    await page.mouse.click(point.x, point.y);
    const r = await page.evaluate(() => { const selectedRow = [...document.querySelectorAll(".near-list [aria-current]")], c = document.getElementById("card").getBoundingClientRect(), q = selectedRow[0]?.getBoundingClientRect();
      return { count: selectedRow.length, text: selectedRow[0]?.innerText, shape: selectedRow[0]?.querySelector(".near-list__mark").className, isVisible: !!q && q.top < c.bottom && q.bottom > c.top && (q.top >= c.top || q.bottom >= c.bottom), voiceText: document.getElementById("voice").textContent, glideState: document.getElementById("map").hasAttribute("data-sliding") }; });
    must(r.count === 1 && r.shape.includes(type) && r.voiceText === r.text, `${type}の印を押しても、その行が選ばれない: ${JSON.stringify(r)}`);
    must(r.isVisible, `${type}: 選ばれた行が、板の外に在る`);
    must(!r.glideState && await place() === original, `${type}の印を押したら、「ここ」が動いた`);
    seen.push(r.text.split("\n")[1]);
  }
  await page.locator('#modes [data-mode="map"]').click(); await toNearby(page);
  must(!await page.locator(".near-list [aria-current]").count(), "見かたを替えても、前の行が選ばれたまま");
  return seen.join(" ／ ");
}, { viewport: { width: width, height: height } });

// 広い幅は、板の下に 3 つのボタンを留めている。その陰に在る行を選んだら、ボタンの上まで送る。背の低い画面で送るのは、板の外の器。
for (const [width, height, scale] of [[844, 390, 1], [1280, 360, 1], [1280, 600, 1.5]])
addFakeCase(`印を押すと、ボタンの陰に在った行が、3 つのボタンの上に出る（${width}×${height}${scale > 1 ? "・字 150%" : ""}）`, "富岡", async (page, _requests, replies) => {
  if (scale > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
  await waitAnswerShown(page); await provideBorder(page, [80, 40]); await moveToAnswer(page, "東陽"); await moveToAnswer(page, "富岡");
  const pressing = await watchPress(page, { selector: ".near-dot--border", receiver: "#map" }); await toNearby(page);
  await waitFor(page, () => document.querySelector(".near-dot--border") && / 90m/.test(document.querySelector(".near-list__item:has(.near-list__mark--border)")?.textContent), "渡した境目の行");
  await replies.waitForEnd();
  const measure = () => {
    const row = document.querySelector(".near-list__item:has(.near-list__mark--border)").getBoundingClientRect(), list = document.querySelector(".stack");
    const card = document.getElementById("card"), scroller = card.scrollHeight > card.clientHeight + 1 && getComputedStyle(card).overflowY !== "visible" ? card : list;
    return { ...window.nearLook.base(), top: row.top, bottom: row.bottom, isShown: row.height > 0 && document.querySelector(".near-list__item:has(.near-list__mark--border) .near-list__mark--border").checkVisibility(), from: scroller.getBoundingClientRect().top, to: document.querySelector(".act__row").getBoundingClientRect().top, current: !!document.querySelector(".near-list [aria-current] .near-list__mark--border") };
  };
  // 行を、ボタンの陰に置く
  await page.evaluate(() => { const row = document.querySelector(".near-list__item:has(.near-list__mark--border)"), buttons = document.querySelector(".act__row").getBoundingClientRect();
    for (const e of [document.getElementById("card"), document.querySelector(".stack")]) { e.scrollTop = 0; e.scrollTop += row.getBoundingClientRect().bottom - buttons.bottom + 2; } });
  const before = await page.evaluate(measure);   // 場面に本当になったかだけを見るので、途中は見ない
  must(!before.current && before.bottom > before.to + 10, `行が、ボタンの陰に無い（この検査が何も見ていない）: ${JSON.stringify(before)}`);
  const dot = await page.evaluate(() => { const r = document.querySelector(".near-dot--border").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await pressing.check("境目の印を押すまで");
  const drawn = await watchDrawn(page, measure);
  await page.mouse.click(dot.x, dot.y); await replies.waitForEnd();
  // 押す前は、置いた所のまま。選ばれたのに、陰に在る姿は許さない
  const isBefore = (r) => isFramed(r) && !r.current && Math.abs(r.bottom - before.bottom) < 1, isRight = (r) => isFramed(r) && r.current && r.isShown && r.top >= r.from - 1 && r.bottom <= r.to + 1;
  const after = await drawn.wait("境目の印を押しても、その行が選ばれないか、3 つのボタンの上に出ない", isRight, { isAllowed: turnsOnce(isBefore, isRight) });
  return `行の下 ${Math.round(before.bottom)} → ${Math.round(after.bottom)}（ボタンの上 ${Math.round(after.to)}）`;
}, { viewport: { width, height } });

addFakeCase("番号の押せる広さの中でも、碑か境目の印のほうが近ければ、そちらを選ぶ", "富岡", async (page, _requests, replies) => {
  await waitAnswerShown(page); await toNearby(page);
  await waitFor(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 番号のすぐ横に境目を置く（「ここ」から番号への向きに、20px ずらす）
  const difference = await page.evaluate(() => { const inside = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [x, y] = inside(document.querySelector(".me"));
    const [a, b] = [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map(inside).find(([a, b]) => Math.hypot(a - x, b - y) > 50); return [a - x, b - y]; });
  await provideBorder(page, [difference[0] * onePx, -(difference[1] - 21) * onePx]); await moveToAnswer(page, "東陽"); await moveToAnswer(page, "富岡");
  await borderArrives(page, [difference[0], difference[1] - 21]);
  const point = await page.evaluate(() => { const r = document.querySelector(".near-dot--border").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return { x, y, insideNumber: !!document.elementFromPoint(x, y)?.closest(".near-mark") }; });
  must(point.insideNumber, "境目の印が、番号の押せる広さの中に無い（この検査が何も見ていない）");
  const drawn = await watchDrawn(page, lookSelected), isStill = (r) => isFramed(r) && r.mode === "near" && !r.isSliding;
  await page.mouse.click(point.x, point.y); await replies.waitForEnd();
  const isRight = (r) => isStill(r) && r.selected === "border";
  await drawn.wait("近い境目ではなく、番号を選んだ", isRight, { isAllowed: turnsOnce((r) => isStill(r) && !r.selected, isRight) });
  return "境目";
}, { setup: withMotion });   // 番号も選んだなら、地図がすべり出す

for (const [placeName, width, height, kinds, land] of [["富岡", 390, 664, 3], ["豊洲", 390, 664, 1, { places: [TOYOSU], monuments: [] }], ["金沢", 320, 568, 2], ["金沢", 390, 664, 2]])
addFakeCase(`印の説明は、見えている印の種類だけを並べ、ほかの物と重ならず、「地図」へ戻すと消える（${placeName}・幅 ${width}）`, placeName, async (page, _requests, replies) => {
  // 印と説明は、いつも同じ種類。説明が在るあいだは、何とも重ならず、色も地図の印と同じ
  const isRight = (r) => isFramed(r) && r.names === r.expected && (!r.names || (r.isShown && r.hasMe && !r.hits && r.isSameColor)), isEmpty = (r) => isRight(r) && !r.names && !r.isShown;
  const drawn = await watchDrawn(page, lookLegend);
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  // 碑・境目・目印は、別々に届く。途中は、少なくてよいが、そろったら減らない。土地の高さの説明も、出たら消えない
  const keepsHeight = turnsOnce((r) => !r.hasHeight && !r.hasColor, (r) => r.hasHeight && r.hasColor), keepsNames = turnsOnce((r) => countNames(r) < kinds, (r) => countNames(r) === kinds);
  const r = await drawn.wait("見えている印と説明が違うか、重なるか、色が違う", (r) => isRight(r) && countNames(r) === kinds && (placeName !== "金沢" || r.hasHeight), { isAllowed: (r) => isRight(r) && keepsHeight(r) && keepsNames(r) });
  await page.locator('#modes [data-mode="map"]').click(); await replies.waitForEnd();
  const isGone = (r) => isEmpty(r) && r.mode === "map";
  await drawn.wait("「地図」へ戻しても、印の説明が残っている", isGone, { isAllowed: turnsOnce((r) => isRight(r) && r.mode === "near", isGone) });
  return r.names;
}, { viewport: { width, height }, land, setup: (page) => replyElevation(page) });

addFakeCase("印の説明は、広い幅では出ない。幅を狭めると出て、広げると消える。一覧は、どちらでも出る", "富岡", async (page, _requests, replies) => {
  const look = () => {
    const { base, boxOf, middleOf } = window.nearLook, numbers = [...document.querySelectorAll(".near-mark:not([aria-current])")].map(boxOf).filter(Boolean), legend = document.getElementById("legend"), list = document.getElementById("nearList"), kinds = [".near-mark", ".near-dot--monument", ".near-dot--border"];
    return { ...base(), hasLegend: !!boxOf(legend), nameCount: legend.querySelectorAll("li").length, isListed: list.checkVisibility() && ["災害の碑", "土地の境目"].every((label) => list.innerText.includes(label)),
      hasHint: !!boxOf(document.getElementById("mapHint")), kindCount: kinds.filter((selector) => document.querySelector(`#nearby ${selector}`)).length, canPoint: !numbers.length || numbers.map(middleOf).some(([x, y]) => document.elementFromPoint(x, y)?.closest(".near-mark")) };
  };
  const drawn = await watchDrawn(page, look);
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  const isWideRight = (r) => isFramed(r) && r.canPoint && r.isWide && !r.hasLegend && r.isListed, isNarrowRight = (r) => isFramed(r) && r.canPoint && !r.isWide && r.hasLegend && r.nameCount === 3 && !r.hasHint;
  await drawn.wait("広い幅で、印の説明が出ているか、印の意味の分かる一覧が無い", (r) => isWideRight(r) && !r.hasHint && r.kindCount === 3,
    { isAllowed: turnsOnce((r) => isFramed(r) && r.canPoint && !r.hasLegend && !r.hasHint && r.kindCount < 3, (r) => isWideRight(r) && !r.hasHint) });   // 一覧は、3 種類の印がそろうまで、そろわなくてよい
  // 番号に重ねると名が出るのは、広い幅だけ
  const pointAtNumber = async () => {
    const point = await page.evaluate(() => [...document.querySelectorAll(".near-mark:not([aria-current]):not([hidden])")].map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2]).find(([x, y]) => document.elementFromPoint(x, y)?.closest(".near-mark")));
    must(point, "重ねられる番号が無い（この検査が何も見ていない）");
    await page.mouse.move(...point); await replies.waitForEnd();
  };
  await pointAtNumber();
  const isHinted = (r) => isWideRight(r) && r.hasHint;
  await drawn.wait("広い幅で、番号に重ねても名が出ない", isHinted, { isAllowed: turnsOnce(isWideRight, isHinted) });
  await page.setViewportSize({ width: 390, height: 664 }); await replies.waitForEnd();
  await drawn.wait("狭めると、印の説明が 3 つ出る", isNarrowRight, { isAllowed: turnsOnce(isWideRight, isNarrowRight) });
  await pointAtNumber();
  await drawn.wait("スマホの幅で、重ねると名が出る", isNarrowRight);
  await page.setViewportSize({ width: 1280, height: 800 }); await replies.waitForEnd();
  // 名は、広げたときマウスの下に番号が来れば出るので、見ない
  await drawn.wait("広げると、印の説明が消えて、一覧が在る", isWideRight, { isAllowed: turnsOnce(isNarrowRight, isWideRight) });
  return "広い幅では一覧だけ、狭い幅では説明が出る";
}, { viewport: { width: 1280, height: 800 } });

addFakeCase("番号とごく近い所では「ここ」の点が上に出て、番号を押して真上へ移ると、番号が読める", "besideStop", async (page, _requests, replies) => {
  const look = () => {
    const { base, boxOf, middleOf, isHit, isOnTop } = window.nearLook, me = document.querySelector(".me"), box = boxOf(me), center = box && middleOf(box), label = boxOf(document.querySelector(".me-label"));
    const markAt = box && document.elementFromPoint(...center)?.closest(".near-mark"), discs = [...document.querySelectorAll(".near-mark__n")].map(boxOf).filter(Boolean), disc = boxOf(document.querySelector(".near-mark[aria-current] .near-mark__n"));
    return { ...base(), center, numberCount: discs.length, isTouching: !!box && discs.some((one) => isHit(one, box)), pressed: markAt?.innerText ?? "", isDotOnTop: !!box && isOnTop(me, center), isSliding: document.getElementById("map").hasAttribute("data-sliding"),
      current: disc ? document.querySelector(".near-mark[aria-current] .near-mark__n").textContent : "", isNumberCovered: !!disc && isOnTop(me, middleOf(disc)), isLabelAbove: !!label && !!disc && label.bottom <= disc.top + 1 };
  };
  const drawn = await watchDrawn(page, look);
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  // 番号が出るまでは、点だけ。出たら、点が上で、押しは番号へ届く
  const isDotRight = (r) => isFramed(r) && r.isDotOnTop, isBeside = (r) => isDotRight(r) && r.isTouching && r.pressed.startsWith("6");
  const { center } = await drawn.wait("「ここ」の点が、番号の下に隠れているか、押しが番号に届かない", isBeside, { isAllowed: turnsOnce((r) => isDotRight(r) && !r.numberCount, isBeside) });
  await page.mouse.click(...center); await replies.waitForEnd();
  // すべり終わるまでは、点か 6 番の、どちらかが上に見える。両方が隠れる姿は許さない
  const isOn = (r) => isFramed(r) && r.current === "6" && !r.isSliding && !r.isNumberCovered && r.isLabelAbove, isMoving = (r) => isFramed(r) && (r.isSliding || r.current !== "6") && (r.isDotOnTop || r.pressed.startsWith("6"));
  await drawn.wait("番号の真上で、数字か「ここ」の札が読めない", isOn, { isAllowed: turnsOnce(isMoving, isOn) });
  return "少しずれていれば点が上、真上なら番号が上";
});

// 指の押しの click は、離したあとに、そのとき指の下に在る物へ届く。地図を押すと板が上がるので、板のボタンが来る所を押す。
//   マウスの click は、押し始めた地図へ届く。ボタンの来る所は、マウスで押して測る
addCase("地図を指で 1 回押して上がった板のボタンに、同じ押しが当たらない。自分で押せば効く", null, async (page) => {
  const app = () => page.evaluate(() => ({ tall: document.getElementById("app").dataset.tall, saved: document.getElementById("save").getAttribute("aria-pressed") }));
  const middle = (sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const reopen = async (path) => { await page.evaluate(() => sessionStorage.clear()); await page.goto(NEXT_BASE + path); await waitAnswerShown(page); };
  // at を指で 1 回押す。click が id のボタンへ届いたのに、何も起きないこと
  const tapOnce = async (id, at, before, after) => {
    await page.waitForTimeout(600);   // 続けて 2 回押したことにしない
    const isMap = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e?.closest("#map") && !e.closest("button, a"); }, [at.x, at.y]);
    must(isMap && (await app()).tall === before, `${id}: 押す前の所が、地図でない（この検査が何も見ていない）`);
    await page.evaluate(() => { window.clicked = null; addEventListener("click", (e) => { window.clicked = e.target.closest("button, a")?.id ?? ""; }, true); });
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(500);   // 当たっていれば、このあいだに画面が移るか、保存される
    const pathname = new URL(page.url()).pathname;
    must(pathname === "/", `${id}: 地図を 1 回押しただけで、${pathname} へ移った`);
    const now = await app(), clicked = await page.evaluate(() => window.clicked);
    must(now.saved === "false", `${id}: 地図を 1 回押しただけで、保存された`);
    must(clicked === id, `${id}: 同じ押しの click が、ボタンに届いていない（この検査が何も見ていない）: ${clicked}`);
    must(now.tall === after, `${id}: 地図を押したのに、板が ${after} まで上がらない: ${now.tall}`);
  };
  const tapButton = async (id) => { await page.waitForTimeout(600); const at = await middle(`#${id}`); await page.touchscreen.tap(at.x, at.y); };

  // 地面を押すと、答えの段が上がる
  await waitAnswerShown(page);
  await page.mouse.click(60, 200); const ground = await middle("#save");
  await reopen("/"); await tapOnce("save", ground, "map", "hint");
  await tapButton("save"); await waitFor(page, () => document.getElementById("save").getAttribute("aria-pressed") === "true", "「保存」を自分で押すと、保存される", null, 5000);
  await tapButton("save"); await waitFor(page, () => document.getElementById("save").getAttribute("aria-pressed") === "false", "もう一度押すと、外れる", null, 5000);

  // 「近く」の境目の印を押すと、くわしい説明まで上がる
  //   碑も散歩道も無い金沢で見る。一覧が長いと、行を見せるために板が送られ、ボタンが上へ逃げる
  await reopen(`/?ll=${spot["金沢"]}`); await toNearby(page);
  let at = { x: 100, y: 400 }, isUnder = false;
  for (let i = 0; i < 5 && !isUnder; i++) {   // 境目の行の長さで板の高さが変わるので、合うまで置き直す
    const me = await middle(".me");
    await provideBorder(page, [(at.x - me.x) * onePx, -(at.y - me.y) * onePx]); await move(page, "豊洲"); await move(page, "金沢");
    await waitFor(page, ({ x, y }) => { const r = document.querySelector("#nearby .near-dot--border")?.getBoundingClientRect(); return r && Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) < 18; }, "境目の印が来る", at);
    const ring = await middle("#nearby .near-dot--border");
    await page.waitForTimeout(600); await page.mouse.click(ring.x, ring.y); at = await middle("#deepLink");
    isUnder = Math.abs(ring.x - at.x) < 20 && Math.abs(ring.y - at.y) < 20;   // ボタンの真ん中が、印の押せる広さ（44px）に入る
    await page.evaluate(() => document.getElementById("tall").click());
  }
  must(isUnder, "「くわしく」の来る所に、印を置けない（この検査が何も見ていない）");
  await tapOnce("deepLink", at, "hint", "more");
  must(await page.evaluate(() => !!document.querySelector(".near-list [aria-current] .near-list__mark--border")), "印を押したのに、境目の行が選ばれない");
  await tapButton("deepLink"); await page.waitForURL((u) => u.pathname === "/deep", { timeout: 5000 });
  return "地面と「保存」・境目の印と「くわしく」";
}, { viewport: { width: 390, height: 844 }, hasTouch: true });

// 出典の押せる広さ（44px）は、見えている札より上へ広い。そこへ印を持ってくる。答えの段の高さで札が動くので、掛かるまで置き直す。
const underAttrib = (page, sel) => page.evaluate((sel) => { const box = document.getElementById("attribText").getBoundingClientRect(), me = document.querySelector(".me").getBoundingClientRect(), to = { x: box.right - 30, y: box.top - 10 };
  const marks = [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, el = document.elementFromPoint(x, y);
    return { x, y, covered: !!el?.closest("#attrib") && !el.closest(".attrib__box"), far: Math.hypot(x - to.x, y - to.y) }; }).sort((a, b) => a.far - b.far);
  return { at: marks.find((m) => m.covered) ?? null, near: marks[0] ?? null, to, me: { x: me.x + me.width / 2, y: me.y + me.height / 2 }, box: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, empty: { x: box.right - 4, y: box.top - 14 } }; }, sel);
const attribOpen = (page) => page.evaluate(() => document.getElementById("attrib").open);
for (const viewport of [{ width: 390, height: 664 }, { width: 1280, height: 800 }]) {
addCase(`出典の見えない押し代に掛かった境目の輪を押すと、出典は開かず、境目の行が選ばれる。札を押せば開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await waitAnswerShown(page); await toNearby(page);
  let r = await underAttrib(page, ".near-dot--border");
  for (let i = 0; i < 4 && !r.at; i++) {
    const d = [r.to.x - r.me.x, r.to.y - r.me.y];
    await provideBorder(page, [d[0] * onePx, -d[1] * onePx]); await move(page, "東陽"); await move(page, "富岡"); await borderArrives(page, d);
    r = await underAttrib(page, ".near-dot--border");
  }
  must(r.at, `輪に、出典の押し代が掛かっていない（この検査が何も見ていない）: ${JSON.stringify(r)}`);
  await page.mouse.click(r.at.x, r.at.y);
  must(!await attribOpen(page) && await page.evaluate(() => !!document.querySelector(".near-list [aria-current] .near-list__mark--border")), "輪を押したのに、境目の行が選ばれないか、出典が開いた");
  await page.waitForTimeout(600);   // 続けて 2 回押したことにしない
  const { box } = await underAttrib(page, ".near-dot--border");
  await page.mouse.click(box.x, box.y); must(await attribOpen(page), "出典の札を押しても、開かない");
  return "輪は境目、札は出典";
}, { viewport });
// 続けて 2 回押しても、Shift を押しながらでも、1 回と同じ
for (const [pressName, press] of [["", (page, at) => page.mouse.click(at.x, at.y)], ["続けて 2 回", (page, { x, y }) => pressTwice(page, [x, y], [x, y], { waitBetween: () => page.waitForTimeout(250) })],   // 1 回目で地図が動いてから、同じ所を押す
  ["Shift を押しながら", async (page, at) => { await page.keyboard.down("Shift"); await page.mouse.click(at.x, at.y); await page.keyboard.up("Shift"); }]])
addCase(`出典の見えない押し代に掛かった番号を${pressName}押すと、出典は開かず、その目印へ動く。印が無ければ出典が開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await waitAnswerShown(page); await toNearby(page);
  await waitFor(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  await page.waitForTimeout(600);
  let r = await underAttrib(page, ".near-mark");
  if (!r.at) { await page.mouse.click(r.empty.x, r.empty.y); must(await attribOpen(page), "印の無い押し代を押しても、出典が開かない"); await page.waitForTimeout(600); await page.mouse.click(r.box.x, r.box.y); }
  for (let i = 0; i < 4 && !r.at; i++) {
    const dx = r.to.x - r.near.x, dy = r.to.y - r.near.y, from = await page.evaluate(() => {   // 印もボタンも無い地面から引く
      const m = document.getElementById("map").getBoundingClientRect();
      for (let x = m.left + 20; x < m.right; x += 20) for (let y = 220; y < 460; y += 20) if ([[0, 0], [22, 0], [-22, 0], [0, 22], [0, -22]].every(([a, b]) => { const e = document.elementFromPoint(x + a, y + b); return e?.closest("#map") && !e.closest("button, a, details"); })) return { x, y };
      return null; });
    must(from, "引き始められる地面が無い");
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    for (const k of [.5, 1]) await page.mouse.move(from.x + dx * k, from.y + dy * k);
    await page.mouse.up(); await page.waitForTimeout(700); await waitAnswerShown(page);
    r = await underAttrib(page, ".near-mark");
  }
  must(r.at, `出典の押し代の下に、番号が無い（この検査が何も見ていない）: ${JSON.stringify(r)}`);
  await press(page, r.at);
  must(!await attribOpen(page), "番号を押したのに、出典が開いた");
  await waitFor(page, () => { const mid = (e) => { const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }, [x, y] = mid(document.querySelector(".me"));
    return !document.querySelector("#map[data-sliding]") && [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility() && Math.hypot(mid(e)[0] - x, mid(e)[1] - y) < 30); }, "押した番号が「ここ」へ来る");
  return "番号へ";
}, { viewport });
addCase(`見えている出典の札を押したら、印の押せる広さが掛かっていても、出典が開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await waitAnswerShown(page); await toNearby(page);
  let r = await underAttrib(page, ".near-dot--border");
  for (let i = 0; i < 4 && !r.at; i++) {
    const d = [r.to.x - r.me.x, r.to.y - r.me.y];
    await provideBorder(page, [d[0] * onePx, -d[1] * onePx]); await move(page, "東陽"); await move(page, "富岡"); await borderArrives(page, d);
    r = await underAttrib(page, ".near-dot--border");
  }
  must(r.at, `札のすぐ上に、輪が無い: ${JSON.stringify(r)}`);
  // 輪の真下の、札の上の端。輪の押せる広さ（44px）の中
  const at = await page.evaluate((mark) => { const x = mark.x, y = document.getElementById("attribText").getBoundingClientRect().top + 4;
    return { x, y, onLabel: !!document.elementFromPoint(x, y)?.closest(".attrib__box"), away: y - mark.y }; }, r.at);
  must(at.onLabel && at.away > 0 && at.away < 22, `札に、輪の押せる広さが掛かっていない（この検査が何も見ていない）: ${JSON.stringify(at)}`);
  await page.mouse.click(at.x, at.y);
  must(await attribOpen(page) && !await page.evaluate(() => !!document.querySelector(".near-list [aria-current]")), "札を押したのに、出典が開かないか、輪が選ばれた");
  return `輪から ${at.away.toFixed()}px 下の札で、出典が開く`;
}, { viewport });
}

addFakeCase("地図を続けて 2 回押したとき、1 回目で動いてきた番号を、2 回目で選ばない", "富岡", async (page, _requests, replies) => {
  await waitAnswerShown(page); await toNearby(page);
  await waitFor(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 「ここ」と番号のまん中を押すと、番号がちょうどそこへ動いてくる
  const point = await page.evaluate(() => { const inside = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [x, y] = inside(document.querySelector(".me"));
    return [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map((e) => { const [a, b] = inside(e); return { x: (a + x) / 2, y: (b + y) / 2, name: e.innerText }; })
      .find((p) => { const e = document.elementFromPoint(p.x, p.y); return Math.hypot(p.x - x, p.y - y) > 30 && e?.closest("#map") && !e.closest("button,details,a"); }); });
  must(point, "「ここ」と番号のまん中に、押せる地図が無い（この検査が何も見ていない）");
  await page.evaluate(() => addEventListener("pointerdown", (e) => { window.nearestFeature = !!e.target.closest(".near-mark"); }, true));
  // 選んだ番号の色では見分けられない（番号の近くに着けば、それだけで付く）。場所が、番号の所へ動いたかで見る
  const look = () => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1")); return { ...window.nearLook.base(), place: `${v.lat},${v.lon}` }; }, place = async () => (await page.evaluate(look)).place;
  // 1 回目で動いた所を控えてから見張る。2 回目のあとは、ずっとその所
  const original = await place(); let once, drawn;
  await pressTwice(page, [point.x, point.y], [point.x, point.y], { gap: 10, waitBetween: async () => { once = await place(); drawn = await watchDrawn(page, look); } });
  must(once !== original, "1 回目で動いていない");
  must(await page.evaluate(() => nearestFeature), "2 回目が番号に当たっていない（この検査が何も見ていない）");
  await waitAnswerShown(page); await replies.waitForEnd();
  await drawn.wait("2 回目が、動いてきた番号を選んだ", (r) => isFramed(r) && r.mode === "near" && r.place === once);
  return point.name;
}, { setup: (page) => page.emulateMedia({ reducedMotion: "reduce" }) });   // すべり終わりを待たずに、番号が来るように

addFakeCase("ほかの見かたから替えると、前の色も、写真も、年代の帯も残らず、戻すと「近く」の印が残らない", "富岡", async (page, _requests, replies) => {
  await waitAnswerShown(page);
  await waitFor(page, () => document.querySelectorAll("#eras .era:not([data-era=meiji])").length > 0, "年代が出る");
  const look = () => { const c = document.querySelector('[data-layer="paint"]'), d = c?.width && c.height ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
    let fillColor = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) fillColor++;
    const isVisible = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).length;
    return { ...window.nearLook.base(), fillColor, legend: [...document.querySelectorAll("#legend li:has(i), #legend .legend__miss")].map((e) => e.innerText.trim()).join("、"), photo: isVisible('[data-layer="photo"] img'), era: isVisible("#eras, #eraNote:not(:empty)"), number: isVisible(".near-mark"), listView: isVisible(".near-list"), label: isVisible("#nearNote") }; };
  const drawn = await watchDrawn(page, look), select = (m) => pressSeat(page, m, m);
  const hasNothingNear = (r) => isFramed(r) && !r.number && !r.listView && !r.label, hasNothingLeft = (r) => isFramed(r) && !r.fillColor && !r.legend && !r.photo && !r.era;
  let previous = "map";
  for (const [m, before] of [["land", (r) => r.fillColor > 0 && r.legend], ["meiji", (r) => r.fillColor > 0 && r.legend], ["photo", (r) => r.photo > 0 && r.era > 0]]) {
    await waitSeat(page); await select(m); await replies.waitForEnd();
    // 替わったら、「近く」の物は 1 度も出ない。前の見かたの色か写真は、届くまで無くてよい（出たかは、場面に本当になったかを見るだけ）
    await drawn.wait(`${m}: 「近く」のものが残っているか、前の見かたの色か写真が出ていない（この検査が何も見ていない）`, (r) => r.mode === m && hasNothingNear(r) && !!before(r),
      { isAllowed: turnsOnce((r) => isFramed(r) && r.mode === previous, (r) => modesOnWay(m, m).includes(r.mode) && hasNothingNear(r)) });
    await toNearby(page); await replies.waitForEnd();
    // 替わったら、前の色も写真も年代も 1 度も戻らない。番号と断りは、届くまで無くてよく、出たら消えない
    const turn = turnsOnce((r) => isFramed(r) && r.mode === m, (r) => r.mode === "near" && hasNothingLeft(r)), keepsNumber = turnsOnce((r) => !r.number && !r.label, (r) => r.number > 0 && r.label > 0);
    await drawn.wait(`${m}から「近く」へ替えたのに、前の物が残っているか、番号か断りが出ない`, (r) => r.mode === "near" && hasNothingLeft(r) && r.number > 0 && r.label > 0, { isAllowed: (r) => turn(r) && keepsNumber(r) });
    previous = "near";
  }
  return "土地・明治期・写真のどれからでも";
});

for (const [caseName, respondWith, expected] of [["地形の区分が無い", (r) => r.fulfill({ status: 404, body: "" }), noMonument], ["地形を読めない", (r) => r.abort(), "土地の境目を、うまく読み込めませんでした"]])
  addCase(`${caseName}場所では、境目のために、国土地理院へ余分に頼まない`, "豊洲", async (page, reqs) => {
    await waitAnswerShown(page); await passTime(page, 2600);
    const landform = () => reqs.filter((u) => u.endsWith(".geojson"));
    // 地形の区分は、詳しい版と広い版の 2 枚で分かる（読めなければ 1 枚で止まる）。境目の 9 枚は頼まない
    const initially = landform().length;
    must(initially >= 1 && initially <= 2, `地形に ${initially} 回頼んだ: ${landform()}`);
    // 豊洲は近くに碑も目印も無い。どちらも席は残る。地図が無ければ碑のことだけを、読めなければ、読めなかったと言う
    must((await slot(page)).includes("near"), `「近く」の席が違う: ${await slot(page)}`);
    await toNearby(page); must((await inspect(page)).lead === expected, `言うことが違う: ${JSON.stringify(await inspect(page))}`);
    for (const name of ["金沢", "豊洲"]) { await move(page, name); await passTime(page, 400); }
    const after = landform().length - initially;
    must(after <= 4, `2 か所へ動かして、地形に ${after} 回頼んだ`);
    return `1 か所めに ${initially} 回、あと 2 か所で ${after} 回`;
  }, { setup: async (page) => { await watchTime(page); await page.route("**/*.geojson", respondWith); } });

// いちばん狭い所だけで見る。字と、印の場所が合うことは test/unit/near-direction.test.mjs が見る。
addFakeCase("答えの字と、地図の印が同じ方角に見え、印は「ここ」の札に隠れない（320px・字 200%）", "東陽", async (page, _requests, replies) => {
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; dispatchEvent(new Event("resize")); });
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  const look = () => {
    const { base, boxOf, middleOf, textOf } = window.nearLook, dots = [...document.querySelectorAll("#nearby .near-dot")].map(boxOf).filter(Boolean), dot = dots[0], me = boxOf(document.querySelector(".me")), label = boxOf(document.querySelector(".me-label"));
    const isTouching = (k) => !!k && dot.left < k.right - 1 && k.left < dot.right - 1 && dot.top < k.bottom - 1 && k.top < dot.bottom - 1, [x, y] = dot && me ? middleOf(dot).map((v, i) => v - middleOf(me)[i]) : [0, 0];
    return { ...base(), lead: textOf("#gloss"), count: dots.length, angle: (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, px: Math.hypot(x, y), hasMe: !!me, isTouching: !!dot && (isTouching(me) || isTouching(label)) };
  };
  const drawn = await watchDrawn(page, look), actual = [], first = await page.evaluate(look), deviationOf = (r, degrees) => Math.abs((r.angle - degrees + 540) % 360 - 180);
  // 字が言う方角と、印の方角が合い、印は「ここ」の点にも札にも重ならない
  const isMatching = (name, degrees) => (r) => isFramed(r) && r.lead === `いちばん近い土地の境目は、${name}へ 10m 先` && r.count === 1 && r.hasMe && deviationOf(r, degrees) <= 46 && !r.isTouching;
  let previousLead = first.lead, isPrevious = (r) => isFramed(r) && r.lead === first.lead;   // 初めの答えは、土地が決めた物。方角は、まだ見ない
  for (const [name, degrees] of [["北", 0], ["北東", 45], ["東", 90], ["南東", 135], ["南", 180], ["南西", 225], ["西", 270], ["北西", 315]]) {
    await provideBorder(page, [10 * Math.sin(degrees * Math.PI / 180), 10 * Math.cos(degrees * Math.PI / 180)]);
    // 帯広に居る間も、渡した境目は同じ。答えが出たら「調べています」へ戻らない。地図だけが先に移ると、板は前の場所のままで、前の場所の印は画面の外
    const isBehind = (r) => isFramed(r) && r.isMoving && !r.count && [previousLead, `いちばん近い土地の境目は、${name}へ 10m 先`].includes(r.lead);
    let r; const isRight = isMatching(name, degrees);
    for (const place of ["帯広", "東陽"]) {
      const isHere = (r) => isRight(r) && isAnswerOf(r, place), isLeaving = (r) => isPrevious(r) || isBehind(r) || (isFramed(r) && r.lead === LOADING && !r.count);
      await moveToAnswer(page, place); await replies.waitForEnd();
      r = await drawn.wait(`${name}・${place}: 字と印の方角が違うか、印が「ここ」の点か札に重なる`, isHere, { isAllowed: turnsOnce(isLeaving, isHere) });
      previousLead = r.lead; isPrevious = isRight;
    }
    actual.push([deviationOf(r, degrees), r.px]);
  }
  return `8 方角、ずれは ${Math.max(...actual.map((x) => x[0])).toFixed()} 度、「ここ」から ${Math.max(...actual.map((x) => x[1])).toFixed()}px まで`;
}, { viewport: { width: 320, height: 568 } });

// ---- 土地の高さ（金沢だけ） ----
// 標高タイルを組み立てて返す。m(x, y) はその画素の標高（m）、null は「値が無い」。
const elevationImage = (m) => {
  const chunk = (name, inside) => { const n = Buffer.alloc(4), text = Buffer.concat([Buffer.from(name), inside]), c = Buffer.alloc(4); n.writeUInt32BE(inside.length); c.writeUInt32BE(crc32(text)); return Buffer.concat([n, text, c]); };
  const lead = Buffer.alloc(13); lead.writeUInt32BE(256, 0); lead.writeUInt32BE(256, 4); lead[8] = 8; lead[9] = 2;
  const rowOf = (y) => Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => { const h = m(x, y), v = h === null ? 2 ** 23 : (Math.round(h * 100) + 2 ** 24) % 2 ** 24; return [v >> 16, (v >> 8) & 255, v & 255]; }).flat()]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", lead), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, (_, y) => rowOf(y))))), chunk("IEND", Buffer.alloc(0))]);
};
const elevationPath = /cyberjapandata\.gsi\.go\.jp\/xyz\/dem_png\//, allow = { "access-control-allow-origin": "*" };
// 縦の帯で、値が無い・海面より低い・5m・12m … 60m と並べる
const items = [null, -3, 5, 12, 17, 22, 27, 35, 45, 60], tiledImage = elevationImage((x) => items[Math.min(9, x >> 4)]);
// drop は、断られる 1 枚。切れたことにすると、自動で頼み直して読めてしまう
const replyElevation = (page, drop = () => false) => page.route(elevationPath, (r) => (drop(r.request().url()) ? r.fulfill({ status: 403, headers: allow }) : r.fulfill({ status: 200, contentType: "image/png", headers: allow, body: tiledImage })));
const elevationCount = (reqs) => reqs.filter((u) => elevationPath.test(u)).length;
const colorsOf = (page, s) => waitFor(page, (s) => document.querySelector(".near-height")?.dataset.state === s, `土地の高さが ${s} になる`, s);
const readHeight = (page) => page.evaluate(() => { const e = document.querySelector(".near-height"), k = document.getElementById("heightKey");
  return { color: !!e?.checkVisibility(), opacity: e && getComputedStyle(e).opacity, description: k.checkVisibility() ? k.innerText.replace(/\s+/g, " ").trim() : "",
    // 「（加工）」は、下地がベクトルか、高さの色が出ているときに付く。標高の出典の行は、高さの色だけに付いて回る
    credit: (() => { const height = !document.getElementById("attribHeight").hidden, text = document.getElementById("attribText").textContent;
      return text !== `出典 国土地理院${height || document.querySelector("[data-tile]") ? "（加工）" : ""}` ? "食い違い" : height ? "加工" : "ふつう"; })() }; });
// 帯ごとの、塗った色 [r, g, b, a]
const paintedColor = (page) => page.evaluate(() => { const p = document.querySelector(".near-height__tile").getContext("2d"); return Array.from({ length: 10 }, (_, i) => [...p.getImageData(i * 16 + 8, 9, 1, 1).data]); });
const brightness = ([r, g, b]) => .299 * r + .587 * g + .114 * b;

addCase("金沢の散歩道が近くに在るあいだだけ、土地の高さの色と説明を出し、ほかでは標高を取りにも行かない", "深川", async (page, reqs) => {
  await page.emulateMedia({ colorScheme: "light" });
  await waitAnswerShown(page); await toNearby(page);
  await waitFor(page, () => document.querySelectorAll(".near-mark").length > 0, "深川の番号が出る");
  await page.waitForTimeout(500);
  let r = await readHeight(page);
  must(!r.color && !r.description && r.credit === "ふつう" && !elevationCount(reqs), `深川で、土地の高さを出したか、取りに行った: ${JSON.stringify(r)}・${elevationCount(reqs)} 枚`);
  await page.locator('#modes [data-mode="map"]').click(); await move(page, "金沢"); await page.waitForTimeout(500);
  must(!elevationCount(reqs), "「近く」を押す前に、標高を取りに行った");
  await toNearby(page); await colorsOf(page, "ok");
  r = await readHeight(page);
  must(r.color && r.credit === "加工" && r.opacity === "0.4" && r.description === "土地の高さ 低い 高い", `色か説明が違う: ${JSON.stringify(r)}`);
  await page.locator(".attrib__btn").click();
  const sheet = await page.locator(".attrib__panel").innerText();
  must(sheet.includes("国土地理院の標高タイルを加工して作成") && sheet.includes("国土地理院最適化ベクトルタイルを加工して作成"), `出典を押しても、使った資料が出ない: ${sheet}`);
  must(await page.evaluate(() => { const b = document.querySelector(".attrib__panel").getBoundingClientRect(), a = document.querySelector(".attrib__link"), q = a.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && q.height >= 44 && a.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); }), "出典の一覧への道が、画面の外か、押せない");
  await page.keyboard.press("Escape");
  must(!await page.locator(".attrib__panel").isVisible(), "出典が Esc で閉じない");
  const c = await paintedColor(page);
  must(c[0][3] === 0, `値の無い所を塗った（低い所に見える）: ${c[0]}`);
  must(c.slice(1).every((x) => x[3] === 255) && String(c[1]) === String(c[2]) && new Set(c.slice(2).map(String)).size === 8, `高さごとの色が違う: ${JSON.stringify(c)}`);
  must(c.slice(3).every((x, i) => brightness(x) < brightness(c[i + 2])), "明るい画面で、高いほど濃くなっていない");
  const order = await page.evaluate(() => { const after = (a, b) => !!(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
    return after('[data-layer="base"]', ".near-height") && after(".near-height", '[data-layer="photo"]') && after(".near-height", '[data-layer="paint"]') && after(".near-height", ".me"); });
  must(order, "土地の高さが、下地のすぐ上に入っていない");
  const tileCount = elevationCount(reqs);
  await page.locator('#modes [data-mode="land"]').click(); await page.waitForTimeout(300);
  r = await readHeight(page);
  must(!r.color && !r.description && r.credit === "ふつう", `ほかの見かたへ替えても残っている: ${JSON.stringify(r)}`);
  await toNearby(page); await colorsOf(page, "ok");
  must(elevationCount(reqs) === tileCount, "戻っただけで、同じ標高を取り直した");
  await move(page, "帯広"); await page.waitForTimeout(300);
  r = await readHeight(page);
  must(!r.color && !r.description && r.credit === "ふつう" && elevationCount(reqs) === tileCount, `離れても残っているか、取りに行った: ${JSON.stringify(r)}`);
  return `金沢で ${tileCount} 枚`;
}, { setup: (page) => replyElevation(page) });

addCase("土地の高さは、映っている 1 枚でも読めなければ、色も説明も出さず、印は残す", "金沢", async (page, reqs) => {
  await waitAnswerShown(page); await toNearby(page); await colorsOf(page, "unreachable");
  await page.waitForTimeout(500);
  const tileCount = elevationCount(reqs); let r = await readHeight(page);
  must(tileCount >= 2 && page.dropouts === 1, `1 枚だけを落とせていない（この検査が何も見ていない）: ${page.dropouts}/${tileCount}`);
  must(!r.color && !r.description && r.credit === "ふつう", `読めないのに、残りの色か説明を出した: ${JSON.stringify(r)}`);
  must((await inspect(page)).number > 0, "土地の高さを読めないだけで、番号まで消えた");
  await page.locator('#modes [data-mode="map"]').click(); page.recovered = true; await toNearby(page); await colorsOf(page, "ok");
  r = await readHeight(page);
  must(r.description && r.credit === "加工", `読み直せたのに、説明か出典が出ない: ${JSON.stringify(r)}`);
  return `${tileCount} 枚のうち 1 枚`;
}, { setup: async (page) => { page.dropouts = 0; await page.route("**/optimal_bvmap-v1.pmtiles", (r) => r.abort());   // 下地は画像。「（加工）」が高さの色だけで決まる
  return replyElevation(page, () => !page.recovered && !page.dropouts && !!++page.dropouts); } });

addCase("土地の高さの色は、地図を動かしているあいだも消えず、明暗を替えると読み直さずに塗り直す", "金沢", async (page, reqs) => {
  await page.emulateMedia({ colorScheme: "light" });
  await waitAnswerShown(page); await toNearby(page); await colorsOf(page, "ok");
  const tileCount = elevationCount(reqs), light = await paintedColor(page);
  await page.evaluate(() => { const e = document.querySelector(".near-height"); window.disappeared = 0;
    new MutationObserver(() => { if (e.hidden || !e.isConnected || !document.getElementById("heightKey").firstChild) disappeared++; }).observe(document.getElementById("app"), { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] }); });
  const left = () => page.evaluate(() => parseFloat(document.querySelector(".near-height__tile").style.left)), before = await left();
  await page.mouse.move(200, 250); await page.mouse.down(); await page.mouse.move(240, 260, { steps: 6 });
  must(Math.abs(await left() - before - 40) < 1, "色が、地図と一緒に動いていない");
  await page.mouse.up(); await page.waitForTimeout(300); await waitAnswerShown(page);
  must(await page.evaluate(() => disappeared) === 0, "動かしたら、色か説明が消えた");
  must(elevationCount(reqs) === tileCount, "同じ所の標高を取り直した");
  // まだ読んでいない所へ引く。届くまで、前の色を残す
  page.hold = true;
  //   西へ。次の標高タイルが端に入っても、真ん中は散歩道（犀川大橋）の近くのまま
  await page.mouse.move(40, 250); await page.mouse.down(); await page.mouse.move(280, 250, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(200);
  must(page.pending.length && await page.evaluate(() => disappeared) === 0, `新しい所を読むあいだに、色か説明が消えた（待たせた ${page.pending.length} 枚）`);
  page.hold = false; for (const f of page.pending.splice(0)) await f();
  await colorsOf(page, "ok");
  const whole = elevationCount(reqs);
  await page.emulateMedia({ colorScheme: "dark" });
  await waitFor(page, (light) => { const c = document.querySelector(".near-height__tile").getContext("2d").getImageData(40, 9, 1, 1).data; return String([...c]) !== light; }, "暗い画面の色に替わる", String(light[2]));
  const dark = await paintedColor(page);
  must(dark.slice(3).every((x, i) => brightness(x) > brightness(dark[i + 2])), "暗い画面で、高いほど明るくなっていない");
  must(elevationCount(reqs) === whole, "明暗を替えただけで、標高を取り直した");
  return `${tileCount} 枚、引いて ${whole} 枚`;
}, { setup: async (page) => { await replyElevation(page); page.pending = [];
  await page.route(elevationPath, (r) => (page.hold ? void page.pending.push(() => r.fallback()) : r.fallback())); } });

addFakeCase("土地の高さの色が出ているあいだだけ、水を、その上に地図と同じ色で描く。橋は水に隠れない", "金沢", async (page, _requests, replies) => {
  const look = () => {
    const after = (a, b) => { const [from, to] = [a, b].map((selector) => document.querySelector(selector)); return !!from && !!to && !!(from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING); }, pixels = (canvas, x, y) => String(canvas.getImageData(x, y, 1, 1).data);
    const water = [...document.querySelectorAll("[data-water]")].map((c) => { const original = document.querySelector(`[data-tile="${c.dataset.water}"]`), [upper, lower] = [copyOf(c), copyOf(original)], left = c.getBoundingClientRect().left - original.getBoundingClientRect().left;
      return { position: c.style.left === original.style.left && c.style.top === original.style.top && !left, waterSpot: [pixels(upper, 40, 40), pixels(lower, 40, 40)], bridge: [pixels(upper, 40, 256), pixels(lower, 40, 256)], land: pixels(upper, 400, 40) }; });
    return { ...window.nearLook.base(), water, layer: [...document.querySelectorAll("#map > .layer")].map((e) => e.dataset.layer).join(),
      isInOrder: after(".near-height", "[data-water]") && after("[data-water]", ".me") && after("[data-water]", '[data-layer="photo"]'), dragCount: window.dragCount ?? 0 };
  };
  // 要らないあいだは、空の層も置かない（上に空の層が在ると、下の層が押しを受けても気づけない）
  const isAbsent = (r) => isFramed(r) && !r.water.length && r.layer === "base,photo,base-text";
  // 水は、地図と同じ所に、同じ色。橋は水と違う色で、陸には何も描かない。層は、高さの色のすぐ上に 1 枚。ブラウザに、絵のドラッグとして取り上げられない
  const isRight = (r) => isFramed(r) && r.water.length > 0 && r.layer === "base,base-water,photo,base-text" && r.isInOrder && !r.dragCount
    && r.water.every((x) => x.position && x.waterSpot[0] === x.waterSpot[1] && x.bridge[0] === x.bridge[1] && x.bridge[0] !== x.waterSpot[0] && x.land === "0,0,0,0");
  await page.emulateMedia({ colorScheme: "light" });
  const drawn = await watchDrawn(page, look);
  await waitAnswerShown(page); await replies.waitForEnd();
  await drawn.wait("高さの色が無いのに、水の層が在る", isAbsent);
  await toNearby(page); await colorsOf(page, "ok"); await replies.waitForEnd();
  const light = await drawn.wait("水が地図と違うか、重なる順が違う", isRight, { isAllowed: turnsOnce(isAbsent, isRight) });
  // 引いている途中も、地図と同じだけ動く。水と地図の間のずれは、途中の見張りが見る。ここでは、動いた長さを見る
  const isStaying = () => page.evaluate(() => { window.waterProbe ??= document.querySelector("[data-water]"); window.landProbe ??= document.querySelector(`[data-tile="${waterProbe.dataset.water}"]`);
    return { water: waterProbe.getBoundingClientRect().left, ground: landProbe.getBoundingClientRect().left }; });
  await page.evaluate(() => addEventListener("dragstart", () => { window.dragCount = (window.dragCount ?? 0) + 1; }, true));
  const before = await isStaying();
  await page.mouse.move(200, 250); await page.mouse.down(); await page.mouse.move(120, 230, { steps: 6 });
  const loading = await isStaying();
  must(Math.abs(loading.water - before.water + 80) <= 1 && Math.abs(loading.ground - before.ground + 80) <= 1, `80px 引いて、水と地図が一緒に動かない: ${JSON.stringify([before, loading])}`);
  await page.mouse.up(); await waitAnswerShown(page); await replies.waitForEnd();
  await drawn.wait("引いたあと、水が地図と違う", isRight);
  await page.emulateMedia({ colorScheme: "dark" }); await replies.waitForEnd();
  const isLight = (r) => isRight(r) && r.water[0].waterSpot[0] === light.water[0].waterSpot[0], isDark = (r) => isRight(r) && !isLight(r);
  await drawn.wait("暗い画面で、水が地図と違う", isDark, { isAllowed: turnsOnce(isLight, isDark) });
  // 「土地」は、道を灰色にする代わりに水を出すので、何も重ねない「地図」で見る
  await page.locator('#modes [data-mode="map"]').click(); await replies.waitForEnd();
  await drawn.wait("高さの色を消しても、水の層が在る", isAbsent, { isAllowed: turnsOnce(isDark, isAbsent) });
  return `${light.water.length} 枚`;
}, { setup: async (page) => { await addCopyOf(page); await replyElevation(page); await page.route("**/optimal_bvmap-v1.pmtiles", (r) => respondWith(r, map({ content: tile.riverAndBridge }))); } });

// 水の層は、地図の絵を水の形に切り抜いた写し。切り抜かないと、陸の上の道まで高さの色の上に出る
addFakeCase("陸の上の道は、土地の高さの色の下に在り、水と同じ層に出てこない", "金沢", async (page, _requests, replies) => {
  await page.emulateMedia({ colorScheme: "light" });
  const look = () => ({ ...window.nearLook.base(), tiles: [...document.querySelectorAll("[data-water]")].map((c) => {
    const original = document.querySelector(`[data-tile="${c.dataset.water}"]`), pixels = (e, x, y) => String(copyOf(e).getImageData(x * e.width / 512, y * e.height / 512, 1, 1).data), height = document.querySelector(".near-height");
    // 左半分が水。道は真ん中を横切り、(100, 256) では橋、(400, 256) では陸の上
    return { bridge: pixels(c, 100, 256), mapPath: pixels(original, 400, 256), waterLayerPath: pixels(c, 400, 256), belowHeight: !!height && !!(original.compareDocumentPosition(height) & Node.DOCUMENT_POSITION_FOLLOWING) }; }) });
  const drawn = await watchDrawn(page, look);
  await waitAnswerShown(page); await toNearby(page); await colorsOf(page, "ok"); await replies.waitForEnd();
  const isRight = (r) => isFramed(r) && r.tiles.length > 0 && r.tiles.every((x) => x.belowHeight && x.waterLayerPath === "0,0,0,0");
  const { tiles } = await drawn.wait("陸の上の道が、高さの色の上に出ている", isRight, { isAllowed: turnsOnce((r) => isFramed(r) && !r.tiles.length, isRight) });   // 水の層が、まだ無いのはよい
  // 場面に本当になったかだけを見るので、途中は見ない
  must(tiles.every((x) => x.mapPath.endsWith(",255") && x.bridge === x.mapPath), `陸の上の道か、橋を読めていない（この検査が何も見ていない）: ${JSON.stringify(tiles)}`);
  return `${tiles.length} 枚`;
}, { setup: async (page) => { await addCopyOf(page); await replyElevation(page); await page.route("**/optimal_bvmap-v1.pmtiles", (r) => respondWith(r, map({ content: tile.riverAndBridge }))); } });

// 番号・境目・「ここ」の、真ん中の場所と 6×6px の絵。縁は、下の地図と混ざるので撮らない。
//   続けて 2 回、場所も絵も同じになるまで撮り直す。動いている途中や、描きかけを比べない
const MARKS = [".near-mark", ".near-dot", ".me"];
const settledMarks = async (page) => {
  let shots;
  const read = async () => {
    const centers = await page.evaluate((selectors) => selectors.map((s) => { const r = [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).find((r) => r.top > 150 && r.left > 5 && r.right < innerWidth - 5); return r && [r.left + r.width / 2, r.top + r.height / 2]; }), MARKS);
    must(centers.every(Boolean), `見る印が映っていない: ${JSON.stringify(centers)}`);
    shots = []; for (const [x, y] of centers) shots.push(await page.screenshot({ clip: { x: x - 3, y: y - 3, width: 6, height: 6 } }));
    return { centers, shots: shots.map((shot) => shot.toString("base64")) };
  };
  const { centers } = await waitUntil(read, () => true, { label: "印の場所か絵" });
  return { centers, shots };
};
const averageColor = (page, png) => page.evaluate(async (base64) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob()), p = new OffscreenCanvas(image.width, image.height).getContext("2d");
  p.drawImage(image, 0, 0);
  const d = p.getImageData(0, 0, image.width, image.height).data, sum = [0, 0, 0];
  for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i];
  return `rgb(${sum.map((v) => Math.round(v / (d.length / 4)))})`;
}, png.toString("base64"));

for (const color of ["light", "dark"]) addFakeCase(`土地の高さの上でも、番号・境目・「ここ」の印の色が変わらない（${color}）`, "金沢", async (page, _requests, replies) => {
  await page.emulateMedia({ colorScheme: color });
  await waitAnswerShown(page); await provideBorder(page, [-60, -20]); await moveToAnswer(page, "帯広"); await moveToAnswer(page, "金沢");
  await toNearby(page); await colorsOf(page, "ok");
  await waitFor(page, () => document.querySelectorAll(".near-dot").length && document.querySelectorAll(".near-mark").length, "番号と境目が出る");
  const before = await settledMarks(page), ground = () => page.screenshot({ clip: { x: 20, y: 300, width: 40, height: 40 } }), previousLand = await ground();
  // 絵は画面の写しで撮るので、描かれるたびには撮れない。代わりに、印の場所と、上に何もかぶさらないことを、途中も見る
  const drawn = await watchDrawn(page, (selectors) => { const { base, boxOf, middleOf, isOnTop } = window.nearLook;
    return { ...base(), marks: selectors.map((selector) => [...document.querySelectorAll(selector)].map((e) => [e, boxOf(e)]).find(([, r]) => r && r.top > 150 && r.left > 5 && r.right < innerWidth - 5)).map((found) => found && { center: middleOf(found[1]), isOnTop: isOnTop(found[0], middleOf(found[1])) }) }; }, MARKS);
  await page.addStyleTag({ content: ".near-height{visibility:hidden}" });
  await waitFor(page, () => !document.querySelector(".near-height").checkVisibility({ visibilityProperty: true }), "高さの色が消える");
  const after = await settledMarks(page); await replies.waitForEnd();
  await drawn.wait("高さの色を消す間に、印が動いたか、何かがかぶさった", (r) => isFramed(r) && r.marks.every((mark, i) => mark?.isOnTop && String(mark.center) === String(before.centers[i])));
  must(!previousLand.equals(await ground()), "地図に色が付いていない（この検査が何も見ていない）");
  const changed = [];
  for (const [i, name] of ["番号", "境目", "ここ"].entries()) {
    if (before.shots[i].equals(after.shots[i])) continue;
    const [from, to] = [await averageColor(page, before.shots[i]), await averageColor(page, after.shots[i])];
    changed.push(`${name} 色 ${from} → ${to}・位置 ${before.centers[i]} → ${after.centers[i]}`);
  }
  must(!changed.length, `土地の高さの色を消すと、印の見え方が変わる: ${changed.join(" ／ ")}`);
  return "番号・境目・ここ";
  // 下地は、水の無い所。水の上には、高さの色が出ない
}, { setup: async (page) => { await replyElevation(page); await page.route("**/optimal_bvmap-v1.pmtiles", (r) => respondWith(r, map({ content: tile.green }))); } });

// どこでも同じ地形を返す
const serveSameLandform = (page) => page.route("**/*.geojson", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: allow, body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code: "10701" }, geometry: { type: "Polygon", coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) }));
// 端末の字の大きさを替えて見る（rem の境も一緒に動く。html の fontSize では動かない）
for (const [width, height, fontScale, emerges] of [[390, 844, 1, true], [320, 568, 1, true], [667, 375, 1, true], [390, 664, 2, true], [390, 844, 2, true], [320, 568, 2, false], [360, 640, 2, false]])
  CASES.push({ name: `「近く」の画面: 土地の高さの説明は、画面の中で、出典にも印にも答えの段にも重ならない（${width}×${height}・字 ${fontScale * 100}%）`, path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 664 }, check: async () => {
    const { chromium } = await import("playwright");
    const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * fontScale}`] });
    try {
      const page = await b.newPage({ viewport: { width: width, height: height }, serviceWorkers: "block" });
      await fakePart(page, "/pages/top.js", "start", "answerBorder");
      // 外は、標高と、どこでも同じ地形だけを返す
      await page.route((u) => u.origin !== NEXT_BASE, (r) => r.abort());
      await serveSameLandform(page);
      await page.route("**/api/**", (r) => r.fulfill({ status: 204, body: "" }));
      await replyElevation(page);
      await page.goto(`${NEXT_BASE}/?ll=${spot["金沢"]}`, { waitUntil: "domcontentloaded" });
      await waitAnswerShown(page); await provideBorder(page, [-60, -20]); await move(page, "帯広"); await move(page, "金沢");
      await toNearby(page); await colorsOf(page, "ok");
      await waitFor(page, () => /^いちばん近い(土地の境目|災害の碑)は/.test(document.getElementById("gloss").textContent), "境目の答えが出る");
      await waitFor(page, () => document.getElementById("nearNote").textContent.startsWith("点線は、散歩道の順番です"), "点線の断りが出る");
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => { const boxOf = (s) => document.querySelector(s).getBoundingClientRect(), hitItem = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const k = boxOf("#heightKey"), n = boxOf("#nearNote"), text = parseFloat(getComputedStyle(document.getElementById("nearNote")).fontSize);
        return { color: document.querySelector(".near-height").checkVisibility(), description: document.getElementById("heightKey").checkVisibility(), inside: k.left >= 0 && k.right <= innerWidth && k.top >= boxOf("#bar").bottom,
          overlapCount: [".attrib", ".me", ".me-label", "#card"].filter((s) => hitItem(k, boxOf(s))), protruding: [...document.querySelectorAll("#heightKey *")].some((e) => e.getBoundingClientRect().right > k.right + 1),
          note: Math.min(boxOf("#card").bottom, boxOf("#modes").top) - n.top >= text, x: document.documentElement.scrollWidth > innerWidth }; });
      must(r.color === r.description, `色と説明の片方だけが出ている: ${JSON.stringify(r)}`);
      must((await readHeight(page)).credit === (emerges ? "加工" : "ふつう"), "色の有る無しと、出典の字が合わない");
      must(r.color === emerges, `出す・出さないが違う: ${JSON.stringify(r)}`);
      must(!emerges || (r.inside && !r.overlapCount.length && !r.protruding), `説明が画面の外か、ほかに重なる: ${JSON.stringify(r)}`);
      must(r.note && !r.x, `点線の断りが読めないか、横にあふれる: ${JSON.stringify(r)}`);
      await mustUseFake(page, "answerBorder");
      return emerges ? "色と説明が出る" : "置けないので、色も出さない";
    } finally { await b.close(); }
  } });

// 印の説明は、「ここ」の点と選んだ番号を隠さない。隠す大きさでは出さない（端末の字の大きさを替えて見る）
for (const [width, height, scale, isShown] of [[320, 480, 1, true], [320, 480, 1.3, false], [390, 750, 2, false]])
  CASES.push(withFakeLand(LAND, { name: `「近く」の画面: 印の説明は、「ここ」の点にも選んだ番号にも重ならない（${width}×${height}・字 ${scale * 100}%）`, path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 664 }, check: async () => {
    const { chromium } = await import("playwright");
    const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * scale}`] });
    try {
      const page = await b.newPage({ viewport: { width, height }, serviceWorkers: "block" });
      await fakePart(page, "/pages/top.js", "start", "answerBorder");
      await page.addInitScript(recordSeatChange); await page.addInitScript(installNearLook);
      await replyElevation(page);
      await page.goto(`${NEXT_BASE}/?ll=${spot["富岡"]}`, { waitUntil: "domcontentloaded" });
      await waitAnswerShown(page); await provideBorder(page, [-60, -20]); await moveToAnswer(page, "帯広");
      const look = () => {
        const { base, boxOf, isHit } = window.nearLook, legend = document.getElementById("legend"), box = boxOf(legend), isCovered = (selector) => { const one = boxOf(document.querySelector(selector)); return one && !!box && isHit(one, box); };
        return { ...base(), isShown: !!box, kinds: legend.children.length, dot: isCovered(".me"), label: isCovered(".me-label"), stop: isCovered(".near-mark[aria-current] .near-mark__n") };
      };
      // 出さない大きさでは、1 度も出ない。出ているあいだは、点も札も選んだ番号も隠さない
      const drawn = await watchDrawn(page, look), seen = [], isRight = (r) => isFramed(r) && (r.isShown ? isShown && !r.dot && !r.label && !r.stop : !isShown || r.mode !== "near" || !r.kinds);   // 出す大きさで、説明が無くてよいのは、並べる種類がまだ 0 のときだけ
      for (const [placeName, hasStop, minKinds] of [["富岡", true, 3], ["金沢", false, 1]]) {
        await moveToAnswer(page, placeName); await toNearby(page); await repliesOf(page).waitForEnd();
        // 種類の数と、点と番号が在ることは、場面に本当になったかを見るだけ。途中は、まだ無くてよいが、その場所の説明が出たら消えない
        const isHere = (r) => isRight(r) && r.isShown === isShown && r.kinds >= minKinds && isAnswerOf(r, placeName);
        const r = await drawn.wait(`${placeName}: 印の説明を出す・出さないが違うか、選んだ所を隠す`, (r) => isHere(r) && r.dot !== null && (!hasStop || r.stop !== null), { isAllowed: turnsOnce(isRight, isHere) });
        seen.push(`${placeName} ${r.kinds} 種`);
      }
      await mustUseFake(page, "answerBorder");
      return `${isShown ? "重ならない" : "出さない"}（${seen.join("、")}）`;
    } finally { await b.close(); }
  } }));

addFakeCase("印の説明は、「近く」をもう 1 度押しても残り、見える印が 1 つも無くなると消える。「土地」へ移ると、読み上げの名も色の説明のものに戻る", "富岡", async (page, _requests, replies) => {
  await waitAnswerShown(page);
  const { label: colorName } = await page.evaluate(lookLegend), drawn = await watchDrawn(page, lookLegend);
  // 「近く」のあいだは、読み上げの名が替わり、説明は、見えている印の種類とずっと同じ。ほかの見かたでは、色の説明の名
  const isRight = (r) => isFramed(r) && (r.mode === "near" ? r.label === "近くにあるもの" && r.names === r.expected : r.label === colorName), isFull = (r) => isRight(r) && r.mode === "near" && countNames(r) === 3;
  await toNearby(page); await replies.waitForEnd();
  await drawn.wait("印の説明が 3 つ出ないか、読み上げの名が違う", isFull, { isAllowed: turnsOnce(isRight, isFull) });   // 初めは、1 つずつ増える
  await waitSeat(page); await page.locator('#modes [data-mode="near"]').click(); await replies.waitForEnd();
  await drawn.wait("「近く」をもう 1 度押すと、印の説明が消える", isFull);
  // 印の無い所が真ん中に来るまで引く。離さないので、選んだ場所は替わらない
  const x = 195, y = 300;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 40 && await page.locator("#legend li").count(); i++) await page.mouse.move(x, y + i * 100);
  await drawn.wait("見える印が 1 つも無いのに、印の説明が残っている", (r) => isRight(r) && !r.names, { isAllowed: isRight });
  await page.mouse.move(x, y, { steps: 4 });
  await drawn.wait("戻すと、印の説明がまた出る", isFull, { isAllowed: turnsOnce(isRight, isFull) });
  await page.mouse.up(); await replies.waitForEnd();
  // 離すと境目を頼み直すので、答えが届くまで、境目の印と説明だけが一緒に消えてよい
  await drawn.wait("離したあと、印の説明が残らない", isFull, { isAllowed: (r) => isFull(r) || (isRight(r) && r.names === "災害の碑,散歩道の目印") });
  await page.locator('#modes [data-mode="land"]').click(); await replies.waitForEnd();
  const isLand = (r) => isRight(r) && r.mode === "land";
  await drawn.wait("「土地」の色の説明が、違う名で読まれる", isLand, { isAllowed: turnsOnce(isFull, isLand) });
  return "消えて、また出る。名も戻る";
});

// ---- 部品は、最初の答えのあとに読む（near-late.js） ----
{
  const components = (u) => /\/(monuments|nearby|find-nearby|walks|nearby-words|near-mode|near-list|near-marks|near-height)\.(js|css)$/.test(u.pathname);
  const stop = async (page) => { page.stop = true; page.pending = [];
    await page.route(components, (r) => (page.stop ? void page.pending.push(r) : r.fallback())); };
  const letGo = async (page, perform = (r) => r.fallback()) => { page.stop = false; for (const r of page.pending.splice(0)) await perform(r); };
  const numbersShown = (page) => waitFor(page, () => document.getElementById("app").dataset.mode === "near" && [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility())
    && getComputedStyle(document.querySelector(":not(.edge-mark) > .near-marks")).position === "absolute", "番号が、部品の見た目で出る");

  addCase("部品が届かなくても、最初の答えが出る。届く前に押しても、押したことが残る", "富岡", async (page, reqs) => {
    await waitAnswerShown(page);
    const answer = await inspect(page);
    await toNearby(page);
    const r = await inspect(page);
    must(page.pending.length === 12, `部品を止められていない（この検査が何も見ていない）: ${page.pending.length}`);
    must(r.shownMarks === "near" && r.lead === "この場所を調べています" && !/ありません/.test(r.oneLine), `押したことが消えたか、待つあいだの字が違う: ${JSON.stringify(r)}`);
    await passTime(page, 2600, (url) => components(new URL(url)));   // 席を外すかを決めるのは 2 秒後
    must((await slot(page)).includes("near"), "部品を待つあいだに、「近く」の席を外した");
    // 待つ上限（8 秒）を過ぎるまでは待ち、過ぎたら読めなかったと言う。そのあとで届いても、組む
    await moveTo(page, "豊洲");
    must((await inspect(page)).lead === "この場所を調べています", `部品を待つのを、早くやめた: ${(await inspect(page)).lead}`);
    await page.clock.runFor(5400);
    must((await inspect(page)).lead === "災害の碑を、うまく読み込めませんでした", `待つ上限を過ぎても、読めなかったと言わない: ${(await inspect(page)).lead}`);
    await move(page, "富岡");
    must(!ownOne(reqs).some((p) => p === bundle || p === path), "部品が届く前に、束か散歩道を頼んでいる");
    await letGo(page); await numbersShown(page);
    must((await inspect(page)).lead === answer.lead, `届いたあと、目印の場所の答えが違う: ${JSON.stringify(await inspect(page))}`);
    must(ownOne(reqs).filter((p) => p === bundle).length === 1, "束を 1 回だけ読んでいない");
    return answer.lead;
  }, { setup: async (page) => { await watchTime(page); await stop(page); } });

  addCase("部品は、最初の答えより先に頼まない", null, async (page, reqs) => {
    for (let i = 0; i < 50 && !page.pending.length; i++) await page.waitForTimeout(100);
    must(page.pending.length, "地形を止められていない（この検査が何も見ていない）");
    await page.waitForTimeout(800);
    const all = () => reqs.filter((u) => components(new URL(u))), requested = () => [...new Set(all())];
    must(!requested().length, `答えが出る前に、部品を頼んでいる: ${requested()}`);
    page.stop = false; for (const r of page.pending.splice(0)) await r.abort().catch(() => {});
    for (let i = 0; i < 100 && requested().length < 12; i++) await page.waitForTimeout(100);
    must(requested().length === 12, `答えを読めなかった場所で、部品を頼んでいない: ${requested().length}`);
    // JS は、届いたのを確かめてから読むので 2 回。CSS は 1 回。それより多くは頼まない
    const counts = () => requested().map((u) => [new URL(u).pathname, all().filter((x) => x === u).length]), isOnce = ([file, n]) => n === (file.endsWith(".js") ? 2 : 1);
    for (let i = 0; i < 50 && !counts().every(isOnce); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    must(counts().every(isOnce), `同じ部品を頼む回数が違う: ${JSON.stringify(counts().filter((c) => !isOnce(c)))}`);
    return "答えのあとに 12";
  }, { setup: async (page) => { page.stop = true; page.pending = [];
    await page.route("**/*.geojson", (r) => (page.stop ? void page.pending.push(r) : r.abort())); } });

  // 止めるのは、ほかの部品も使う物。どの部品が欠けても 1 回で直ることは、計算の検査が見る
  addCase("部品を読めないとき、席を残して「読み込めませんでした」と言い、押せば読み直す", "富岡", async (page) => {
    await waitAnswerShown(page); await toNearby(page);
    await waitFor(page, () => /災害の碑を、うまく読み込めませんでした$/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
    await passTime(page, 2600);
    must((await slot(page)).includes("near"), "部品を読めないのに、「近く」の席を外した");
    await page.locator("#tall").click();
    const button = page.locator("#nearList button"), r = await inspect(page), frame = await button.boundingBox();
    must(!/ありません/.test(r.oneLine + r.lead) && await button.innerText() === "もう一度調べる" && frame.width >= 44 && frame.height >= 44, `読めなかったときの形が違う: ${JSON.stringify([r, frame])}`);
    page.refuse = false; await button.click();
    await numbersShown(page);
    await waitFor(page, () => document.querySelector("#nearList .near-list__items") && !document.querySelector("#nearList .near__again"), "読み直すと、一覧が出る");
    return r.lead;
  }, { setup: async (page) => { await watchTime(page); page.refuse = true; await page.route((u) => u.pathname === "/text/nearby-words.js", (r) => (page.refuse ? r.abort() : r.fallback())); } });

  addCase("「近く」で終わったタブを開き直すと、部品が遅れても「近く」のまま始まる", "富岡", async (page) => {
    await waitAnswerShown(page); await toNearby(page); await numbersShown(page);
    await stop(page); await page.reload({ waitUntil: "domcontentloaded" }); await waitFor(page, () => document.getElementById("app").dataset.mode === "near", "「近く」で始まる");
    for (let i = 0; i < 100 && page.pending.length < 12; i++) await page.waitForTimeout(100);
    const r = await inspect(page);
    must(page.pending.length === 12 && r.shownMarks === "near" && r.lead === "この場所を調べています", `待つあいだの形が違う: ${page.pending.length} ${JSON.stringify(r)}`);
    await letGo(page); await numbersShown(page);
    return (await inspect(page)).lead;
  });
}

addFakeCase("番号の横に名が出ているあいだだけ、地図の側の同じ名が消える", "富岡", async (page, _requests, replies) => {
  // 番号の左どなり。地図の側の名は、番号を真ん中にして書かれる
  const look = () => {
    const mark = [...document.querySelectorAll(".near-mark")].find((e) => e.textContent.includes("深川不動尊")), c = document.querySelector('[data-layer="base-text"] canvas'), seen = { ...window.nearLook.base(), hasName: !!mark?.checkVisibility(), ground: null };
    if (!mark || !c?.width) return seen;
    const [x, y] = [mark.style.left, mark.style.top].map(parseFloat), k = c.width / c.clientWidth, d = c.getContext("2d").getImageData((x - 40) * k, (y - 6) * k, 24 * k, 12 * k).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++;
    return { ...seen, ground: n };
  };
  const drawn = await watchDrawn(page, look);
  await waitAnswerShown(page); await toNearby(page); await replies.waitForEnd();
  const isRight = (r) => isFramed(r) && r.hasName && r.ground === 0, isBefore = (r) => isFramed(r) && !r.hasName;
  await drawn.wait("番号の横に名が在るのに、地図の側にも同じ名が残っている", isRight, { isAllowed: turnsOnce(isBefore, isRight) });
  await page.locator('#modes [data-mode="map"]').click(); await replies.waitForEnd();
  // 地図の側に字が戻ったかは、場面に本当になったかを見るだけ。途中は、まだ無くてよい
  const { ground } = await drawn.wait("「地図」で、同じ所に名が書かれていない（この検査が何も見ていない）", (r) => isBefore(r) && r.ground > 50, { isAllowed: turnsOnce(isRight, isBefore) });
  return `地図の側の字 ${ground} → 0`;
  // 下地の 1 枚（512px）の中で、深川不動尊の在る所
}, { setup: (page) => page.route("**/optimal_bvmap-v1.pmtiles", (r) => respondWith(r, map({ content: annotation([[381, 125, 661, "深川不動尊"]]) }))) });
