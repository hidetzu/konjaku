// 作り物の道具そのものの検査。画面は、小さなページを 1 枚だけ使う。
//   終わりを待つ口が、残っている物を待つこと、終わらないときにわけを言うこと。書き忘れが、どのタブの分でも、走者に届くこと。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must, passTime, watchTime } from "../lib.mjs";
import { createPlace } from "./land.mjs";
import { createReplies } from "./replies.mjs";

const ROOT = new URL("../../../", import.meta.url), PAGE = `<!doctype html><meta charset="utf-8"><style>
  @keyframes slide { to { transform: translateX(9px) } } .slides { animation: slide .3s } .turns { animation: slide .3s infinite }
  html { scroll-behavior: smooth } </style><p id="box">箱</p><div style="height:9000px"></div>
<script type="module">
  import { createFakeLandforms, createFakePhotos } from "/test/render/fake/repositories.mjs";
  const photos = createFakePhotos(), landforms = createFakeLandforms({ codes: {}, classes: {} });
  // 本物の画面と同じく、読めなければ、そう描いて先へ進む
  window.read = (lon) => photos.findAt({ lon, lat: 35.6553 }, "1961").then(({ state }) => { box.textContent = state; }, () => { box.textContent = "読めない"; });
  window.isReady = !!landforms;
</script>`;
// 数えない時計（繰り返す時計）で待つ。待つ口が、見たい物そのものを数えているかを見るため。現在地は、すぐ断られるので、遅く返す物に替える
const prepare = () => {
  window.sleepUnseen = (ms) => new Promise((done) => { const id = setInterval(() => { clearInterval(id); done(); }, ms); });
  navigator.geolocation.getCurrentPosition = async (done) => { await window.sleepUnseen(300); done({}); };
};
// 小さなページと、作り物の部品だけを配る。ほかの住所は、立てた所のまま
const serve = async (context) => {
  await context.addInitScript(prepare);
  await context.route(`${NEXT_BASE}/fake-page`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: PAGE }));
  await context.route(new RegExp(`^${NEXT_BASE}/(test/render/fake|public/domain)/`), (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: readFileSync(new URL(`.${new URL(route.request().url()).pathname}`, ROOT), "utf8") }));
  await context.route(`${NEXT_BASE}/slow`, async (route) => { await new Promise((done) => setTimeout(done, 200)); await route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }); });
};
const opened = new WeakMap(), createCase = ({ check, isClockHeld = false, ...rest }) => ({
  path: "/fake-page", origin: NEXT_BASE, noShelf: true, ...rest,
  async setup(page) { if (isClockHeld) await watchTime(page); await serve(page.context()); opened.set(page, await createReplies(page, { places: createPlace("ここ", "35.6553,139.7967", { photos: "ok" }) })); },
  async check(page) { await page.waitForFunction(() => window.isReady); return check(page, opened.get(page)); },
});

// 名、始める所（画面の中。終わったら window.isDone を立てる）。どれも、終わるまで 0.2 秒より長く掛かる
const SLOW = {
  "すべり（描く番を続けて頼む）": () => { const start = performance.now(), step = () => { if (performance.now() - start < 300) requestAnimationFrame(step); else window.isDone = true; }; requestAnimationFrame(step); },
  "短い時計の続き": () => { let left = 6; const step = () => { if (--left) setTimeout(step, 50); else window.isDone = true; }; setTimeout(step, 50); },
  "手の空いたときの仕事": async () => { for (let i = 0; i < 6; i++) await scheduler.postTask(() => {}, { delay: 50 }); window.isDone = true; },
  "通信の続き": async () => { for (let i = 0; i < 2; i++) await fetch("/slow"); window.isDone = true; },
  "中身の読み取り": async () => { await new Response(new window.ReadableStream({ start: async (stream) => { await window.sleepUnseen(300); stream.close(); } })).text(); window.isDone = true; },
  "作り物の返事": async () => { const ask = window.askDelivery; window.askDelivery = async (...given) => { await window.sleepUnseen(300); return ask(...given); }; await window.read(139.7967); window.isDone = true; },
  "あとから足した絵": () => { const image = new Image(); image.onload = () => { window.isDone = true; }; image.src = "/slow"; document.body.append(image); },
  "現在地": () => { navigator.geolocation.getCurrentPosition(() => { window.isDone = true; }); },
  "動き（animation）": () => { document.getElementById("box").addEventListener("animationend", () => { window.isDone = true; }); document.getElementById("box").className = "slides"; },
  "なめらかな送り": () => { addEventListener("scrollend", () => { window.isDone = true; }, { once: true }); scrollTo(0, 5000); },
  "大きさの見張り": () => { new ResizeObserver(() => { requestAnimationFrame(() => { window.isDone = true; }); }).observe(document.getElementById("box")); },
};
// 終わらない物。わけに出るはずの字
const ENDLESS = [
  ["描く番", () => { const spinForever = () => requestAnimationFrame(spinForever); spinForever(); }, "spinForever"],
  ["動き", () => { document.getElementById("box").className = "turns"; }, "box の slide"],
  ["返らない通信", () => { fetch("/never").catch(() => {}); }, "/never"],
  ["返らない仕事", () => { scheduler.postTask(() => {}, { delay: 60000 }); }, "postTask"],
];
const whyOf = async (run) => { try { await run(); } catch (error) { return error.message; } return null; };
const open = async (page) => { await page.goto(`${NEXT_BASE}/fake-page`); await page.waitForFunction(() => window.isReady); };

