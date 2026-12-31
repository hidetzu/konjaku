// 実描画 — escape-html.js が届かなかったときも、外から来た字が、タグや属性にならないこと。
//
// 字に印だけを付けて返し、画面の中に印の付いた要素ができないかを見る。外の資料は、すべてここで返す。
import { NEXT_BASE, must } from "./lib.mjs";
import { placeA, replyOutside, put } from "./read-wide.mjs";

export const CASES = [];
const MARKED = 'しるし<i data-mark="1">の</i>町"data-mark="2';
const readable = "しるし";

// 画面を開く前に、escape-html.js だけを止める。止めたことを、あとで確かめる。
const withoutEsc = async (page) => {
  await replyOutside(page);
  page.stopped = 0;
  await page.route("**/text/escape-html.js", (r) => { page.stopped++; return r.abort(); });
};
const checkStopped = async (page) =>
  must(page.stopped > 0 && await page.evaluate(() => !globalThis.KonjakuEsc), "escape-html.js が届いている（この検査は何も見ていない）");
const countMarks = (page) => page.evaluate(() => document.querySelectorAll("[data-mark]").length);

CASES.push({
  name: "字を無害にする部品が届かなくても、住所検索の候補の字は、タグにならずに読める",
  path: `/?ll=${placeA.lat},${placeA.lon}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async setup(page) {
    await withoutEsc(page);
    await page.route("**/address-search/AddressSearch**", (r) => r.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify([{ geometry: { type: "Point", coordinates: [placeA.lon, placeA.lat] },
        properties: { title: MARKED, dataSource: "1", addressCode: "13108" } }]),
    }));
  },
  async check(page) {
    await checkStopped(page);
    await page.waitForFunction(() => !document.getElementById("share").hidden, null, { timeout: 20000 });   // 答えは、いつもどおり出る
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
  name: "字を無害にする部品が届かなくても、深掘りの災害の碑の字は、タグにならずに読める",
  path: `/deep?ll=${placeA.lat},${placeA.lon}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async setup(page) {
    await withoutEsc(page);
    await page.route("**/data/monument/all.json", async (r) => {
      const res = await r.fetch(), data = await res.json();
      data.name = data.name.map(() => MARKED);
      await r.fulfill({ response: res, json: data });
    });
  },
  async check(page) {
    await checkStopped(page);
    const name = page.locator("#nearItems .near__name", { hasText: readable }).first();
    await name.waitFor({ timeout: 20000 });
    const said = await name.textContent(), marks = await countMarks(page);
    must(marks === 0, `碑の字が、要素や属性になっている: ${marks} つ`);
    must(said.includes(readable), `碑の字が読めない: ${said}`);
    return said;
  },
});

// 碑の名は textContent で出るので、deep.js の esc を通らない。区分コードは esc を通って innerHTML に入る。
//   コードは国土地理院のタイルの字だが、手元の表（landform.json）に在るものだけが画面へ進む。表にも同じ字を足して、画面まで通す。
CASES.push({
  name: "字を無害にする部品が届かなくても、深掘りの「読んだ資料」の区分コードは、タグにならずに読める",
  path: `/deep?ll=${placeA.lat},${placeA.lon}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  async setup(page) {
    await withoutEsc(page);
    await page.route("**/data/landform.json", async (r) => {
      const res = await r.fetch(), data = await res.json();
      data.codes[MARKED] = Object.values(data.codes)[0];
      await r.fulfill({ response: res, json: data });
    });
    await page.route(/experimental_landformclassification[12]\//, (r) => r.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code: MARKED },
        geometry: { type: "Polygon", coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }),
    }));
  },
  async check(page) {
    await checkStopped(page);
    await page.waitForFunction(() => document.getElementById("readSec")?.hidden === false, null, { timeout: 20000 });
    const said = await page.locator("#readSec dd").evaluateAll((all) => all.map((e) => e.textContent).filter((t) => t.includes("区分コード")));
    const marks = await countMarks(page);
    must(marks === 0, `区分コードが、要素や属性になっている: ${marks} つ`);
    must(said.length === 2 && said.every((t) => t.includes(readable)), `自然と人工の、2 つの区分コードが読めない: ${JSON.stringify(said)}`);
    return said.join(" ／ ");
  },
});

CASES.push({
  name: "字を無害にする部品が届かなくても、保存した場所の一覧と右の読み物が出て、名前はタグにならずに読める",
  path: "/saved", origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  async setup(page) { await withoutEsc(page); await put(page, [{ ...placeA, name: MARKED }]); },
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
