// 画面を行き来して地図へ戻る道が、つながっていること。
//   どこから来た場所でも、覚えて思い出すと同じになることは、場所の計算の検査が見る。ここは 1 通りだけ通す。
import { NEXT_BASE, must } from "../lib.mjs";
import { chooseOnMap, raise, toFormation } from "../lib-map.mjs";
import { openPage, waitAnswer } from "../lib-page.mjs";
import { ALL_READ, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";

const land = { places: [createPlace("豊洲", "35.6553,139.7967", ALL_READ)], townName: "偽物町" };
const look = (page) => page.evaluate(() => JSON.stringify({ place: document.getElementById("deepLink").getAttribute("href"), from: document.getElementById("kickText").textContent,
  mode: document.querySelector('#modes [aria-pressed="true"]')?.dataset.mode, level: document.getElementById("app").dataset.tall }));

export const CASES = [withFakeLand(land, {
  name: "地図で選んで、くわしく → 一覧 → 「← 地図」と回っても、一覧からブラウザの「戻る」でも、同じ場所と見かたに戻る", path: "/", origin: NEXT_BASE, viewport: { width: 320, height: 700 },
  async check(page, _requests, replies) {
    const goTo = async (click, path) => { await page.locator(click).click(); await page.waitForURL((url) => url.pathname === path); await replies.waitForEnd(); };
    const mustLeadToMap = async (name) => { const to = await page.locator("#phoneBack").evaluate((link) => link.href); must(to === `${NEXT_BASE}/`, `${name}の「← 地図」の先が、地図でないか、何か足している: ${to}`); };
    await chooseOnMap(page); await toFormation(page); await raise(page); await replies.waitForEnd();
    const before = await look(page);
    must(/"from":"地図から選んだ場所","mode":"land","level":"hint"/.test(before), `はじめの形が違う（この検査が何も見ていない）: ${before}`);
    await openPage(page);
    await goTo("#deepLink", "/deep"); await mustLeadToMap("くわしく画面");
    await goTo("#star", "/saved"); await mustLeadToMap("一覧");
    const mustReturn = async (name) => { await waitAnswer(page); const after = await look(page); must(after === before, `${name}で戻ると、違う場所か見かたになった: ${before} → ${after}`); };
    await goTo("#phoneBack", "/"); await mustReturn("「← 地図」");
    await goTo("#star", "/saved"); await page.goBack(); await replies.waitForEnd(); await mustReturn("ブラウザの「戻る」");
    return before;
  },
})];
