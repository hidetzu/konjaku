// 色の意味の「ほか N 種を見る」で開く一覧の検査。開いている間も、出典が見えて押せること。一覧を最後まで送れること。
import { NEXT_BASE, must } from "../lib.mjs";
import { toFormation } from "../lib-map.mjs";
import { DESKTOP_WIDTH, SP, changeText, waitAnswer } from "../lib-page.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";

export const CASES = [];
// 狭い区分を 7 つ並べる。どの幅でも、色の意味に入りきらず、口が出る
const AT = "35.6553,139.7967", REST = { artificialLandform: "absent", landCover: LAND_COVER.openWater, photos: "ok" };
const MANY_CLASSES = [10301, 10401, 10501, 10503, 10504, 10703, 10704].map((landform, i) =>
  createPlace(`区分 ${landform}`, `${35.6565 - (i % 2) * .0024},${139.7955 + Math.floor(i / 2) * .0008}`, { reach: 30, landform, ...REST }));
const LAND = { places: [...MANY_CLASSES, createPlace("まわり", AT, { landform: LANDFORM.formerWater, ...REST })], townName: "偽物町" };

const openPlace = async (page, replies) => {
  await page.goto(`${NEXT_BASE}/?ll=${AT}`, { waitUntil: "domcontentloaded" });
  await waitAnswer(page); await toFormation(page); await replies.waitForEnd();
};
const pressMore = async (page, replies) => {
  const more = page.locator(".legend__more button:visible");
  must(await more.count(), "「ほか N 種を見る」が出ていない（この検査が何も見ていない）");
  await more.click(); await replies.waitForEnd();
  must(await page.locator("#sheet").isVisible(), "押しても、一覧が開かない");
};
const openList = async (page, replies) => { await openPlace(page, replies); await pressMore(page, replies); };
// 出典の札は 15 か所、押せる箱は真ん中を見る。一覧は、頭と、いちばん下まで送った形を見る
const look = (page) => page.evaluate(() => {
  const box = (selector) => document.querySelector(selector).getBoundingClientRect();
  const isFront = (selector, x, y) => !!document.elementFromPoint(x, y)?.closest(selector);
  const isCenterFront = (selector) => { const r = box(selector); return isFront(selector, r.x + r.width / 2, r.y + r.height / 2); };
  const text = box("#attribText"), sheet = document.getElementById("sheet"), rows = [...document.querySelectorAll("#sheetList li")];
  const covered = [.1, .3, .5, .7, .9].flatMap((x) => [.2, .5, .8].map((y) => [text.x + text.width * x, text.y + text.height * y])).filter(([x, y]) => !isFront("#attribText", x, y)).length;
  sheet.scrollTop = 0;
  const atTop = { isTitleSeen: isCenterFront("#sheet h2"), isCloseSeen: isCenterFront("#sheetClose") };
  sheet.scrollTop = sheet.scrollHeight;
  const last = rows.at(-1).getBoundingClientRect(), frame = sheet.getBoundingClientRect();
  const isLastSeen = last.bottom <= frame.bottom && last.top >= frame.top && isFront("#sheetList li:last-child", last.x + last.width / 2, last.y + last.height / 2);
  const sent = Math.round(sheet.scrollTop);
  sheet.scrollTop = 0;
  const seenRows = rows.filter((row) => { const r = row.getBoundingClientRect(); return r.top >= frame.top && r.bottom <= frame.bottom; }).length;
  // 最初の区分の、1 行目の字の箱。上から何 px 見えているか
  const range = document.createRange(); range.selectNodeContents(rows[0].querySelector("span"));
  const line = range.getClientRects()[0], firstSeen = [Math.floor(Math.min(line.bottom, frame.bottom) - line.top), Math.round(line.height)];
  const closeBox = box("#sheetClose"), isCloseWide = closeBox.width >= 44 && closeBox.height >= 44;
  // 次の行の頭が見えているか。行の切れ目で終わると、そこで全部に見える
  const next = rows[seenRows]?.getBoundingClientRect(), isMoreSeen = !next || next.top + 8 <= frame.bottom;
  return { covered, seenRows, firstSeen, isCloseWide, isMoreSeen, isCreditPressable: isCenterFront(".attrib__btn"), ...atTop, isLastSeen, rows: rows.length, sent,
    isBelowBrand: Math.round(frame.top) >= Math.round(box(".brand").bottom), list: [frame.top, frame.bottom].map(Math.round), credit: [text.top, text.bottom].map(Math.round) };
});
// 広い幅の一覧は、左の板の下のボタンが終わりに掛かる。そこは、ここでは見ない
const checkOpen = async (page, { isWide = false, isLow = false, minRows = 2 } = {}) => {
  const seen = await look(page), said = JSON.stringify(seen);
  must(!seen.covered && seen.isCreditPressable, `一覧を開いたら、出典が覆われた: ${said}`);
  must(seen.isTitleSeen && seen.isCloseSeen && seen.isCloseWide && seen.isBelowBrand, `一覧の見出しか「閉じる」が見えない: ${said}`);
  must(isWide || seen.isLastSeen, `一覧を最後まで送れない: ${said}`);
  must(seen.seenRows >= minRows, `送らずに見える区分が ${minRows} 行に足りない: ${said}`);
  must(seen.firstSeen[0] >= seen.firstSeen[1] / 2, `最初の区分の字の、上半分が見えない: ${said}`);
  must(!isLow || seen.isMoreSeen, `続きが在ると分からない: ${said}`);
  return `一覧 ${seen.list.join("〜")}（${seen.rows} 種・送らずに ${seen.seenRows} 行・最初の字 ${seen.firstSeen.join("/")}px・送り ${seen.sent}px）・出典 ${seen.credit.join("〜")}`;
};
// 開いたまま出典を押すと、説明が一覧の上に出る。もう一度押すとたたむ。「閉じる」で一覧も閉じる
const pressBoth = async (page) => {
  const link = page.locator(".attrib__link").first();
  await page.locator(".attrib__btn").click();
  must(await link.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), "出典を押しても、国土地理院への道が見えない");
  await page.locator(".attrib__btn").click();
  await page.locator("#sheetClose").click();
  must(!await page.locator("#sheet").isVisible(), "「閉じる」で、一覧が閉じない");
  must(await page.locator(".legend__more button").evaluate((el) => el === document.activeElement), "閉じたあと、押した口へ戻らない");
};

