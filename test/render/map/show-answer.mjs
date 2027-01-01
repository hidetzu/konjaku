// 実描画 — 答えの板。場所を移ったあとの板が、その場所を初めから開いた板と同じこと。待つあいだは、前の答えを丸ごと残すこと。
import { pressSeat } from "../lib-map.mjs";
import { NEXT_BASE, must } from "../lib.mjs";
import { LANDFORM, LAND_COVER, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";

const FAN = 10501, EARLIER = { photos: "ok", elevation: 3, landCover: "absent" };   // 扇状地
const landOf = (landform) => ({ ...EARLIER, landform, artificialLandform: landform, coarseLandform: landform });
const classified = (landform, from) => ({ ...landOf("absent"), landform, eastSide: { from, landform: LANDFORM.formerWater } });
// 境目は、初めの場所と「区分が在る場所」にだけ在る。東へ 60m と 90m
const START = [35.6553, 139.7967], START_LAND = classified(FAN, 60);
const PLACES = {
  "区分が在る場所": { point: [35.6553, 139.8967], land: classified(LANDFORM.terrace, 90), answer: "台地", canShare: true },
  "区分の無い場所": { point: [35.6553, 139.9967], land: landOf("absent"), answer: "まだ分類できていません" },
  "地形を読めない場所": { point: [35.6553, 140.0967], land: landOf({ error: "serverError" }), answer: "うまく読み込めませんでした" },
  "どちらも読めない場所": { point: [35.6553, 140.1967], land: { ...landOf({ error: "serverError" }), landCover: { error: "serverError" } }, answer: "うまく読み込めませんでした" },
};
const createPlaces = (startLand) => [createPlace("初めの場所", START.join(), startLand), ...Object.entries(PLACES).map(([name, { point, land }]) => createPlace(name, point.join(), land))];

const settleTo = async (page, replies, text, options) => {
  await replies.waitForEnd(options);
  const answer = await page.textContent("#gloss"); must(answer.includes(text), `「${text}」と答えるはずが「${answer}」`);
};
const pressHere = async (page, [lat, lon]) => {
  await page.evaluate(([latitude, longitude]) => { navigator.geolocation.getCurrentPosition = (done) => done({ coords: { latitude, longitude } }); }, [lat, lon]);
  await page.click("#here");
};
// 見えている字と、押せる物の行き先。狭い幅では、説明を上げてから見る。名乗りは、来かたで違うので入れない
const readPanel = async (page, replies) => {
  await page.evaluate(() => { document.getElementById("why").open = true; if (document.getElementById("app").dataset.tall === "map") document.getElementById("pin").click(); });
  await replies.waitForEnd();
  if (await page.locator("#tall").isVisible() && await page.getAttribute("#tall", "aria-expanded") === "false") { await page.click("#tall"); await replies.waitForEnd(); }
  return page.evaluate(() => {
    const isVisible = (e) => e.checkVisibility({ visibilityProperty: true }), panel = {};
    for (const id of ["kickNote", "say", "glossSrc", "gloss", "sub", "glossNote", "edgeText", "legend", "story", "name", "meijiRow", "photoRow", "save", "share", "tall", "deepLink"]) {
      const e = document.getElementById(id);
      panel[id] = isVisible(e) ? `${e.innerText} ${e.getAttribute("href") ?? ""}`.trim() : null;
    }
    return { ...panel, isRowSelected: document.getElementById("edge").hasAttribute("aria-current"), rings: [...document.querySelectorAll(".edge-mark .near-dot")].filter(isVisible).length };
  });
};
// 初めの場所に、前の物として残りうる境目の行と輪が出ていること
const start = async (page, replies) => {
  await settleTo(page, replies, "扇状地");
  const { edgeText, rings } = await readPanel(page, replies);
  must(edgeText?.includes("60m") && rings === 1, `初めの場所に、境目の行と輪が出ていない: ${edgeText}・輪 ${rings}（この検査が何も見ていない）`);
  await page.evaluate(() => document.getElementById("edge").setAttribute("aria-current", "true"));   // 輪を押して、行を選んだときと同じ
};

export const CASES = [];
const add = (name, width, check, { startLand = START_LAND, setup } = {}) => CASES.push(withFakeLand({ places: createPlaces(startLand) }, {
  name: `答えの板: ${name}（${width}px）`, path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width, height: 800 }, setup, check: (page, _requests, replies) => check(page, replies) }));

