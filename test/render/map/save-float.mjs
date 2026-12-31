// 狭い幅の「保存」は、どの見かたでも同じ所。土地は作り物、置き方は本物。
import { NEXT_BASE, must } from "../lib.mjs";
import { SAVE_PARTS, isSaveFloating, orHidden, pressSeat, readSave } from "../lib-map.mjs";
import { waitAnswer, waitEras } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

const TOYOSU = "35.6553,139.7967", KANAZAWA = "36.5613,136.6563", KARUIZAWA = "36.3418,138.6353";
const PLACES = [
  createPlace("豊洲", TOYOSU, { landform: LANDFORM.formerWater, artificialLandform: LANDFORM.filledLand, landCover: LAND_COVER.openWater, photos: "ok",
    eastSide: { from: 150, landform: LANDFORM.floodPlain, landCover: LAND_COVER.paddy } }),
  createPlace("金沢", KANAZAWA, { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: { 1936: "absent", rest: "ok" },
    eastSide: { from: 200, landform: LANDFORM.floodPlain } }),
  createPlace("軽井沢", KARUIZAWA, { landform: "absent", coarseLandform: LANDFORM.coarseTerrace, artificialLandform: "absent", landCover: "absent", photos: { 1974: "ok", rest: "absent" } }),
];
// 軽井沢は、明治期の記録が無い
const VISITS = [["豊洲", TOYOSU, "map,land,meiji,photo,near"], ["金沢", KANAZAWA, "map,land,meiji,photo,near"], ["軽井沢", KARUIZAWA, "map,land,photo,near"]];
// 置き方が替わる境は、高さ 560 と幅 344。境の、どちら側か
const SIZES = [
  [375, 553],   // 低い側。色の意味は 1 つで、横に長い
  [320, 568],   // 高くて、狭い側。色の意味は 2 つ
  [390, 844],   // 高くて、広い側。色の意味は 3 つ。ふつうのスマホ
];
const land = { places: PLACES, townName: "偽物町" }, origin = NEXT_BASE, path = "/about";

const visibleModes = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode));
const openAt = async (page, at) => { await page.goto(`${NEXT_BASE}/?ll=${at}`, { waitUntil: "domcontentloaded" }); await waitAnswer(page); await waitEras(page); };
// 「保存」が逃げる場面に、本当になっているか。色の意味が 114px に届いていなければ、逃げる所を何も見ていない
const mustReachSave = async (page) => {
  const { height, words } = await page.evaluate(() => { const legend = document.getElementById("legend"); return { height: document.getElementById("modes").getBoundingClientRect().top - legend.getBoundingClientRect().top, words: legend.innerText }; });
  must(height > 114 && words.includes("一部を、うまく読み込めませんでした"), `色の意味が「保存」に届いていない（この検査が、逃げる所を見ていない）: ${height}px ${words}`);
};

export const CASES = SIZES.map(([width, height]) => withFakeLand(land, {
  name: `「保存」は、5 つの見かたで同じ所に浮き、行き来しても、保存しても動かず、何とも重ならない（${width}×${height}）`,
  path, origin, viewport: { width, height },
  async check(page, _requests, replies) {
    const isLow = height < 560, seen = [], drawn = await watchDrawn(page, SAVE_PARTS);
    // 全部終わってから、期待した所で止まっているのを見る。期待した所だけを待つと、あとから動く物を見逃す
    const waitSave = async (label, isExpected, read = () => readSave(page)) => { await replies.waitForEnd(); await waitUntil(read, isExpected, { label }); await drawn.check(label, isSaveFloating()); };
    for (const [place, at, expectedModes] of VISITS) {
      // 低い画面では、横に長い色の意味（読み込めなかった断りつき）が 114px に届く。そのときだけ、そのすぐ上へ逃げる
      const isBroken = isLow && at === KANAZAWA, broken = isBroken ? replies.breakAfter("landCover.readWithin", 1, "timeout") : null;
      await openAt(page, at); await replies.waitForEnd(); await drawn.check(`${place}を開いたとき`, orHidden(isSaveFloating()));
      const modes = await waitUntil(() => visibleModes(page), (now) => now.join() === expectedModes, { label: `${place}の見かた` });
      for (const mode of [...modes, ...modes]) {
        await pressSeat(page, mode, mode);
        await waitSave(`${place}・${mode}: 「保存」の場所が違うか、重なるか、押せない`, (r) => r.isFloating && Math.abs(r.bottom - (isLow && r.below > 114 ? r.below + 4 : 114)) < .2
          && r.right === 12 && r.width === 56 && r.height === 56 && !r.hits.length && r.isPressable);
        if (isBroken && mode === "meiji") await mustReachSave(page);
      }
      for (const expected of ["true", "false"]) {
        await page.locator("#save").click(); await waitForWrite(page);
        await waitSave(`${place}: 押したら、「保存」が動いたか、1 行に重なる`, (r) => r.pressed === expected && (r.bottom === 114 || isLow) && !r.hits.length,
          async () => ({ ...await readSave(page), pressed: await page.locator("#save").getAttribute("aria-pressed") }));
      }
      broken?.restore();
      seen.push(`${place} ${modes.length}`);
    }
    return `${seen.join("・")} とも、下のボタンから 114px`;
  },
}));

CASES.push(withFakeLand(land, { name: "字を 2 倍にしても、「保存」の丸は 80px まで（390×844）", path, origin, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, SAVE_PARTS);
    await openAt(page, TOYOSU); await replies.waitForEnd(); await drawn.check("開いたとき", orHidden(isSaveFloating()));
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; dispatchEvent(new Event("resize")); });
    await replies.waitForEnd();
    const { width, height } = await waitUntil(() => readSave(page), (r) => r.isFloating && r.width === 80 && r.height === 80 && r.isPressable, { label: "字 200%" });
    await drawn.check("字 200%", isSaveFloating({ size: 80, right: 24 }));
    return `${width}×${height}`;
  } }));

// 見張りが見えなくなったら、上の検査は、途中の間違いに気づかないまま緑になる
CASES.push(withFakeLand(land, { name: "「保存」が 1 回描かれる間だけ 60px 下に出て戻っても、途中の見張りが見つける", path, origin, viewport: { width: 390, height: 844 },
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, SAVE_PARTS);
    await openAt(page, TOYOSU); await replies.waitForEnd(); await drawn.check("開いたとき", orHidden(isSaveFloating()));
    await page.evaluate(() => new Promise((done) => {
      const save = document.getElementById("save");
      save.style.transform = "translateY(60px)";
      requestAnimationFrame(() => requestAnimationFrame(() => { save.style.transform = ""; done(); }));
    }));
    const said = await drawn.check("ずらしたあと", isSaveFloating()).then(() => "落ちなかった", (error) => error.message);
    must(/ミリ秒に save 左 322・上 678・幅 56/.test(said), `見張りが見つけていない: ${said}`);
    return said.slice(0, 60);
  } }));
