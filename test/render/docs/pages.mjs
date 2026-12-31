// 文の画面の検査。紹介、利用規約の目次と畳み、無い URL の画面。
import { NEXT_BASE, must } from "../lib.mjs";
import { SP, waitFor, DESKTOP_WIDTH } from "../lib-page.mjs";

export const CASES = [];

// **/about の冒頭に置いた、今昔の実画面 2 枚**（2026-09-02。Owner 判断。`docs/adr/0084`）。
//
// **静的検査は、字と、ファイルが在ることしか見ない。**
//   **本当に絵が出たか（`naturalWidth`）と、外へ出ていないかは、ここでしか出ない。**
// **読み物から、読者の接続元を配信元へ出さないと決めた。****だから 0 本を主張する。**
for (const [name, viewport] of [["PC", DESKTOP_WIDTH], ["スマホ", SP], ["いちばん狭い幅", { width: 320, height: 640 }]]) {
  CASES.push({
    name: `${name}の /about は、実画面 2 枚を出し、外へ 1 本も出さない`,
    path: "/about", origin: NEXT_BASE, viewport,
    async check(page, reqs) {
      await waitFor(page,
        () => [...document.querySelectorAll(".entry__img")].every((i) => i.complete),
        "冒頭の 2 枚");
      const r = await page.evaluate(() => {
        const imageList = [...document.querySelectorAll(".entry__img")];
        const note = document.querySelector(".about__figSrc");
        const section = [...document.querySelectorAll(".about__h2")]
          .find((e) => e.textContent.includes("言えないこと"));
        return {
          tileCount: imageList.length,
          // **`complete` だけでは足りない**（404 でも true になる）。**中身の幅を見る。**
          loaded: imageList.map((i) => i.naturalWidth),
          dimensions: imageList.map((i) => {
            const q = i.getBoundingClientRect();
            return { w: Math.round(q.width), h: Math.round(q.height) };
          }),
          // **2 枚は横に並ぶ**（縦に積むと「昔 → いま」に読めない）
          sideBySide: imageList.length === 2
            && Math.abs(imageList[0].getBoundingClientRect().top - imageList[1].getBoundingClientRect().top) < 2,
          noteVisible: !!note && note.checkVisibility(),
          note: (() => { const q = note.getBoundingClientRect(), path = document.querySelector(".entry__cta").getBoundingClientRect();
            return { linkTarget: q.top < path.top, text: parseFloat(getComputedStyle(note).fontSize), body: parseFloat(getComputedStyle(document.querySelector(".about__sec .about__p")).fontSize) }; })(),
          screen: innerHeight,
          onPath: (() => { const a = document.querySelector(".entry__cta");
            return a ? Math.round(a.getBoundingClientRect().top + scrollY) : null; })(),
          hasUnsayable: !!section,
          heightMode: document.documentElement.scrollHeight,
          horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      must(r.tileCount === 2, `冒頭の絵が 2 枚ではない（${r.tileCount} 枚）`);
      for (const [i, w] of r.loaded.entries())
        must(w > 0, `冒頭の ${i + 1} 枚目が読めていない（naturalWidth=${w}）`);
      // **2026-09-02 に、幅で並べ方を変えた**（`docs/adr/0087`）。
      //   **狭い幅は縦**（「昔 → ↓ おなじ場所 → いま」を上から下へ読ませる）。
      //   **広い幅は横**（縦に積むと 1 枚 382px になり、道が最初の画面から出た）。
      const isWide = viewport.width >= 700;
      must(r.sideBySide === isWide,
        isWide ? "広い幅なのに、⚠ 冒頭の 2 枚が縦に積まれている"
             : "狭い幅なのに、⚠ 冒頭の 2 枚が横に並んでいる");
      // **地図へ行く道が、最初の画面に入っていること**（これが入口の目的）
      must(r.onPath !== null, "/about の入口に、⚠ 地図へ行く道が無い");
      must(r.onPath < r.screen,
        `地図へ行く道が最初の画面から出ている（上端 y${r.onPath} ／ 画面 ${r.screen}px）`);
      must(r.noteVisible, "出典と加工の断りが見えていない");
      must(r.note.linkTarget === isWide && r.note.text < r.note.body, `断りの場所か字の大きさが違う（広い幅は絵のすぐ下、狭い幅は道の下。字は本文より小さい）: ${JSON.stringify(r.note)}`);
      must(r.hasUnsayable, "「言えないこと」の節が消えている");
      must(!r.horizontalOverflow, "/about が横にあふれている");
      // **読み物のまま。****外へ 1 本も出さない**（これが作り置きにした理由）。
      const outside = reqs.filter((u) => !u.startsWith(NEXT_BASE));
      must(outside.length === 0,
        `/about が外へ ${outside.length} 本出している: ${outside.slice(0, 2).join(" ／ ")}`);
      return `${r.dimensions.map((q) => `${q.w}x${q.h}`).join(" ")} ／ 道 y${r.onPath}（画面 ${r.screen}）`
           + ` ／ 高さ ${r.heightMode}px ／ 外 0 本`;
    },
  });
}

// 読み物の、押すと開く所と目次（2026-12-30。Owner が形を決めた）。
//   /about は見出しだけを並べ、押すと開く。/terms の目次は、狭い幅は押すと開き、広い幅は左に出したままにする。
const inspectFold = (page) => page.evaluate(() => {
  const directory = document.querySelector(".toc"), q = directory?.getBoundingClientRect(), body = document.querySelector(".about__sec").getBoundingClientRect();
  return { section: [...document.querySelectorAll(".about__sec > .fold")].map((d) => d.open ? "開" : "閉").join(""),
    directory: !!directory?.checkVisibility(), tocOpens: !!directory?.querySelector("details").open,
    isOverlapping: !!directory?.checkVisibility() && getComputedStyle(directory).position === "fixed" && (q.right > body.left || q.left < 0),
    lowLabel: [...document.querySelectorAll(".fold__s,.toc__a,.entry__cta")].filter((e) => e.checkVisibility() && getComputedStyle(e).pointerEvents !== "none" && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().height < parseFloat(getComputedStyle(e).fontSize) * 1.6)).map((e) => e.textContent.trim()),
    x: document.documentElement.scrollWidth - innerWidth };
});
for (const [name, viewport, fontScale] of [["スマホ", SP, 1], ["スマホ・字 200%", SP, 2], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2], ["PC", DESKTOP_WIDTH, 1], ["あいだの幅", { width: 900, height: 800 }, 1]]) CASES.push({
  name: `読み物の、押すと開く所と目次が、幅に合う形になる: ${name}`,
  path: "/terms", origin: NEXT_BASE, viewport,
  setup: (page) => page.addInitScript((fontScale) => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }), fontScale),
  async check(page) {
    const isWide = viewport.width >= 1088;
    const isGood = (r, caseName, section) => must(r.section === section && !r.isOverlapping && !r.lowLabel.length && r.x <= 0, `${caseName}: ${JSON.stringify(r)}`);
    // 利用規約の条文は畳まない。目次だけ
    const r = await inspectFold(page); isGood(r, "/terms", "");
    must(r.directory && r.tocOpens === isWide, `/terms の目次の形が違う: ${JSON.stringify(r)}`);
    if (!isWide) await page.locator(".toc summary").click();
    isGood(await inspectFold(page), "/terms の目次を開いた", "");
    await page.locator('.toc__a[href="#a8"]').click(); await page.waitForTimeout(200);
    const article = await page.evaluate(() => Math.round(document.querySelector("#a8 h2").getBoundingClientRect().top));
    must(article >= 44 && article < viewport.height, `第8条へ飛んでも、見出しが見えない（y ${article}）`);
    // /about は、どの幅でも、はじめは見出しだけ
    await page.goto(`${NEXT_BASE}/about`); isGood(await inspectFold(page), "/about", "閉閉閉閉閉");
    await page.locator(".about__sec > .fold > summary").first().click(); isGood(await inspectFold(page), "/about を開いた", "開閉閉閉閉");
    return isWide ? "左の目次" : "押すと開く目次";
  },
});
CASES.push({
  name: "利用規約の目次は、幅を変えると開け閉めが替わり、JS が無くても読める",
  path: "/terms", origin: NEXT_BASE, viewport: SP,
  async check(page) {
    await page.setViewportSize(DESKTOP_WIDTH); await waitFor(page, () => document.querySelector(".toc details").open, "広い幅で開く");
    await page.setViewportSize(SP); await waitFor(page, () => !document.querySelector(".toc details").open, "狭い幅で畳む");
    const c = await page.context().browser().newContext({ javaScriptEnabled: false, viewport: SP });
    try {
      const p = await c.newPage(); await p.goto(`${NEXT_BASE}/terms`);
      const isVisible = await p.locator(".about__p, .toc__a").evaluateAll((a) => a.map((e) => e.checkVisibility()));
      must(isVisible.length > 30 && isVisible.every(Boolean), `JS が無いと読めない所がある: ${isVisible.filter((x) => !x).length} / ${isVisible.length}`);
      return `JS なしで ${isVisible.length} 段が見える`;
    } finally { await c.close(); }
  },
});