for (const width of [1280, 390]) add("移ったあとは、その場所を初めから開いた板と同じ。前の場所の物を残さない", width, async (page, replies) => {
  const openAt = async (point) => { await page.evaluate(() => sessionStorage.clear()); await page.goto(`${NEXT_BASE}/?ll=${point}`); };
  for (const [name, { point, answer, canShare = false }] of Object.entries(PLACES)) {
    await openAt(START); await start(page, replies);
    await pressHere(page, point); await settleTo(page, replies, answer);
    const moved = await readPanel(page, replies);
    await openAt(point); await settleTo(page, replies, answer);
    const opened = await readPanel(page, replies), rest = Object.keys(opened).filter((key) => moved[key] !== opened[key]);
    must(!rest.length, `${name}へ移ったあとが、初めから開いた板と違う: ${rest.map((key) => `${key} は「${moved[key]}」、初めからなら「${opened[key]}」`).join(" ／ ")}`);
    must((moved.share !== null) === canShare, `${name}で、「共有」が${canShare ? "出ない" : "出ている"}`);
  }
  return `${Object.keys(PLACES).join("・")}で同じ`;
});

// 次の場所の地形だけを止めて、調べ始めた所まで進める。返りの放す口で、答えが出る
const holdNext = async (page, replies, { point, answer }) => {
  const held = replies.hold("landform.findAt");
  await pressHere(page, point); await replies.waitForEnd({ isHeldFine: true });
  must(await page.getAttribute("#pin", "aria-label") === "いまいる場所", "次の場所を調べ始めていない（この検査が何も見ていない）");
  return async () => { held.release(); await settleTo(page, replies, answer); };
};

add("次の答えを待つあいだは、名乗りも見出しも行き先も前の場所のまま。答えと一緒に替わる", 1280, async (page, replies) => {
  await start(page, replies);
  const see = () => page.evaluate(() => ({ origin: document.getElementById("kickText").textContent, answer: document.getElementById("gloss").textContent, link: document.getElementById("deepLink").href }));
  const before = await see(), release = await holdNext(page, replies, PLACES["区分が在る場所"]), waiting = await see();
  must(Object.keys(before).every((key) => waiting[key] === before[key]), `答えを待つあいだに、板の一部だけ替わった: ${JSON.stringify([before, waiting])}`);
  await release();
  const after = await see();
  must(after.origin === "いまいる場所" && after.link !== before.link, `答えが出たのに、名乗りか行き先が前のまま: ${JSON.stringify(after)}`);
  return `「${before.origin}」→「${after.origin}」`;
});

add("答えを待つあいだに、板の高さを替えるボタンへ移した焦点は、答えが届いても外れない", 390, async (page, replies) => {
  await start(page, replies);
  const release = await holdNext(page, replies, PLACES["区分が在る場所"]), focused = () => page.evaluate(() => document.activeElement.id);
  await page.focus("#tall"); must(await focused() === "tall", "待つあいだに、ボタンへ焦点を移せていない");
  await release();
  must(await focused() === "tall", `答えが届いたら、焦点が ${await focused() || "どこにも無い所"} へ移った`);
  return "焦点はボタンのまま";
});

