// 狭い幅の「保存」は、どの見かたでも同じ所。土地は作り物、置き方は本物。
import { NEXT_BASE, must, passTime, pressTwice, watchTime } from "../lib.mjs";
import { isSaveFloating, lookSave, modesOnWay, orHidden, pressSeat, readSave } from "../lib-map.mjs";
import { changeText, waitAnswer, waitEras } from "../lib-page.mjs";
import { ALL_READ, LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";
import { PLACES } from "../fake/places.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

const TOYOSU = "35.6553,139.7967", KANAZAWA = "36.5613,136.6563";
const land = { places: PLACES, townName: "偽物町" }, origin = NEXT_BASE, path = "/about";

const openAt = async (page, at) => { await page.goto(`${NEXT_BASE}/?ll=${at}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page); };
// 何 px の所に置くかと、浮かべるか板に入れるかは、計算の検査が見る。ここで見るのは、そのとおりに置かれて、見えて、押せて、ほかと重ならないこと
const isUsable = (save) => save.isPressable && save.visible >= 24 && !save.hits.length;
export const CASES = [
  ["ふつうのスマホ", 390, 844, true],
  ["低い画面", 375, 553, true],         // 色の意味に断りが付いて、いちばん高くなる。「保存」が逃げないと重なる
  ["低い横の画面", 667, 327, false],    // 浮かべる所が無く、答えの右に入る
].map(([name, width, height, isFloating]) => withFakeLand(land, {
  name: `「保存」は、どの見かたでも、保存しても、説明を上げ下ろししても、見えて、押せて、ほかと重ならない（${name}）`, path, origin, viewport: { width, height },
  async check(page, _requests, replies) {
    const isRight = (save) => isUsable(save) && save.isFloating === isFloating;
    if (height < 560) replies.breakAfter("landCover.readWithin", 1, "timeout");
    const drawn = await watchDrawn(page, lookSave);
    await openAt(page, KANAZAWA);
    await replies.waitForEnd(); await drawn.wait("開いたとき", isRight, { isAllowed: orHidden(isRight) });
    let last = "map";
    for (const mode of ["land", "meiji", "photo", "near", "map"]) {
      const shown = modesOnWay(last, mode);   // 途中で選ばれていてよいのは、前の見かたか、押した見かただけ
      await pressSeat(page, mode, mode); await replies.waitForEnd();
      await drawn.wait(mode, (save) => isRight(save) && save.mode === mode, { isAllowed: (save) => isRight(save) && shown.includes(save.mode) });
      last = mode;
    }
    const { bottom, right } = await readSave(page), isStill = (save) => isRight(save) && (!isFloating || (save.bottom === bottom && save.right === right));
    await page.locator("#save").click(); await replies.waitForEnd();
    await drawn.wait("保存したとき、ボタンが動いたか、1 行に重なる", (save) => isStill(save) && save.pressed === "true", { isAllowed: isStill });
    await page.locator("#tall").click(); await replies.waitForEnd();
    must(await page.evaluate(() => document.getElementById("app").dataset.tall) === "more", "説明が上がらない（この検査が何も見ていない）");
    await drawn.wait("説明を上げたとき", isRight, { isAllowed: isRight });
    await page.locator("#close").click(); await replies.waitForEnd();
    await drawn.wait("説明を下ろしても、元の所に戻らない", isStill, { isAllowed: isRight });
    return "5 つの見かた・保存したとき・説明の上げ下ろし";
  },
}));

CASES.push(withFakeLand(land, { name: "字を 2 倍にしても、「保存」の丸は 80px まで（390×844）", path, origin, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, lookSave);
    await openAt(page, TOYOSU); await replies.waitForEnd(); await drawn.check("開いたとき", orHidden(isSaveFloating()));
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; dispatchEvent(new Event("resize")); });
    await replies.waitForEnd();
    const { width, height } = await drawn.wait("字 200%", isSaveFloating({ size: 80, right: 24, canRise: true }));
    return `${width}×${height}`;
  } }));

// 横向きで字が 2 倍だと、いちばん低い。字の大きさは、rem の境も動くように、端末の設定で替える
// 行き先のくわしく画面は、どの取得先も読む
const allRead = { places: [createPlace("豊洲", TOYOSU, { ...ALL_READ, eastSide: { from: 150, landform: LANDFORM.floodPlain, landCover: LAND_COVER.paddy } })], townName: "偽物町" };
// 「昔」の板。画面の中で動く。どれも、上の端の近くから下の端の近くまで、指の当たる所に在るか
const lookPast = () => {
  const app = document.getElementById("app"), card = document.getElementById("card").getBoundingClientRect();
  const see = (q) => {
    const el = document.querySelector(q), r = el?.getBoundingClientRect();
    if (!el?.checkVisibility({ visibilityProperty: true }) || !r.height) return null;
    const isOn = (y) => el.contains(document.elementFromPoint(r.x + r.width / 2, y));
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), x: r.x + r.width / 2, y: r.y + r.height / 2, isPressable: r.width >= 44 && r.height >= 44 && [r.top + 2, r.y + r.height / 2, r.bottom - 2].every(isOn) };
  };
  return { isOpen: app.dataset.tall === "more", mode: app.dataset.submode ?? app.dataset.mode, focus: document.activeElement.id, isFocusInside: document.getElementById("card").contains(document.activeElement),
    open: see(":is(.stack, .act__row) > #tall"), floatingSave: see(".stack > #save"), floatingLegend: see(".corner > #legend"), mark: see(".me"), search: see("#bar"), credit: see("#attrib summary"),
    answer: see("#gloss"), close: see("#close"), buttons: ["#deepLink", "#share", "#save"].map((q) => see(`.acts > ${q}`)), legend: see(".act > #legend"), isLegendWhole: !document.querySelector(".legend__more"), era: see(".era[aria-pressed=true]"),
    cardTop: Math.round(card.top), isHalf: card.height <= innerHeight / 2 + 1 };
};
for (const [width, height, fontScale] of [[390, 844, 1], [320, 568, 1], [667, 375, 1], [390, 844, 2], [667, 375, 2]]) CASES.push(withFakeLand(allRead, { name: `「昔」の「説明」を押すと、年代の帯の上に、答え・「くわしく」「共有」「保存」・色の意味が出る。年代を替えても開いたまま、閉じると「説明」へ戻る（${width}×${height}・字 ${fontScale * 100}%）`, path, origin, viewport: { width, height },
  check: () => changeText(fontScale, { width, height }, async (page) => {
    const look = () => page.evaluate(lookPast), isLowest = height < 400 && fontScale > 1;
    const mustBeClosed = async (mode) => {
      const now = await look(), { hits } = await readSave(page);
      must(!now.isOpen && now.mode === mode && now.open?.isPressable && !now.buttons.some(Boolean) && now.era?.isPressable && !hits.length, `${mode}: 閉じた形が違う: ${hits} ${JSON.stringify(now)}`);
    };
    const mustBeOpen = async (mode) => {
      const now = await look(), { answer, close, buttons, legend, era, credit, mark } = now;
      must(now.isOpen && now.mode === mode && !now.open && !now.floatingSave && !now.floatingLegend && now.isHalf, `${mode}: 開いた形が違う: ${JSON.stringify(now)}`);
      must(era?.isPressable && credit && credit.top < now.cardTop, `${mode}: 帯か、出典が見えない: ${JSON.stringify(now)}`);
      must(buttons.every((one) => one?.isPressable), `${mode}: 3 つのボタンが押せない: ${JSON.stringify(now)}`);
      if (isLowest) return;   // 地図の残らない高さ。答えの続きと色の意味は、板の中で送る
      must(mark && mark.bottom <= now.cardTop && !(now.search && mark.top < now.search.bottom), `${mode}: 「ここ」が見えない: ${JSON.stringify(now)}`);
      must(answer && close?.isPressable && buttons.every((one) => one.top === buttons[0].top) && buttons[0].left < buttons[1].left && buttons[1].left < buttons[2].left, `${mode}: 答えか 3 つのボタンが違う: ${JSON.stringify(now)}`);
      must(width > height ? buttons[0].left > answer.left && buttons[0].top < answer.bottom : buttons[0].top >= answer.bottom, `${mode}: 答えとボタンの並びが違う: ${JSON.stringify(now)}`);
      must(mode === "photo" ? !legend : legend?.top >= buttons[0].bottom && legend.bottom <= era.top && now.isLegendWhole, `${mode}: 色の意味が違う: ${JSON.stringify(now)}`);
    };
    await openAt(page, TOYOSU);
    await pressSeat(page, "meiji", "meiji"); await repliesOf(page).waitForEnd(); await mustBeClosed("meiji");
    await page.locator("#tall").click(); await repliesOf(page).waitForEnd(); await mustBeOpen("meiji");
    must((await look()).isFocusInside, "開いても、焦点が板の中に無い");
    await pressSeat(page, "photo", "photo"); await repliesOf(page).waitForEnd(); await mustBeOpen("photo");
    await page.keyboard.press("Escape"); await repliesOf(page).waitForEnd(); await mustBeClosed("photo");
    must((await look()).focus === "tall", "閉じても、焦点が「説明」に戻らない");
    await page.keyboard.press("Enter"); await repliesOf(page).waitForEnd(); await mustBeOpen("photo");
    await pressSeat(page, "land", "land"); await repliesOf(page).waitForEnd();
    must(!(await look()).isOpen, "下のボタンで見かたを替えても、板が閉じない");
    await pressSeat(page, "photo", "photo"); await repliesOf(page).waitForEnd(); await mustBeClosed("photo");
    await page.locator("#tall").focus(); await page.keyboard.press("Enter"); await repliesOf(page).waitForEnd();
    await page.locator("#deepLink").click(); await page.waitForURL((url) => url.pathname === "/deep" && url.searchParams.get("ll").split(",").map(Number).join() === TOYOSU);
    return "明治期でも写真でも";
  }) }));

CASES.push(withFakeLand(allRead, { name: "「昔」から見かたを替えてすぐ、「説明」の在った所を押しても、地図の場所は替わらない", path, origin, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    await openAt(page, TOYOSU); await pressSeat(page, "meiji", "meiji"); await replies.waitForEnd();
    const { open } = await page.evaluate(lookPast), place = () => page.evaluate(() => document.getElementById("deepLink").href), before = await place();
    const seat = await page.locator('.tabs__item[data-mode="map"]').boundingBox(), at = [open.x, open.y];
    await pressTwice(page, [seat.x + seat.width / 2, seat.y + seat.height / 2], at, { waitBetween: () => page.waitForFunction(([x, y]) => { const el = document.elementFromPoint(x, y); return el?.closest("#map") && !el.closest("button,a,details"); }, at) });
    await replies.waitForEnd();
    must((await page.evaluate(lookPast)).mode === "map" && await place() === before, `場所が替わった: ${before} → ${await place()}`);
    await page.mouse.click(open.x, open.y - 100); await replies.waitForEnd();
    must(await place() !== before, "離れた所を押しても、場所が替わらない（この検査が何も見ていない）");
    return "「地図」へ";
  } }));

// 見張りが見えなくなったら、上の検査は、途中の間違いに気づかないまま緑になる
CASES.push(withFakeLand(land, { name: "「保存」が 1 回描かれる間だけ 60px 下に出て戻っても、途中の見張りが見つける", path, origin, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, lookSave);
    await openAt(page, TOYOSU); await replies.waitForEnd(); await drawn.check("開いたとき", orHidden(isSaveFloating()));
    await page.evaluate(() => new Promise((done) => {
      const save = document.getElementById("save");
      save.style.transform = "translateY(60px)";
      requestAnimationFrame(() => requestAnimationFrame(() => { save.style.transform = ""; done(); }));
    }));
    const said = await drawn.check("ずらしたあと", isSaveFloating()).then(() => "落ちなかった", (error) => error.message);
    must(/^ずらしたあと: 途中で、違う姿が出た: .*"bottom":54,/.test(said), `見張りが見つけていない: ${said}`);
    return said.slice(0, 40);
  } }));

// 時計を自分で進める検査でも、見張りが見えていること。土地は要らないので、紹介画面に、目印を 1 つ置いて見る
CASES.push({ name: "時計を進めている間だけ、250 ミリ秒、60px 下に出て戻っても、途中の見張りが見つける。時計を先に入れ替えた画面では、見張りを始めない", path, origin, viewport: { width: 390, height: 844 },
  async check(page) {
    await page.evaluate(() => { document.body.append(Object.assign(document.createElement("p"), { id: "clockMark", textContent: "目印", style: "position:fixed;left:10px;top:100px;width:56px;height:56px;margin:0" })); });
    const isInPlace = ({ mark }) => mark?.top === 100;
    // 見張りが先、時計はあと
    const drawn = await watchDrawn(page, { mark: "#clockMark" });
    await watchTime(page);
    await passTime(page, 600);
    await drawn.check("何も起きない間", isInPlace);
    // 画面の時計で 300 ミリ秒後から 250 ミリ秒だけ、ずらす
    await page.evaluate(() => { const mark = document.getElementById("clockMark"); setTimeout(() => { mark.style.top = "160px"; }, 300); setTimeout(() => { mark.style.top = "100px"; }, 550); });
    await passTime(page, 1500);
    const said = await drawn.check("ずらしたあと", isInPlace).then(() => "落ちなかった", (error) => error.message);
    must(/^ずらしたあと: 途中で、違う姿が出た: \d+〜\d+ ミリ秒に mark 左 10・上 160・/.test(said), `見張りが見つけていない: ${said}`);
    // あとで開くタブは、時計が先になる。見逃したまま緑にせず、始める所で落ちる
    const [other] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("/about"); })]);
    await other.waitForLoadState("domcontentloaded");
    const refused = await watchDrawn(other, { mark: "#clockMark" }).then(() => "始まった", (error) => error.message);
    await other.close();
    must(/^見張り: 時計を入れ替えた（watchTime）あとで、見張りを始めている/.test(refused), `時計が先の画面で、見張りが始まった: ${refused}`);
    return said.slice(0, 60);
  } });