export const CASES = [
  createCase({
    name: "作り物の道具: 終わりを待つ口は、すべり・時計・通信の読み取り・動き・送りが済むまで待つ",
    async check(page, replies) {
      for (const [name, start] of Object.entries(SLOW)) {
        await open(page); await page.evaluate(`void (${start})()`); await replies.waitForEnd();   // 始めるだけ。終わりは待たない
        must(await page.evaluate(() => window.isDone), `${name} が済む前に、終わったと見た`);
      }
      return Object.keys(SLOW).join("・");
    },
  }),
  createCase({
    name: "作り物の道具: 終わらないときは、上限で落ちて、残っている物を言う。取り消した番と、繰り返す時計と、動かない送り・すぐ着く送りは待たない",
    async check(page, replies) {
      await page.route("**/never", () => {});
      for (const [name, start, why] of ENDLESS) {
        await open(page); await page.evaluate(start);
        const said = await whyOf(() => replies.waitForEnd({ limit: 500 }));
        must(said?.includes("終わらない") && said.includes(why), `${name}: わけを言わない: ${said}`);
      }
      await open(page); await page.evaluate(() => { cancelAnimationFrame(requestAnimationFrame(() => {})); clearTimeout(setTimeout(() => {}, 900)); scrollTo(0, 0); scrollBy({ top: -5 }); document.getElementById("box").scrollTo(0, 50); scrollTo({ top: 300, behavior: "instant" }); setInterval(() => {}, 100); setTimeout(() => {}, 9000); });
      await replies.waitForEnd({ limit: 500 });
      return `${ENDLESS.length} 通り`;
    },
  }),
  createCase({
    name: "作り物の道具: 止めた返事は、止めたまま見ると言ったときだけ、残りの数から引く。放した返事は待つ",
    async check(page, replies) {
      const held = replies.hold("photos"), text = () => page.locator("#box").textContent();
      await page.evaluate(() => { window.read(139.7967); });
      must((await whyOf(() => replies.waitForEnd()))?.includes("止めたままの返事が在るので、終わらない: photos"), "止めたままなのに、落ちない");
      await replies.waitForEnd({ isHeldFine: true }); must(await text() === "箱", "止めたのに届いた");
      held.release(); await replies.waitForEnd(); must(await text() === "ok", "放したのに、届く前に終わったと見た");
      return "止める・放す";
    },
  }),
  createCase({
    name: "作り物の道具: 時計を自分で進めるとき、作り物の返事を待ってから進める。止めた返事は待たない",
    isClockHeld: true,
    async check(page, replies) {
      await page.exposeFunction("sleepReal", (ms) => new Promise((done) => setTimeout(done, ms)));
      await page.evaluate(() => {
        const ask = window.askDelivery;
        window.askDelivery = async (...given) => { await window.sleepReal(300); return ask(...given); };
        window.read(139.7967).then(() => setTimeout(() => { window.isDone = true; }, 300));
      });
      await passTime(page, 500);
      must(await page.evaluate(() => window.isDone), "返事が来る前に、時計だけ進んだ");
      replies.hold("photos"); await page.evaluate(() => { window.read(139.7967); });
      await page.waitForFunction(() => window.fakeReplies.flying === 1); await passTime(page, 500);
      must(await page.countFlyingReplies() === 0, "止めた返事まで、待つ数に入る");
      must(replies.countAsked("photos") === 2, `頼まれた数が違う: ${replies.countAsked("photos")}`);
      return "返事のあとの時計まで鳴った";
    },
  }),
  createCase({
    name: "作り物の道具: 書き忘れは、画面が受け止めて描いても、もとの画面・別のタブ・別の器・別のブラウザの分が、走者に届く",
    mistakes: ["photos.findAt: 35.6553,135 の土地を書いていない", "photos.findAt: 35.6553,136 の土地を書いていない", "photos.findAt: 土地を渡していない", "photos.findAt: 35.6553,137 の土地を書いていない"],
    async check(page) {
      const readIn = async (to, lon) => { await to.evaluate((lon) => window.read(lon), lon); must(await to.locator("#box").textContent() === "読めない", "画面が、読めないと描いていない"); };
      await readIn(page, 135);
      const [tab] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("/fake-page"); })]); await open(tab); await readIn(tab, 136); await tab.close();
      const context = await page.context().browser().newContext(); await serve(context);
      const other = await context.newPage(); await open(other); await readIn(other, 137); await context.close();
      const { chromium } = await import("playwright"), browser = await chromium.launch();
      try {
        const last = await browser.newContext(); await serve(last); await last.addInitScript((land) => { globalThis.fakeLand = land; }, { places: [] });
        const far = await last.newPage(); await open(far); await readIn(far, 137);
      } finally { await browser.close(); }
      return "4 つの画面";
    },
  }),
];