// 帯は、席が入れ替わってから少しのあいだ、指とマウスの押しを受けない。キーは、いつでも受ける
const chooseMode = (page, mode) => page.locator(`#modes [data-mode=${mode}]`).press("Enter");
const spokenOf = (page) => page.evaluate(() => globalThis.spoken);
add("「近く」の見出しは、場所が替わるたびに 1 度ずつ読み上げる。地形を読めない場所では、断りが最後に残る", 1280, async (page, replies) => {
  await start(page, replies);
  await chooseMode(page, "near"); await settleTo(page, replies, "東へ 60m 先");
  const first = await page.textContent("#gloss");
  // 見出しのあとに写真が届くと、板をもう 1 度描く。読み上げは増えない
  const photos = replies.hold("photos");
  await pressHere(page, PLACES["区分が在る場所"].point); await settleTo(page, replies, "東へ 90m 先", { isHeldFine: true });
  photos.release(); await replies.waitForEnd();
  const heads = [first, await page.textContent("#gloss")], spoken = await spokenOf(page), counts = heads.map((head) => spoken.filter((text) => text === head).length);
  must(counts.every((count) => count === 1), `読み上げた数が 1 度ずつでない: ${counts}（${JSON.stringify(spoken)}）`);
  await pressHere(page, PLACES["地形を読めない場所"].point); await settleTo(page, replies, "うまく読み込めませんでした");
  const last = (await spokenOf(page)).at(-1);
  must(last.endsWith("もう一度お試しください"), `最後に残ったのが断りでない: ${last}`);
  return [...heads, last].join(" → ");
}, { setup: (page) => watchVoice(page) });

add("「明治期」で近い昔の水面が見つかると、見出しをもう 1 度読み上げ、あとから境目が届いても消えない", 1280, async (page, replies) => {
  await replies.waitForEnd({ isHeldFine: true });
  await chooseMode(page, "past"); await replies.waitForEnd({ isHeldFine: true });
  const line = await page.textContent("#sub"), spoken = await spokenOf(page);
  must(line.startsWith("東へ"), `近い昔の水面が出ていない: ${line}`);
  must(spoken.at(-1)?.includes(line), `近い昔の水面を読み上げていない: ${JSON.stringify(spoken)}`);
  page.held.release(); await replies.waitForEnd();
  const after = await page.textContent("#sub");
  must(after === line, `境目が届いたら、「${line}」が「${after}」になった`);
  await chooseMode(page, "map"); await replies.waitForEnd();
  must((await page.textContent("#edgeText")).includes("60m"), "境目が届いていない（この検査が何も見ていない）");
  return line;
}, { startLand: { ...START_LAND, landCover: { empty: "noClass" }, eastSide: { ...START_LAND.eastSide, landCover: LAND_COVER.openWater } },
  async setup(page, replies) { page.held = replies.hold("landform.readAround"); await watchVoice(page); } });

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
    await pressSeat(page, "photo", "写真"); await replies.waitForEnd({ isHeldFine: true });
    const last = await page.evaluate(() => spoken.at(-1)); must(last === `${PHOTO}。${AGAIN}`, `「写真」へ替えたあとの読み上げが違う: ${last}`);
    page.held.release(); await replies.waitForEnd();
    must(await page.evaluate(() => spoken.at(-1)) === last, "明治期が届いたら、また読んだ");
    return last;
  },
}));

