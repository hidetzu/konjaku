// 実描画 — くわしく画面の「もう一度調べる」。見えて、押せて、焦点と読み上げがつながっているところだけを見る。
//   どこに出すか、何と言うか、何を頼むかの決まりは、計算の検査が見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { ALL_READ, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { put } from "../saved/read-wide.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

const HERE = "35.6717,139.7965", THERE = "36.562,136.6625", CUT = { error: "noConnection" };
const look = () => {
  const row = document.getElementById("retry"), isShown = (id) => !!document.getElementById(id)?.checkVisibility(), active = document.activeElement;
  return { box: row?.checkVisibility() ? row.parentElement.id : null, hasButton: isShown("retryButton"), isWaiting: isShown("retryWait"),
    active: active?.id || active?.textContent.trim(), isRinged: !!active?.matches(":focus-visible"), height: document.getElementById("heightNote")?.textContent,
    said: document.querySelector("#deepSaid, #readerSaid")?.textContent, openFolds: [...document.querySelectorAll("#doc details[open] > summary")].map((e) => e.textContent) };
};
const isSame = (seen, wanted, when) => { for (const [name, value] of Object.entries(wanted)) must(seen[name] === value, `${when}: ${name} が「${value}」でない: ${JSON.stringify(seen)}`); };
// 行が出ているあいだは、ボタンか「もう一度調べています」の、どちらか 1 つだけ
const isOneOfTwo = ({ box, hasButton, isWaiting }) => (box ? hasButton !== isWaiting : !hasButton && !isWaiting);

export const CASES = [];
const addCase = (name, { width = 390, land, prepare }, check) => CASES.push(withFakeLand({ places: [createPlace("読み物の土地", HERE, { ...ALL_READ, ...land })] }, {
  name: `もう一度調べる: ${name}`, path: "/about", origin: NEXT_BASE, viewport: { width, height: 844 },
  async check(page, _requests, replies) {
    const drawn = await watchDrawn(page, look), held = prepare?.(replies);
    await page.goto(`${NEXT_BASE}/deep?ll=${HERE}`, { waitUntil: "domcontentloaded" });
    const said = await check(page, replies, held);
    await drawn.check("ボタンの行", isOneOfTwo);
    return said;
  } }));

addCase("1 つの節だけなら、その節の終わりに、全部を読み終わってから出る。キーボードで押すと、待つ字へ、終わると節の見出しへ焦点が移る",
  { prepare: (replies) => { for (const name of ["elevation.findAt", "elevation.findAlong"]) replies.failOnce(name, "noConnection"); return replies.hold("elevation"); } }, async (page, replies, held) => {
    await replies.waitForEnd({ isHeldFine: true });
    isSame(await page.evaluate(look), { box: null }, "標高を読んでいる途中");
    held.release(); await replies.waitForEnd();
    isSame(await page.evaluate(look), { box: "heightSec", hasButton: true }, "標高だけ読めない");
    for (const summary of await page.locator("#aroundGloss summary, #groundMore summary").all()) await summary.click();
    const before = await page.evaluate(look), again = replies.hold("elevation");
    must(before.openFolds.length === 2, `段が 2 つ開いていない: ${before.openFolds}`);
    await page.locator("#retryButton").focus(); await page.keyboard.press("Enter");
    await replies.waitForEnd({ isHeldFine: true });
    isSame(await page.evaluate(look), { box: "heightSec", hasButton: false, active: "retryWait", said: "もう一度調べています", height: before.height }, "待っている");
    again.release(); await replies.waitForEnd();
    const after = await page.evaluate(look);
    isSame(after, { box: null, active: "土地", isRinged: true, said: "読み込めました" }, "読めた");
    must(after.height !== before.height && after.openFolds.length === 2, `標高が出ないか、開いた段が閉じた: ${JSON.stringify(after)}`);
    must(replies.countAsked("elevation.findAt") === 2 && replies.countAsked("elevation.findAlong") === 2 && replies.countAsked("ground") === 2, "標高のほかも頼んだか、標高を頼み直していない");
    return after.said;
  });

