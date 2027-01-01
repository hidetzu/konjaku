// 作り物の土地を渡した画面が、本物の計算で答えを出すこと。検査が自分で開いた画面でも同じこと。外へ頼んだら落ちること。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must } from "../lib.mjs";
import { pressSeat } from "../lib-map.mjs";
import { SP, deepReady, waitAnswer } from "../lib-page.mjs";
import { LAND_COVER, LANDFORM, createPlace } from "../fake/land.mjs";
import { repliesOf, withFakeLand } from "../fake/open.mjs";
import { waitUntil } from "../wait-until.mjs";

const AT = "35.6553,139.7967", GROUND = { soil: { microLandform: "埋立地", amplification: 2.1 }, forecast: "absent" };
const LAND = { landform: LANDFORM.terrace, artificialLandform: "absent", landCover: LAND_COVER.paddy, photos: "ok", elevation: 12.3, ...GROUND };
const place = createPlace("検査の台地", AT, LAND), origin = NEXT_BASE, viewport = SP;
export const CASES = [];

CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, { name: "作り物の土地: 地図画面は、書いた番号と色から、本物の計算で答えを出す", path: `/?ll=${AT}`, origin, viewport,
  async check(page, _requests, replies) {
    await waitAnswer(page); await replies.waitForEnd();
    // 土地に書いたのは、明治期の色と、地形の番号だけ。見出しと成り立ちの字は、本物が作る
    await waitUntil(() => page.locator("#card").innerText(), (text) => text.includes("ここは 田 でした"), { label: "見出し" });
    await pressSeat(page, "land", "land"); await replies.waitForEnd();
    return await waitUntil(() => page.locator("#card").innerText(), (text) => text.includes("階段状に高い、平らな土地"), { label: "成り立ち" }).then(() => "田・階段状に高い、平らな土地");
  } }));
CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, { name: "作り物の土地: 地図画面で保存すると、書いた町名が控えに入る", path: `/?ll=${AT}`, origin, viewport,
  async check(page, _requests, replies) {
    await waitAnswer(page); await page.locator("#save").click(); await replies.waitForEnd();
    return waitUntil(() => page.evaluate(() => JSON.parse(localStorage.getItem("konjaku-next-saved-v1") ?? "[]")[0]?.name), (name) => name === "偽物町", { label: "町名" });
  } }));
CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, { name: "作り物の土地: くわしく画面は、標高・地盤・明治期も、書いた値から出す", path: `/deep?ll=${AT}`, origin, viewport,
  async check(page, _requests, replies) {
    await deepReady(page); await replies.waitForEnd();
    await waitUntil(() => page.locator("#doc").textContent(), (text) => ["ここは 田 でした", "台地･段丘", "12.3", "埋立地"].every((word) => text.includes(word)), { label: "読み物" });
    // 画面がじかに読む絵も届く。見える所まで送ったときに読まれる
    await page.locator("#photoThen").scrollIntoViewIfNeeded();
    for (const [era, countRead] of [["明治期", () => replies.countPictures("landCover")], ["1961–69", () => replies.countPictures("photos", "1961")]]) {
      await page.locator("#photoEras").getByText(era, { exact: true }).click();
      await waitUntil(async () => ({ shown: await page.locator("#photoThen img").evaluateAll((all) => all.filter((one) => one.complete && one.naturalWidth).length), read: countRead() }), ({ shown, read }) => shown > 0 && read > 0, { label: `${era}の絵` });
    }
    return "字と、明治期・写真の絵";
  } }));

// 入口が途中で待つと、画面は、動いていても「読み込めませんでした」と言う
//   見るのは、HTML が先に頼む部品。あとから読む「近く」の部品は、届いたのを見てから読むので、控えの効かない検査では 2 回になる
for (const [name, path, html] of [["地図画面", "/", "index"], ["くわしく画面", "/deep", "deep"]]) CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, {
  name: `作り物の土地: ${name}は、読み込めなかったと言わず、部品を頼み直さない`, path: `${path}?ll=${AT}`, origin, viewport,
  async check(page, requests, replies) {
    await page.waitForLoadState("load"); await replies.waitForEnd();
    must(!await page.locator("#loadFailed").isVisible(), "「画面を読み込めませんでした」が出ている");
    const parts = [...readFileSync(new URL(`../../../public/${html}.html`, import.meta.url), "utf8").matchAll(/rel="modulepreload"[^>]* href="\.?\/?([^"]+)"/g)].map(([, file]) => `${NEXT_BASE}/${file}`);
    const again = parts.filter((part) => requests.filter((url) => url === part).length !== 1);
    must(parts.length > 40 && !again.length, `1 回ずつ頼んでいない: ${again.slice(0, 3)}（${parts.length} 本）`);
    return `部品 ${parts.length} 本を 1 回ずつ`;
  } }));