// 320×568・字 200% は、見出しが 3 行に折れて、区分は 1 行も入り切らない。最初の区分の字の上半分が見えることと、送れることを見る
for (const [width, height, fontScale] of [[320, 568, 1], [375, 667, 1], [390, 844, 1], [699, 900, 1], [320, 568, 2], [390, 844, 2], [667, 375, 1], [740, 360, 1], [DESKTOP_WIDTH.width, DESKTOP_WIDTH.height, 1]]) CASES.push(withFakeLand(LAND, {
  name: `色の意味の一覧を開いても、出典が見えて押せて、一覧は最後まで送れる（${width}×${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(fontScale, { width, height }, async (page) => {
    await openList(page, repliesOf(page));
    const said = await checkOpen(page, { isWide: width >= 700, isLow: height < 400, minRows: width === 320 && fontScale === 2 ? 0 : 2 });
    await pressBoth(page);
    return said;
  }),
}));
CASES.push(withFakeLand(LAND, {
  name: "色の意味の一覧を開いたまま、画面の大きさや答えの板の高さが替わっても、出典を覆わない（390×844 → 320×568）",
  path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    await openList(page, replies);
    await page.setViewportSize({ width: 320, height: 568 }); await replies.waitForEnd();
    must(await page.locator("#sheet").isVisible(), "大きさが替わったら、一覧が閉じた（この検査が何も見ていない）");
    const said = await checkOpen(page), readTop = () => page.locator("#attrib").evaluate((el) => Math.round(el.getBoundingClientRect().top)), before = await readTop();
    // 答えが長くなった形。出典の字も幅も替わらず、場所だけが上がる
    await page.locator("#card").evaluate((el) => { el.style.paddingBottom = "40px"; }); await replies.waitForEnd();
    must(before - await readTop() === 40, "板を高くしても、出典が上がらない（この検査が何も見ていない）");
    return `${said} → ${await checkOpen(page)}`;
  },
}));

// 一覧を開いたまま、板のつまみで説明まで上げる。一覧は閉じ、焦点はつまみに残り、「保存」が押せる。Esc 1 回で下りて、開く前の形に戻る
const RAISES = {
  "指": (page) => page.locator("#tall").tap(),
  "マウス": (page) => page.locator("#tall").click(),
  "キーボード": async (page) => { await page.locator("#tall").focus(); await page.keyboard.press("Enter"); },
  "一覧に焦点を残したまま": (page) => page.locator("#tall").evaluate((el) => el.click()),   // 押したボタンへ焦点を移さないブラウザと、読み上げの押し
};
const readRaised = (page) => page.evaluate(() => { const save = document.getElementById("save"), r = save.getBoundingClientRect(); return { height: document.getElementById("app").dataset.tall, isListOpen: !document.getElementById("sheet").hidden, focus: document.activeElement.id, expanded: document.getElementById("tall").getAttribute("aria-expanded"),
  isSavePressable: save.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; });
for (const [width, height] of [[390, 844], [320, 568], [667, 375]]) CASES.push(withFakeLand(LAND, {
  name: `色の意味の一覧を開いたまま板を上げると、一覧は閉じ、焦点はつまみに残る（${width}×${height}）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    const context = await page.context().browser().newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: "block" });
    for (const [way, raise] of Object.entries(RAISES)) {
      const tab = await context.newPage(), replies = repliesOf(tab);
      await openPlace(tab, replies);
      const before = [await listVisible(tab), await readHidden(tab)];
      await pressMore(tab, replies);
      await raise(tab); await replies.waitForEnd();
      const raised = JSON.stringify(await readRaised(tab));
      must(raised === JSON.stringify({ height: "more", isListOpen: false, focus: "tall", expanded: "true", isSavePressable: true }), `${way}で上げたあと: ${raised}`);
      await tab.keyboard.press("Escape"); await replies.waitForEnd();
      const lowered = JSON.stringify(await readRaised(tab));
      must(lowered === JSON.stringify({ height: "hint", isListOpen: false, focus: "tall", expanded: "false", isSavePressable: true }), `${way}で上げて、Esc を 1 回押したあと: ${lowered}`);
      // 地図の絵は、低い画面では、上げ下げで並びの順だけが替わる。順は見ず、物と場所と数を比べる
      const after = [await listVisible(tab), await readHidden(tab)].flat().sort(), was = before.flat().sort();
      const changed = [...was.filter((one) => !after.includes(one)).map((one) => `前 ${one}`), ...after.filter((one) => !was.includes(one)).map((one) => `あと ${one}`)];
      must(after.join() === was.join(), `${way}で上げて下げても、開く前の形に戻らない: ${changed.slice(0, 6).join(" ／ ")}`);
      await tab.close();
    }
    await context.close();
    return `${Object.keys(RAISES).join("・")} のどれでも`;
  },
}));