// 無い URL を開いたときの画面。深い URL でも絵と行き先が切れず、開いた URL の場所をどこへも送らない。
//   番号が 404 になるのは Cloudflare の側（wrangler.jsonc）。ここは、手元の配信が同じに返すことまで。
for (const [name, viewport, fontScale] of [["PC", DESKTOP_WIDTH, 1], ["いちばん狭い幅・字 200%", { width: 320, height: 640 }, 2]]) CASES.push({
  name: `無い URL を開くと、見つからないことと地図への道が出る: ${name}`,
  path: "/nai/fukai/tokoro?ll=35.65531,139.79672", origin: NEXT_BASE, viewport,
  setup: (page) => { page.requests = []; page.on("request", (r) => page.requests.push(r)); page.on("response", (r) => { if (r.request().isNavigationRequest()) page.numbering ??= r.status(); }); },
  async check(page) {
    await page.waitForTimeout(800);
    await page.evaluate((fontScale) => { document.documentElement.style.fontSize = `${fontScale * 100}%`; }, fontScale);
    must(page.numbering === 404, `番号が ${page.numbering}`);
    must(await page.locator("h1").textContent() === "ページが見つかりません", "見出しが違う");
    const r = await page.evaluate(() => ({ image: [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      css: getComputedStyle(document.querySelector(".brand")).position, x: document.documentElement.scrollWidth > innerWidth }));
    must(r.image && r.css === "fixed" && !r.x, `絵か CSS が読めていないか、横にあふれている: ${JSON.stringify(r)}`);
    for (const q of page.requests.filter((q) => !q.isNavigationRequest())) {
      must(q.method() === "GET" && new URL(q.url()).origin === NEXT_BASE && !/\/api\/|35\.65/.test(q.url()), `余計なものを送っている: ${q.method()} ${q.url()}`);
    }
    const before = page.requests.length; must(before >= 8, `要求が ${before} 本しか無い（この検査が何も見ていない）`);
    await page.locator(".entry__cta").click(); await page.waitForURL(`${NEXT_BASE}/`);
    return `404・要求 ${before} 本・地図へ戻れる`;
  },
});
