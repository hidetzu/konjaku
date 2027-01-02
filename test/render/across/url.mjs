// 地図画面の URL に、場所・見かた・写真の年代が入り、そこから同じ物が出ること。
//   どの字をどう読み書きするかは、計算の検査が全部の組を見る。ここは、選ぶ・読み直す・戻る・送る道が、つながっていること。
import { NEXT_BASE, must } from "../lib.mjs";
import { chooseOnMap, toFormation, toPhoto } from "../lib-map.mjs";
import { openPage, waitAnswer } from "../lib-page.mjs";
import { ALL_READ, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";

const view = { width: 390, height: 844 }, HERE = "35.97560,139.75230", BARE = "35.90000,139.90000";
const land = { townName: "偽物町", places: [createPlace("豊洲", "35.6553,139.7967", ALL_READ), createPlace("今いる所", HERE, ALL_READ),
  createPlace("地形分類の無い所", BARE, { ...ALL_READ, landform: "absent", coarseLandform: "absent", artificialLandform: "absent", landCover: "absent" })] };
const look = (page) => page.evaluate(() => ({ query: location.search, place: new URL(document.getElementById("deepLink").href).searchParams.get("ll"), from: document.getElementById("kickText").textContent,
  mode: document.querySelector('#modes [aria-pressed="true"]')?.dataset.mode, era: document.querySelector('#eras .era[aria-pressed="true"]')?.dataset.era ?? null }));
const choosePhoto = async (page, replies) => {
  await waitAnswer(page); await toPhoto(page);
  await page.locator('.era[data-era="1961"]').click(); await replies.waitForEnd();
};
const settle = async (page, replies) => { await replies.waitForEnd(); await waitAnswer(page); return look(page); };

export const CASES = [withFakeLand(land, {
  name: "選んだ場所と写真の年代が URL に入り、履歴は増えない。読み直しても、くわしくから戻っても、同じ写真が出る", path: "/", origin: NEXT_BASE, viewport: view,
  async check(page, _requests, replies) {
    await settle(page, replies);
    const { length, search } = await page.evaluate(() => ({ length: history.length, search: location.search }));
    must(search === "", `何も選んでいないのに、URL に足している: ${search}`);
    await chooseOnMap(page); await choosePhoto(page, replies);
    const before = await look(page), text = JSON.stringify(before);
    must(before.query === `?ll=${before.place}&mode=past&sub=photo&era=1961` && before.era === "1961", `URL が、出している物と合わない: ${text}`);
    must(await page.evaluate(() => history.length) === length, "選ぶたびに、履歴が増えている");
    const mustStay = async (name) => { const after = JSON.stringify(await settle(page, replies)); must(after === text, `${name}と、違う物が出た: ${text} → ${after}`); };
    await page.reload(); await mustStay("読み直す");
    await openPage(page); await page.locator("#deepLink").click(); await page.waitForURL((url) => url.pathname === "/deep"); await replies.waitForEnd();
    await page.goBack(); await mustStay("ブラウザの「戻る」を押す");
    return text;
  },
}), withFakeLand(land, {
  name: "場所を選ばずに「土地」を押し、「地図」に戻して読み直すと、地図が出る。URL にも「土地」は残らない", path: "/", origin: NEXT_BASE, viewport: view,
  async check(page, _requests, replies) {
    await settle(page, replies); await toFormation(page); await replies.waitForEnd();
    const chosen = await look(page); must(chosen.mode === "land" && /&mode=land$/.test(chosen.query), `「土地」が、出ていないか URL に無い: ${JSON.stringify(chosen)}`);
    await page.locator('#modes [data-mode="map"]').click(); await replies.waitForEnd();
    await page.reload(); const { mode, query, place } = await settle(page, replies);
    must(mode === "map" && query === `?ll=${place}`, `地図に戻したのに、読み直すと違う: ${mode} ${query}`);
    return query;
  },
}), withFakeLand(land, {
  name: "写真を出して共有したリンクを、ほかの人が開くと、同じ場所の同じ年代の写真が出る", path: "/", origin: NEXT_BASE, viewport: view,
  setup: (page) => page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: NEXT_BASE }),
  async check(page, _requests, replies) {
    await settle(page, replies); await chooseOnMap(page); await choosePhoto(page, replies); await openPage(page);
    const before = await look(page);
    await page.locator("#share").click();
    await page.waitForFunction(() => navigator.clipboard.readText().then((text) => text.includes("ll=")));
    const link = await page.evaluate(() => navigator.clipboard.readText());
    must(link === `${NEXT_BASE}/?ll=${before.place}&from=share&mode=past&sub=photo&era=1961`, `送ったリンクが違う: ${link}`);
    const other = await page.context().browser().newContext({ viewport: view });
    try {
      const opened = await other.newPage(); await opened.goto(link, { waitUntil: "domcontentloaded" });
      const after = await settle(opened, repliesOf(opened));
      must(JSON.stringify({ ...after, query: "" }) === JSON.stringify({ ...before, query: "", from: "共有リンクの場所" }), `開くと、違う物が出た: ${JSON.stringify(after)}`);
      return link;
    } finally { await other.close(); }
  },
}), withFakeLand(land, {
  name: "選んだ「土地」がその場所に無いと、地図を出し、URL は選んだまま。次の場所に在れば「土地」に戻る", path: "/", origin: NEXT_BASE, viewport: view,
  async check(page, _requests, replies) {
    await settle(page, replies); await toFormation(page);
    const moveTo = async (ll) => {
      await page.evaluate((text) => { const [latitude, longitude] = text.split(",").map(Number); navigator.geolocation.getCurrentPosition = (done) => done({ coords: { latitude, longitude } }); }, ll);
      await page.locator("#here").click(); await page.waitForURL((url) => url.searchParams.get("ll") === ll);
      const { mode, query } = await settle(page, replies); return `${mode} ${query}`;
    };
    const seen = [await moveTo(BARE), await moveTo(HERE)];
    must(seen.join() === `map ?ll=${BARE}&mode=land,land ?ll=${HERE}&mode=land`, `出す物か URL が違う: ${seen.join(" → ")}`);
    return seen.join(" → ");
  },
})];
