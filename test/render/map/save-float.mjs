// 狭い幅の「保存」は、どの見かたでも同じ所。土地は作り物、置き方は本物。
import { NEXT_BASE, must, passTime, watchTime } from "../lib.mjs";
import { isSaveFloating, lookSave, orHidden, pressSeat } from "../lib-map.mjs";
import { waitAnswer, waitEras } from "../lib-page.mjs";
import { waitForWrite } from "../lib-saved.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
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
    const isLow = height < 560, seen = [], drawn = await watchDrawn(page, lookSave);
    // 全部終わってから見る。待っている間に出た姿も、同じ条件で見る
    const waitSave = async (label, isExpected, given) => { await replies.waitForEnd(); return drawn.wait(label, isExpected, given); };
    for (const [place, at, expectedModes] of VISITS) {
      // 低い画面では、横に長い色の意味（読み込めなかった断りつき）が 114px に届く。そのときだけ、そのすぐ上へ逃げる。ほかの場面と画面では、必ず 114px
      const isBroken = isLow && at === KANAZAWA, isInPlace = isSaveFloating({ canRise: isBroken }), broken = isBroken ? replies.breakAfter("landCover.readWithin", 1, "timeout") : null;
      await openAt(page, at);
      // 開いた途中では、まだ「保存」が出ていないことと、無いと分かる前の見かたが並んでいることがある
      const { modes } = await waitSave(`${place}を開いたとき`, (r) => isInPlace(r) && r.modes === expectedModes, { isAllowed: orHidden(isInPlace) });
      let last = "map";
      for (const mode of [...modes.split(","), ...modes.split(",")]) {
        const isSteady = (r) => isInPlace(r) && r.modes === modes && r.pressed === "false", previous = last;
        await pressSeat(page, mode, mode);
        // 途中で選ばれていてよいのは、前の見かたか、押した見かただけ
        await waitSave(`${place}・${mode}: 「保存」の場所が違うか、重なるか、押せない`, (r) => isSteady(r) && r.mode === mode, { isAllowed: (r) => isSteady(r) && [previous, mode].includes(r.mode) });
        last = mode;
        if (isBroken && mode === "meiji") await mustReachSave(page);   // 逃げる場面になったかだけを見るので、途中は見ない
      }
      for (const expected of ["true", "false"]) {
        const isSteady = (r) => isInPlace(r) && r.modes === modes && r.mode === last;
        await page.locator("#save").click(); await waitForWrite(page);
        await waitSave(`${place}: 押したら、「保存」が動いたか、1 行に重なる`, (r) => isSteady(r) && r.pressed === expected, { isAllowed: isSteady });   // 途中では、押す前の印（true か false のもう片方）が、まだ出ていることがある
      }
      broken?.restore();
      seen.push(`${place} ${modes.split(",").length}`);
    }
    return `${seen.join("・")} とも、下のボタンから 114px`;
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
