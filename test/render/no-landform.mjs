// 実描画 — いまの地形の区分が無い所。明治期の地図の区分が在れば、それを見出しに出し、ほかの資料も読む。
//
// 読めなかった所では、同じ場所で「読み込めませんでした」と言い、もう一度試すように言う 1 行も残す。
// 地形分類だけを差し替える。明治期の答えは、画面と同じ口（land.js の meijiAnswer）から聞いて突き合わせる。
import { NEXT_BASE, must } from "./lib.mjs";

export const CASES = [];
const PLACE = "ll=35.6553,139.7967", NO_CLASS = "この場所の地形は、まだ分類できていません";
const waitUntil = (page, condition, label, arg = null) => page.waitForFunction(condition, arg, { timeout: 15000 })
  .catch(() => { throw new Error(`${label}にならないまま 15 秒たった`); });
// 地図は在るが、この点に重なる面が無い
const withoutClass = (page) => page.route("**/*.geojson", (r) => r.fulfill({ status: 200, contentType: "application/json",
  headers: { "access-control-allow-origin": "*" }, body: '{"type":"FeatureCollection","features":[]}' }));
const unreadable = (page) => page.route("**/*.geojson", (r) => r.abort());
const UNREAD = "地形分類を、うまく読み込めませんでした", AGAIN = "少し待って、もう一度お試しください";
const meijiHead = (page) => page.evaluate(async (ll) => {
  const [lat, lon] = ll.slice(3).split(",").map(Number), m = await KonjakuLand.meijiAnswer({ lon, lat });
  return m.kind === "area" ? `ここは ${m.value} でした` : null;
}, PLACE);
const read = (page) => page.evaluate(() => ({ head: document.getElementById("gloss").textContent,
  source: document.getElementById("glossSrc").textContent, note: document.getElementById("glossNote").textContent }));

for (const [name, width, height] of [["狭い幅", 390, 844], ["広い幅", 1280, 800]])
  for (const [why, setup, note, again] of [["区分が無い", withoutClass, NO_CLASS, ""], ["読めない", unreadable, UNREAD, AGAIN]]) CASES.push({
  name: `地形の${why}所の地図: 見出しは明治期の区分で、地形のことは下で言う（${name}）`,
  path: `/?${PLACE}`, origin: NEXT_BASE, viewport: { width, height }, setup,
  async check(page) {
    const head = await meijiHead(page);
    must(head, "この場所の明治期の区分を読めない（この検査が何も見ていない）");
    await waitUntil(page, (t) => document.getElementById("gloss").textContent === t, `見出しが「${head}」`, head);
    const r = await read(page);
    must(r.note === note && r.source.includes("明治期"), `地形のことか、出典を言っていない: ${JSON.stringify(r)}`);
    const say = await page.evaluate(() => [document.getElementById("kickNote").textContent, ["kickNote", "say"].some((id) => document.getElementById(id).checkVisibility() && document.getElementById(id).textContent)]);
    must(say[0] === again && (!again || say[1]), `もう一度試すように言う 1 行が違う: ${JSON.stringify(say)}`);
    return `${r.head}／${r.note}`;
  },
});

for (const [why, setup, note] of [["区分が無い", withoutClass, NO_CLASS], ["読めない", unreadable, UNREAD]]) CASES.push({
  name: `地形の${why}所の読み物: 見出しは明治期の区分で、写真・明治期・地盤・近くも読む`,
  path: `/deep?${PLACE}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 }, setup,
  async check(page) {
    const head = await meijiHead(page);
    must(head, "この場所の明治期の区分を読めない（この検査が何も見ていない）");
    await waitUntil(page, (t) => document.getElementById("gloss").textContent === t, `見出しが「${head}」`, head);
    for (const [id, label] of [["timeSec", "写真と明治期"], ["groundSec", "地盤"], ["nearSec", "近くにあるもの"], ["readSec", "読んだ資料"]])
      await waitUntil(page, (id) => document.getElementById(id).checkVisibility(), `「${label}」の節が出る`, id);
    const r = await read(page), text = await page.evaluate(() => document.body.innerText);
    must(r.note === note, `地形のことを言っていない: ${JSON.stringify(r)}`);
    must(!/国土地理院の区分：|成り立ちの説明が書かれていません|undefined|null/.test(text), "区分が無いのに、区分のことを言っている");
    return r.head;
  },
});

// 詳しい地図に載っていない所で、広い地図を読めなければ、足元の区分が分からない。境目も「読めなかった」と言う（地図の「近く」と同じ）
CASES.push({
  name: "詳しい地図が無く、広い地図を読めない所の読み物: 土地の境目を読めないと言い、黙らない",
  path: `/deep?${PLACE}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  setup: (page) => page.route("**/*.geojson", (r) => /\/16\/\d+\/\d+\.geojson$/.test(r.request().url())
    ? r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }) : r.abort()),
  async check(page) {
    // 節は、明治期の一帯の答えだけでも先に出る。碑の出典は、境目の字と同時に出る
    await waitUntil(page, () => document.getElementById("nearFrom").checkVisibility(), "碑と境目の答えが出る");
    const r = await page.evaluate(() => { const e = document.getElementById("borderNote");
      return { text: e.textContent, isVisible: e.checkVisibility(), list: document.getElementById("nearItems").innerText }; });
    must(r.isVisible && r.text === "土地の境目を、うまく読み込めませんでした", `読めなかったことを言っていない: ${JSON.stringify(r)}`);
    must(!r.list.includes("との境目"), `読めないのに、境目を並べている: ${r.list}`);
    return r.text;
  },
});

// 前は「いま、この場所を調べられません」と言いながら、下に写真や碑が出ていた。組み合わせの全部は test/unit/answer-end.test.mjs
CASES.push({
  name: "地形も明治期も読めない所の読み物: 見出しは読めなかった資料のことだけを言い、近くにあるものは出る",
  path: `/deep?${PLACE}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
  setup: async (page) => { await unreadable(page); await page.route("**/swale/**", (r) => r.abort()); },
  async check(page) {
    await waitUntil(page, () => document.getElementById("nearSec").checkVisibility(), "「近くにあるもの」の節が出る");
    const r = await read(page), text = await page.evaluate(() => document.body.innerText);
    must(r.head === "昔の土地の資料を、うまく読み込めませんでした" && !r.note, `見出しか、下の字が違う: ${JSON.stringify(r)}`);
    must(!text.includes("この場所を調べられません"), "ほかの資料は出ているのに、この場所を調べられないと言っている");
    return r.head;
  },
});
