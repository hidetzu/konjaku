// 実描画 — esc.js が届かなかったときも、外から来た字が、タグや属性にならないこと。
//
// 字に印だけを付けて返し、画面の中に印の付いた要素ができないかを見る。外の資料は、すべてここで返す。
import { NEXT_BASE, must } from "./lib.mjs";
import { 甲, 外を返す, 置く } from "./read-wide.mjs";

export const CASES = [];
const MARKED = 'しるし<i data-mark="1">の</i>町"data-mark="2';
const readable = "しるし";

// 画面を開く前に、esc.js だけを止める。止めたことを、あとで確かめる。
const withoutEsc = async (page) => {
  await 外を返す(page);
  page.stopped = 0;
  await page.route("**/esc.js", (r) => { page.stopped++; return r.abort(); });
};
const checkStopped = async (page) =>
  must(page.stopped > 0 && await page.evaluate(() => !globalThis.KonjakuEsc), "esc.js が届いている（この検査は何も見ていない）");
const countMarks = (page) => page.evaluate(() => document.querySelectorAll("[data-mark]").length);

CASES.push({
  name: "字を無害にする部品が届かなくても、住所検索の候補の字は、タグにならずに読める",
  path: `/?ll=${甲.lat},${甲.lon}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async setup(page) {
    await withoutEsc(page);
    await page.route("**/address-search/AddressSearch**", (r) => r.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [甲.lon, 甲.lat] },
        properties: { title: MARKED, dataSource: "1", addressCode: "13108" } }]),
    }));
  },
  async check(page) {
    await checkStopped(page);
    await page.waitForFunction(() => !document.getElementById("save").hidden, null, { timeout: 20000 });   // 答えは、いつもどおり出る
    await page.fill("#q", readable);
    await page.press("#q", "Enter");
    await page.locator("#hits button").first().waitFor({ timeout: 20000 });
    const said = await page.locator("#hits button").first().textContent(), marks = await countMarks(page);
    must(marks === 0, `候補の字が、要素や属性になっている: ${marks} つ`);
    must(said.includes(readable), `候補の字が読めない: ${said}`);
    return said;
  },
});

CASES.push({
  name: "字を無害にする部品が届かなくても、深掘りの記録の字は、タグや属性にならずに読める",
  path: `/deep?ll=${甲.lat},${甲.lon}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async setup(page) {
    await withoutEsc(page);
    await page.route("**/data/area-record.json", async (r) => {
      const res = await r.fetch(), data = await res.json();
      for (const area of data.areas) {
        area.source.url += '"data-mark="3';
        for (const record of area.records) record.text = MARKED;
      }
      await r.fulfill({ response: res, json: data });
    });
  },
  async check(page) {
    await checkStopped(page);
    await page.locator("#years .rec").first().waitFor({ state: "attached", timeout: 20000 });
    await page.locator("#yearsFrom a").waitFor({ state: "attached", timeout: 20000 });
    const said = await page.locator("#years .rec__t").first().textContent(), marks = await countMarks(page);
    must(marks === 0, `記録の字が、要素や属性になっている: ${marks} つ`);
    must(said.includes(readable), `記録の字が読めない: ${said}`);
    return said;
  },
});

CASES.push({
  name: "字を無害にする部品が届かなくても、保存した場所の一覧と右の読み物が出て、名前はタグにならずに読める",
  path: "/saved", origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page) { await withoutEsc(page); await 置く(page, [{ ...甲, name: MARKED }]); },
  async check(page) {
    await checkStopped(page);
    const row = page.locator("#listItems .list__name").first();
    await row.waitFor({ timeout: 20000 });
    await page.waitForFunction(() => document.querySelector("#reader #term")?.textContent
      && document.querySelector("#reader #timeSec")?.hidden === false, null, { timeout: 20000 });
    const said = await row.textContent(), place = await page.locator("#reader #place").textContent(), marks = await countMarks(page);
    must(marks === 0, `名前が、要素や属性になっている: ${marks} つ`);
    must(said.includes(readable) && place.includes(readable), `名前が読めない: 一覧「${said}」・読み物「${place}」`);
    return said;
  },
});