addCase("2 つ以上の節なら、見出しの下に出る。待つあいだに年代のボタンへ移した焦点は、描き直しても同じ年代に在り、残った節へボタンが移る。境目は、読めるようになっても 2 度数えない",
  { width: 1280, land: { elevation: CUT }, prepare: (replies) => { replies.failOnce("landCover", "timeout"); replies.failOnce("landform.readAround", "timeout"); } }, async (page, replies) => {
    const counted = [];
    page.on("request", (request) => { if (request.url().endsWith("/api/events") && request.postData()?.includes("border_judged")) counted.push(request.url()); });
    await replies.waitForEnd();
    isSame(await page.evaluate(look), { box: "head", hasButton: true }, "明治期と標高が読めない");
    const heading = await page.locator("#gloss").textContent(), held = replies.hold("landCover");
    await page.locator("#retryButton").click(); await replies.waitForEnd({ isHeldFine: true });
    const era = page.locator("button.photo__era").nth(2), year = await era.textContent();
    await era.focus();
    held.release(); await replies.waitForEnd();
    const after = await page.evaluate(look);
    isSame(after, { box: "heightSec", hasButton: true, active: year }, "標高だけ残った");
    must(replies.countAsked("landform.readAround") === 2 && counted.length === 1, `境目を頼み直していないか、${counted.length} 回数えた`);
    must(after.said.includes("「土地」"), `残った節の名を言わない: ${after.said}`);
    must(await page.locator("#gloss").textContent() !== heading, "明治期が読めたのに、見出しが前のまま");
    return after.said;
  });

addCase("2 つ以上が残ったら、焦点は見出しの下のボタンへ戻り、また押せる", { land: { landCover: CUT, elevation: CUT } }, async (page, replies) => {
  await replies.waitForEnd();
  for (const count of [2, 3]) {
    await page.locator("#retryButton").click(); await replies.waitForEnd();
    isSame(await page.evaluate(look), { box: "head", hasButton: true, active: "retryButton", said: "まだ読み込めないものがあります" }, "まだ読めない");
    must(replies.countAsked("elevation.findAt") === count, `標高を ${count} 回頼んでいない`);
  }
  return "2 回押した";
});

const [lat, lon] = HERE.split(",").map(Number), [otherLat, otherLon] = THERE.split(",").map(Number);
CASES.push(withFakeLand({ places: [createPlace("甲の土地", HERE, { ...ALL_READ, elevation: CUT }), createPlace("乙の土地", THERE, ALL_READ)].flat() }, {
  name: "もう一度調べる: 広い幅の保存一覧で、待つあいだに別の場所を選んだら、前の場所の結果を読み上げない",
  path: "/saved", origin: NEXT_BASE, viewport: { width: 1280, height: 800 },
  setup: (page) => put(page, [{ lat, lon, name: "甲の町", value: "", at: 2 }, { lat: otherLat, lon: otherLon, name: "乙の町", value: "", at: 1 }]),
  async check(page, _requests, replies) {
    await replies.waitForEnd();
    await page.locator("#retryButton").click(); await replies.waitForEnd();
    isSame(await page.evaluate(look), { box: "heightSec", active: "retryButton" }, "まだ読めない");
    must((await page.evaluate(look)).said.includes("「土地」"), "読み物の結果を、一覧の読み上げの所で言わない");
    const held = replies.hold("elevation");
    await page.locator("#retryButton").click();
    await page.locator("#listItems a", { hasText: "乙の町" }).click(); await replies.waitForEnd({ isHeldFine: true });
    held.release(); await replies.waitForEnd();
    const { said, box } = await page.evaluate(look);
    must(said.startsWith("乙の町") && box === null, `前の場所の結果が混ざった: ${said}・${box}`);
    return said;
  },
}));