// どの組で何を出すかは、計算の検査が見る。ここでは、あとから届いた「写真が無い」で、画面が替わることを見る
// 1 度読んだ場所の返事は、止められない。場面ごとに、場所を分ける
const PAST = { ...LAND, photos: "ok", landform: LANDFORM.terrace }, NO_PHOTO = "この場所には、昔の空中写真が残っていません", UNREAD_COVER = "明治期の地図を、うまく読み込めませんでした";
const PAST_PLACES = { "写真が在る場所": [START, PAST], "写真だけ無い場所": [NEXT, { ...PAST, photos: "absent" }], "写真が無く、明治期を読めない場所": [[35.6553, 140.0], { ...PAST, photos: "absent", landCover: { error: "serverError" } }], "ほかの写真だけ無い場所": [[35.6553, 140.2], { ...PAST, photos: "absent" }], "どちらも無い場所": [[35.6553, 140.1], { ...PAST, photos: "absent", landCover: "absent" }] };
CASES.push(withFakeLand({ places: Object.entries(PAST_PLACES).map(([name, [point, land]]) => createPlace(name, point.join(), land)) }, {
  name: "「昔」の写真を選んだまま、写真の無い場所へ移ると、あとから返事が届いても「調べています」は残らず、明治期に替わって、写真が無いと言う",
  path: "/about", origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async check(page, _requests, replies) {
    const see = () => page.evaluate(() => ({ mode: document.getElementById("app").dataset.submode ?? document.getElementById("app").dataset.mode, answer: document.getElementById("gloss").textContent, notice: document.getElementById("say").textContent }));
    const wrong = [];
    const expect = async (when, mode, answer, notice) => { const now = await see(); if (now.mode !== mode || !now.answer.includes(answer) || now.notice !== notice) wrong.push(`${when}: ${JSON.stringify(now)}`); };
    for (const [when, name, pressWhileWaiting, mode, answer, notice] of [
      ["「地図」へ戻って移り、写真の返事の前に「昔」を押す", "写真だけ無い場所", "past", "meiji", WATER, NO_PHOTO],
      ["写真を見たまま移る。明治期は読めない", "写真が無く、明治期を読めない場所", null, "meiji", UNREAD_COVER, NO_PHOTO],
      ["明治期を見たまま移り、写真の返事の前に、残っている年代を押す", "ほかの写真だけ無い場所", "era", "meiji", WATER, NO_PHOTO],
      ["写真を見たまま移る。どちらも無い", "どちらも無い場所", null, "map", "", "この場所には、昔の地図も空中写真もありません"],
    ]) {
      await page.goto(`${NEXT_BASE}/?ll=${START}`, { waitUntil: "domcontentloaded" }); await replies.waitForEnd();
      await pressSeat(page, "photo", "写真"); await replies.waitForEnd();
      if (pressWhileWaiting === "past") await chooseMode(page, "map");
      if (pressWhileWaiting === "era") await pressSeat(page, "meiji", "明治期");
      await replies.waitForEnd();
      const photos = replies.hold("photos");
      await pressHere(page, PAST_PLACES[name][0]); await replies.waitForEnd({ isHeldFine: true });
      if (pressWhileWaiting === "past") await chooseMode(page, "past");
      if (pressWhileWaiting === "era") await page.locator("#eras .era[data-era='1945']").press("Enter");
      await replies.waitForEnd({ isHeldFine: true });
      if (pressWhileWaiting) await expect(`${when}（返事の前）`, "photo", "調べています", "");
      photos.release(); await replies.waitForEnd();
      await expect(when, mode, answer, notice);
    }
    must(!wrong.length, wrong.join(" ／ "));
    return "4 通り";
  },
}));
CASES.push(withFakeLand({ places: [createPlace("明治期だけ無い場所", START.join(), { ...PAST, landCover: "absent" })] }, {
  name: "明治期の返事の前に「昔」を押すと、あとから無いと分かっても、写真には替えず、明治期が無いと言う",
  path: `/?ll=${START}`, origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page, replies) { page.held = replies.hold("landCover.findAt"); },
  async check(page, _requests, replies) {
    await replies.waitForEnd({ isHeldFine: true }); await chooseMode(page, "past"); await settleTo(page, replies, "調べています", { isHeldFine: true });
    page.held.release(); await settleTo(page, replies, "明治期の地図の範囲の外です");
    const shown = await page.getAttribute("#app", "data-submode"); must(shown === "meiji", `押した明治期が、${shown} に替わった`);
    return await page.textContent("#gloss");
  },
}));