// 一覧と、開いている間に隠す物（色の意味の札と、浮いている「保存」）のほかの、見えている物の全部と、その場所
const listVisible = (page) => page.evaluate(() => [...document.querySelectorAll("#app *")]
  .filter((el) => !el.closest("#sheet, #legend, .stack > .save") && el.checkVisibility({ visibilityProperty: true }))
  .map((el) => { const r = el.getBoundingClientRect(); return `${el.tagName}#${el.id}.${el.getAttribute("class") ?? ""} ${[r.x, r.y, r.width, r.height].map(Math.round)}`; }));
const readHidden = (page) => page.evaluate(() => ["#legend", "#save"].map((selector) => {
  const el = document.querySelector(selector), r = el.getBoundingClientRect();
  return [selector, el.checkVisibility({ visibilityProperty: true }), el.textContent.trim(), el.getAttribute("aria-pressed"), ...[r.x, r.y, r.width, r.height].map(Math.round)].join(" ");
}));
// 読み上げに届く口だけを数える
const countSpoken = async (page) => [await page.locator("#legend").getByRole("button").count(), await page.locator(".stack").getByRole("button", { name: "保存" }).count()];
for (const [width, height, fontScale] of [[390, 844, 1], [320, 568, 1], [390, 844, 2]]) for (const mark of ["☆", "★"]) CASES.push(withFakeLand(LAND, {
  name: `色の意味の一覧を開いて閉じても、ほかの物は動かず、「保存」と色の意味が元に戻る（${mark}・${width}×${height}${fontScale > 1 ? "・字 200%" : ""}）`,
  path: "/about", origin: NEXT_BASE, viewport: SP,
  check: () => changeText(fontScale, { width, height }, async (page) => {
    const replies = repliesOf(page);
    await openPlace(page, replies);
    must(await page.locator(".stack > .save").isVisible(), "「保存」が浮いていない（この検査が何も見ていない）");
    if (mark === "★") { await page.locator("#save").click(); await replies.waitForEnd(); }
    must(await page.locator("#saveMark").textContent() === mark, `印が ${mark} でない`);
    const before = await listVisible(page), hiddenBefore = await readHidden(page), spokenBefore = await countSpoken(page);
    must(before.length > 20 && spokenBefore.every((count) => count === 1), `開く前に、2 つの口が読み上げに届いていない: ${spokenBefore}`);
    for (const close of ["閉じる", "Escape"]) {
      await pressMore(page, replies);
      const during = await listVisible(page), moved = [...before.filter((one) => !during.includes(one)), ...during.filter((one) => !before.includes(one))];
      must(!moved.length, `開いたら、一覧のほかの物が替わった: ${moved.slice(0, 4).join(" ／ ")}`);
      const spoken = await countSpoken(page);
      must(spoken.every((count) => count === 0), `隠れている口に、読み上げが届く: ${spoken}`);
      // 画面をひと回りする数だけ送る。一覧の外へも出ていること
      const stops = [];
      for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); stops.push(await page.evaluate(() => { const el = document.activeElement; return el.closest("#legend, .stack > .save") ? "隠れた口" : el.closest("#sheet") ? "一覧" : el.closest(".attrib") ? "出典" : "ほか"; })); }
      must(!stops.includes("隠れた口") && stops.includes("出典"), `隠れている口へ、キーボードが行くか、出典へ行けない: ${stops}`);
      // 検索欄を通ると、地図と札が描き直される。終わってから閉じる
      await page.locator("#sheetClose").focus(); await replies.waitForEnd();
      if (close === "Escape") await page.keyboard.press("Escape"); else await page.keyboard.press("Enter");
      await replies.waitForEnd();
      must(!await page.locator("#sheet").isVisible(), `${close} で、一覧が閉じない`);
      must(await page.locator(".legend__more button").evaluate((el) => el === document.activeElement), `${close} で閉じたあと、押した口へ戻らない`);
      const after = await listVisible(page), hiddenAfter = await readHidden(page);
      must(JSON.stringify(after) === JSON.stringify(before) && JSON.stringify(hiddenAfter) === JSON.stringify(hiddenBefore), `閉じても、元に戻らない: ${hiddenBefore.join("・")} → ${hiddenAfter.join("・")}`);
    }
    return `${before.length} 個が動かず、${hiddenBefore.join("・")} に戻る`;
  }),
}));
