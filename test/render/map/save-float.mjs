// 狭い幅の「保存」は、どの見かたでも同じ所。土地は作り物、置き方は本物。
import { NEXT_BASE, must, passTime, watchTime } from "../lib.mjs";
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
for (const [width, height, fontScale] of [[390, 844, 1], [667, 375, 1], [667, 375, 2]]) CASES.push(withFakeLand(allRead, { name: `「昔」では、「くわしく」がはじめから見えて押せて、何とも重ならず、選んだ場所のくわしく画面へ行く（${width}×${height}・字 ${fontScale * 100}%）`, path, origin, viewport: { width, height },
  check: () => changeText(fontScale, { width, height }, async (page) => {
    await openAt(page, TOYOSU);
    for (const mode of ["meiji", "photo"]) {
      await pressSeat(page, mode, mode); await repliesOf(page).waitForEnd();
      const r = await page.evaluate(() => { const link = document.getElementById("deepLink"), box = link.getBoundingClientRect(), x = box.x + box.width / 2, isOn = (y) => link.contains(document.elementFromPoint(x, y));
        return { box: [box.left, box.top, box.right, box.bottom].map(Math.round).join(), over: [box.top + 2, box.y + box.height / 2, box.bottom - 2].map((y) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 60)), isPressable: [box.top + 2, box.y + box.height / 2, box.bottom - 2].every(isOn), width: box.width, height: box.height }; });
      must(r.isPressable && r.width >= 44 && r.height >= 44, `${mode}: 「くわしく」が押せない: ${JSON.stringify(r)}`);
      const { hits } = await page.evaluate(lookSave); must(!hits.length, `${mode}: 「保存」に重なる: ${hits}`);
    }
    await page.locator("#deepLink").click(); await page.waitForURL((url) => url.pathname === "/deep" && url.searchParams.get("ll").split(",").map(Number).join() === TOYOSU);
    return "明治期でも写真でも";
  }) }));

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