// 返事の届き方は、タブごとに作る。片方で止めても、もう片方は届く
CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, { name: "作り物の土地: タブを 2 つ開いても、返事は、止めたタブだけが待つ", path: "/about", origin, viewport,
  async check(page) {
    const context = await page.context().browser().newContext({ viewport }), [held, free] = [await context.newPage(), await context.newPage()], [heldReplies, freeReplies] = [held, free].map(repliesOf);
    const reply = heldReplies.hold("landCover");
    for (const tab of [held, free]) await tab.goto(`${NEXT_BASE}/?ll=${AT}`, { waitUntil: "domcontentloaded" });
    await waitAnswer(free); await freeReplies.waitForEnd(); await heldReplies.waitForEnd({ isHeldFine: true });
    must(!(await held.locator("#card").innerText()).includes("田"), "止めたのに、答えが出た");
    reply.release(); await waitAnswer(held); await heldReplies.waitForEnd();
    must((await held.locator("#card").innerText()).includes("ここは 田 でした"), "放しても、答えが出ない");
    await context.close();
    return "止めたタブだけが待った";
  } }));

// 検査が自分で開いた画面にも土地が付く。画面が開いたタブには、待つ口は付かない
const openIn = {
  "タブ": async (page) => (await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("/about"); })]))[0],
  "器": async (page) => (await page.context().browser().newContext({ viewport })).newPage(),
  "ブラウザ": async (page) => (await page.context().browser().browserType().launch()).newPage({ viewport, serviceWorkers: "block" }),
};
const closeOther = async (page, other) => {
  if (other.context().browser() !== page.context().browser()) await other.context().browser().close();
  else if (other.context() !== page.context()) await other.context().close();
  else await other.close();
};
for (const [where, open] of Object.entries(openIn)) {
  CASES.push(withFakeLand({ places: [place], townName: "偽物町" }, { name: `作り物の土地: 検査が自分で開いた${where}でも、書いた土地で答える`, path: "/about", origin, viewport,
    async check(page) {
      const other = await open(page);
      try {
        await other.goto(`${NEXT_BASE}/?ll=${AT}`, { waitUntil: "domcontentloaded" }); await waitAnswer(other); if (where !== "タブ") await repliesOf(other).waitForEnd();
        return await waitUntil(() => other.locator("#card").innerText(), (text) => text.includes("ここは 田 でした"), { label: "見出し" }).then(() => "田");
      } finally { await closeOther(page, other); }
    } }));
}
CASES.push(withFakeLand({ places: [], townName: "偽物町" }, { name: "作り物の土地: 土地を書いていなければ、画面が「読めない」と描いても、走者に届く", path: "/about", origin, viewport,
  mistakes: ["の土地を書いていない"],
  async check(page) {
    const other = await openIn["ブラウザ"](page);
    try { await other.goto(`${NEXT_BASE}/?ll=${AT}`, { waitUntil: "domcontentloaded" }); await waitAnswer(other); await repliesOf(other).waitForEnd(); } finally { await closeOther(page, other); }
    return "届いた";
  } }));

// 用意していない外の住所。検査を中で 1 件動かし、落ちたわけを見る
CASES.push({ name: "作り物の土地: 用意していない外の住所へ頼めば、わけを言って落ちる", path: "/about", origin, viewport,
  async check(page) {
    const first = await (await page.context().browser().newContext({ viewport })).newPage(), url = "https://cyberjapandata.gsi.go.jp/xyz/swale/16/1/1.png";
    try {
      const inner = withFakeLand({ places: [place], townName: "偽物町" }, { async check(target) {
        await target.goto(`${NEXT_BASE}/?ll=${AT}`, { waitUntil: "domcontentloaded" }); await target.evaluate((to) => fetch(to).catch(() => {}), url);
      } });
      await inner.setup(first);
      const said = await inner.check(first, []).then(() => "通った", (error) => error.message);
      must(said === `外へ出ようとした: ${url}`, `わけが違う: ${said}`);
      return said;
    } finally { await first.context().close(); }
  } });
// 作り物を使った検査のあとの、ふつうの検査には、何も残らない
CASES.push({ name: "作り物の土地: 使い終わったら、あとで開いた器には付かない", path: "/about", origin, viewport,
  async check(page) {
    const browser = page.context().browser(), first = await (await browser.newContext({ viewport })).newPage();
    await withFakeLand({ places: [place] }, { async check() {} }).setup(first);
    await first.context().close();
    const context = await browser.newContext({ viewport });
    try {
      const other = await context.newPage(); await other.goto(`${NEXT_BASE}/about`);
      must(await other.evaluate(() => globalThis.fakeLand === undefined), "前の検査の土地が残っている");
      return "残らない";
    } finally { await context.close(); }
  } });
