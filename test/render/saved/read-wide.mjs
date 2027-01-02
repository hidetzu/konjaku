// 実描画 — 保存した場所を読む画面（広い幅の /saved。左に一覧、右に読み物）。
//
// 外の資料は、すべてここで返す（国土地理院にも J-SHIS にも行かない）。
//   見ているのは画面の動きで、資料の中身ではない。
// 画面の字は書き写さない。字を直したときに、動きの検査まで落ちないように。
import { NEXT_BASE, must, passTime, watchTime } from "../lib.mjs";
import { tileNumber } from "../../map-math.mjs";
import { handoffEndpoint, watchEnd, inOrder } from "../lib-saved.mjs";
import { watchDrawn } from "../watch-drawn.mjs";
import { waitUntil } from "../wait-until.mjs";

export const SAVED_KEY = "konjaku-next-saved-v1";
export const placeA = { lat: 35.67170, lon: 139.79650, name: "甲の町", value: "旧水部", at: 1788000000000 };
export const placeB = { lat: 36.56200, lon: 136.66250, name: "乙の町", value: "台地", at: 1787900000000 };
export const placeC = { lat: 43.06210, lon: 141.35440, name: "丙の町", value: "扇状地", at: 1787800000000 };
const ofMap = (p) => `./?ll=${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

// 場所ごとに違う区分を返す。混ざったときに、答えの字で分かる。
const landClass = new Map([[placeA, "10701"], [placeB, "10301"], [placeC, "10501"]]);
const whichNumber = (url) => /\/(\d+)\/(\d+)\/(\d+)\.\w+$/.exec(new URL(url).pathname).slice(1).map(Number);
const placeOf = (url) => { const [z, x] = whichNumber(url); return [placeA, placeB, placeC].find((p) => Math.abs(tileNumber(p.lon, p.lat, z)[0] - x) <= 1); };
const openUp = { "access-control-allow-origin": "*" };
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

export const replyOutside = async (page) => {
  await page.route((u) => u.origin !== NEXT_BASE, (r) => r.fulfill({ status: 404, headers: openUp, body: "" }));
  await page.route((u) => /cyberjapandata\.gsi\.go\.jp$/.test(u.hostname) && /\.(png|jpg)$/.test(u.pathname),
    (r) => r.fulfill({ status: 200, headers: openUp, contentType: "image/png", body: image }));
  await page.route(/experimental_landformclassification1/, (r) => r.fulfill({ status: 200, headers: openUp,
    contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature",
      properties: { code: landClass.get(placeOf(r.request().url())) }, geometry: { type: "Polygon",
        coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) }));
};
export const put = (page, items) => page.addInitScript(([key, value]) => {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, value);   // 読み直しで書き戻さない
}, [SAVED_KEY, JSON.stringify(items)]);

// 右の読み物と、選んだ行。終わりも途中も、これで読む。右の器が無いページは null
export const lookReader = () => {
  const r = document.getElementById("reader"), t = (s) => r.querySelector(s)?.textContent.trim() ?? null;
  if (!r) return null;
  return {
    emerges: r.checkVisibility(), count: r.querySelectorAll("article").length,
    place: t("#place"), answer: t("#gloss"), landClass: t("#term"),
    toMap: r.querySelector(".back")?.getAttribute("href") ?? null,
    selected: [...document.querySelectorAll("#listItems [aria-current]")].map((a) => a.querySelector(".list__name").textContent),
    rows: document.querySelectorAll("#listItems a").length,
    cannotOpen: r.querySelector(".reader__miss")?.textContent ?? null, isEmptyShown: document.getElementById("listEmpty")?.checkVisibility() ?? false,
  };
};
export const inspect = (page) => page.evaluate(lookReader);
// 右に場所 p の読み物が出るまでに、許す姿。まだ何も無い → 名前の入る前 → その場所だけ。ほかの場所の名が出てはいけない
const opening = (p) => [(r) => r.count === 0, (r) => r.count === 1 && !r.place, (r) => r.count === 1 && r.place === p.name].map((isStep) => (r) => isStep(r) && r.cannotOpen === null && r.selected.join() === p.name);
// 答えと写真の節まで出たところを、読めたとする
export const loaded = (page, p) => page.waitForFunction((name) => {
  const r = document.getElementById("reader");
  return r.querySelector("#place")?.textContent === name && r.querySelector("#term")?.textContent
    && r.querySelector("#timeSec")?.hidden === false;
}, p.name, { timeout: 20000 });
// 地図がその場所を覚えているときは、「地図で見る」は「./」になる（場所を URL に載せずに、同じ場所へ戻る）
const allReady = (r, p, whenAt, toMap = ofMap(p)) => must(r.count === 1 && r.place === p.name && r.toMap === toMap
  && r.selected.join() === p.name, `${whenAt}、選んだ行と読み物が合わない: ${JSON.stringify(r)}`);
const rowOf = (page, n) => page.locator("#listItems a").nth(n);

// ほかのタブの代わり。同じ置き場を持つ別の文書から書くと、画面へ知らせ（storage）が届く。
export const inAnotherTab = (page, items) => page.evaluate(async ([k, v]) => {
  let another = document.getElementById("別のタブ");
  if (!another) {
    another = document.createElement("iframe"); another.id = "別のタブ"; another.hidden = true; another.srcdoc = "<!doctype html>";
    await new Promise((ok) => { another.onload = ok; document.body.append(another); });
  }
  another.contentWindow.localStorage.setItem(k, v);
}, [SAVED_KEY, JSON.stringify(items)]);

export const CASES = [];
const add = (name, check, { items = [placeA, placeB, placeC], width = 1280, height = 800, path = "/saved", setup } = {}) => CASES.push({
  name: `読む画面: ${name}`, path, origin: NEXT_BASE, viewport: { width, height },
  async setup(page) { await replyOutside(page); if (items) await put(page, items); await setup?.(page); },
  check,
});

add("はじめに 1 件目が開き、行を押すと右だけが替わる", async (page) => {
  await loaded(page, placeA); allReady(await inspect(page), placeA, "開いたとき");
  await page.evaluate(() => { window.samePage = true; });
  const one = (await inspect(page)).landClass;
  await rowOf(page, 1).click(); await loaded(page, placeB);
  const r = await inspect(page);
  allReady(r, placeB, "押したあと");
  must(r.landClass !== one, `場所を替えても、答えが同じ: ${r.landClass}`);
  must(await page.evaluate(() => window.samePage === true), "画面ごと移っている");
  return `${one} → ${r.landClass}`;
});

add("前の場所の答えが遅れて届いても、いまの場所に混ざらない", async (page) => {
  await loaded(page, placeA);
  await page.unroute(/experimental_landformclassification1/);
  await replyOutside(page);
  const stopped = [];
  let isHeld = true;   // 放したあとに続けて頼む分は、止めない
  await page.route(/experimental_landformclassification1/, (r) =>
    isHeld && placeOf(r.request().url()) === placeB ? void stopped.push(r) : r.fallback());
  await rowOf(page, 1).click();
  await waitUntil(() => stopped.length, (count) => count > 0, { label: "前の場所の返事を止めること" });
  await rowOf(page, 2).click(); await loaded(page, placeC);
  const before = await inspect(page), drawn = await watchDrawn(page, lookReader);
  isHeld = false; for (const r of stopped) await r.fallback();
  await page.waitForEnd();
  // 放してから終わりまで、丙の答えのまま
  const after = await drawn.wait("遅れて届いた答えが混ざった", (r) => r.count === 1 && r.place === placeC.name && r.selected.join() === placeC.name && r.answer === before.answer && r.landClass === before.landClass);
  allReady(after, placeC, "遅れて届いたあと");
  must(after.answer === before.answer && after.landClass === before.landClass, `遅れて届いた答えが混ざった: ${before.landClass} → ${after.landClass}`);
  return `${after.place}・${after.landClass}`;
}, { setup: watchEnd });

add("続けて押したときは、途中の場所を読みに行かない", async (page) => {
  await loaded(page, placeA);
  const requested = [];
  page.on("request", (r) => { if (/landformclassification1/.test(r.url())) requested.push(placeOf(r.url())?.name); });
  // 1 つの動きの中で押す。道具の速さに寄りかからない
  await page.evaluate(() => { const a = document.querySelectorAll("#listItems a"); a[1].click(); a[2].click(); });
  const rightAfter = await inspect(page);
  must(rightAfter.count === 0 && rightAfter.selected.join() === placeC.name, `押した直後に、前の読み物が残っている: ${JSON.stringify(rightAfter)}`);
  await loaded(page, placeC); allReady(await inspect(page), placeC, "続けて押したあと");
  must(requested.includes(placeC.name) && !requested.includes(placeB.name), `途中の場所も読みに行った: ${[...new Set(requested)]}`);
  return "最後の 1 件だけ";
});

// 読み物そのものと、読み物の部品が import する先の 1 つ。import は届かなかったことを覚えるので、先のほうは、確かめてから読まないと戻れない
for (const [what, file] of [["", "/deep"], ["（その先の部品が届かない）", "/infra/land.js"]]) {
  let refuse = true;
  add(`読み物を開けないとき、「無い」と言わず、もう一度開ける${what}`, async (page) => {
    await page.waitForFunction(() => document.querySelector(".reader__miss")?.checkVisibility(), null, { timeout: 15000 });
    const r = await inspect(page);
    must(!/無い|ありません|いません$|存在/.test(r.cannotOpen), `「無い」と読める: ${r.cannotOpen}`);
    must(r.rows === 3 && r.selected.join() === placeA.name, `一覧まで変わっている: ${JSON.stringify(r)}`);
    refuse = false;
    await page.locator("#reader button").click(); await loaded(page, placeA);
    allReady(await inspect(page), placeA, "開き直したあと");
    return r.cannotOpen;
  }, { setup: (page) => { refuse = true; return page.route(`${NEXT_BASE}${file}`, (r) => (refuse ? r.abort() : r.fallback())); } });
}

{
  // 配信元が /deep の HTML に差し込む script の代わり。広告ブロックと同じく、読みに行くと落ちる。
  const inject = "https://insight.example/beacon.min.js";
  let injected = 0, cameToRead = 0;
  add("/deep に外の script が差し込まれていても、借りずに開ける", async (page) => {
    await loaded(page, placeA); allReady(await inspect(page), placeA, "開いたとき");
    must(injected === 1, `外の script を差し込めていない（この検査が何も見ていない）: ${injected}`);
    const present = await page.evaluate((src) => [...document.scripts].some((s) => s.src === src), inject);
    must(!present && !cameToRead, `外の script まで借りている（読みに行った ${cameToRead} 回）`);
    return "自分のサイトの script だけ";
  }, { async setup(page) {
    injected = 0; cameToRead = 0;
    await page.route(inject, (r) => { cameToRead++; return r.abort(); });
    await page.route(`${NEXT_BASE}/deep`, async (r) => {
      const res = await r.fetch(); injected++;
      await r.fulfill({ response: res, body: `${await res.text()}<script defer src="${inject}"></script>` });
    });
  } });
}

{
  let letGo, stopped = false;
  add("読み物の部品が遅れて届くあいだに別の行を押すと、その行だけが出る", async (page) => {
    await waitUntil(() => stopped, (isStopped) => isStopped, { label: "読み物の部品を止めること" });
    must((await inspect(page)).selected.join() === placeA.name, "1 件目を開く途中で止められていない（この検査が何も見ていない）");
    const requested = [];
    page.on("request", (r) => { if (/landformclassification1/.test(r.url())) requested.push(placeOf(r.url())?.name); });
    // 一瞬だけ出て替わるのも見つける。右に入った読み物を、すべて数える
    await page.evaluate(() => {
      window.entered = 0;
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeName === "ARTICLE") window.entered++; })
        .observe(document.getElementById("reader"), { childList: true });
    });
    await page.drawn.check("部品が届く前に、読み物が出た", (r) => r === null || r.count === 0);
    await rowOf(page, 1).click();
    await passTime(page, 500, (url) => url === `${NEXT_BASE}/deep`);   // 2 件目も、部品を待つ所まで進める
    letGo();
    await loaded(page, placeB); await passTime(page, 500);
    allReady(await inspect(page), placeB, "遅れて届いたあと");
    await page.drawn.check("前に選んだ場所の読み物が出た", inOrder((r) => r.count === 0 && r.selected.join() === placeA.name, ...opening(placeB)));   // はじめは、押す前の行を選んでいる
    const entered = await page.evaluate(() => window.entered);
    must(entered === 1 && requested.includes(placeB.name) && !requested.includes(placeA.name),
      `前に選んだ場所の読み物も作った: 右に入った ${entered} 件・読みに行った ${[...new Set(requested)]}`);
    return `${placeB.name}だけ`;
  }, { async setup(page) {
    page.drawn = await watchDrawn(page, lookReader); await watchTime(page); stopped = false;   // 見張り → 時計 の順
    const waitFor = new Promise((ok) => { letGo = ok; });
    return page.route(`${NEXT_BASE}/deep`, async (r) => { stopped = true; await waitFor; await r.fallback(); });
  } });
}

add("読み込み直しても、地図から戻っても、同じ場所が開く", async (page) => {
  await loaded(page, placeA); await rowOf(page, 1).click(); await loaded(page, placeB);
  await page.reload(); await loaded(page, placeB); allReady(await inspect(page), placeB, "読み込み直したあと");
  await page.locator("#reader .back").click();
  await page.waitForURL((u) => u.pathname === "/");
  must(new URL(page.url()).search === ofMap(placeB).slice(2), `地図の場所が違う: ${page.url()}`);
  await page.goBack(); await loaded(page, placeB); allReady(await inspect(page), placeB, "地図から戻ったあと", "./");
  return placeB.name;
});

add("別のタブで消えても、読んでいる物を取り上げない", async (page) => {
  await loaded(page, placeA); await page.waitForEnd();
  const drawn = await watchDrawn(page, lookReader), isKept = (r) => r.emerges && r.count === 1 && r.place === placeA.name && !!r.landClass;
  for (const items of [[placeB, placeC], []]) {
    await inAnotherTab(page, items);
    await page.waitForFunction((n) => document.querySelectorAll("#listItems a").length === n, items.length);
    await page.waitForEnd();
    // 知らせが届く前は、甲を選んだ印が在ってよい
    const r = await drawn.wait(`読んでいる物が変わったか、別の行を選んだ（残り ${items.length} 件）`, (r) => isKept(r) && r.rows === items.length && !r.selected.length, { isAllowed: inOrder((r) => isKept(r) && r.selected.join() === placeA.name, (r) => isKept(r) && !r.selected.length) });
    must(r.emerges && r.count === 1 && r.place === placeA.name && r.landClass, `読んでいる物が変わった（残り ${items.length} 件）: ${JSON.stringify(r)}`);
    must(!r.selected.length, `無くなった場所の代わりに、別の行を選んだ印が付いた: ${r.selected}`);
  }
  return "1 件消えたとき・全部消えたとき";
}, { setup: watchEnd });

add("0 件のときは、右に何も出さない。別のタブで足すと開く", async (page) => {
  await page.locator("#listEmpty").waitFor(); await page.waitForEnd();
  // 画面が始まる前は、次にすることが、まだ無くてよい
  const isBlank = (r) => !r.emerges && r.count === 0;
  const r = await page.drawn.wait("0 件なのに、右に何か出た", (r) => isBlank(r) && r.isEmptyShown, { isAllowed: inOrder((r) => r === null, (r) => isBlank(r) && !r.isEmptyShown, (r) => isBlank(r) && r.isEmptyShown) });
  must(!r.emerges && r.count === 0, `0 件なのに、右に何か出ている: ${JSON.stringify(r)}`);
  must(await page.locator("#listEmpty").isVisible(), "次にすることを言っていない");
  await inAnotherTab(page, [placeB]); await loaded(page, placeB); await page.waitForEnd();
  allReady(await inspect(page), placeB, "足したあと");
  await page.drawn.check("足した場所のほかの物が出たか、行と 0 件の案内が一緒に出た", inOrder((r) => isBlank(r) && r.isEmptyShown && !r.rows, ...opening(placeB).map((isStep) => (r) => isStep(r) && r.rows === 1 && !r.isEmptyShown)));
  return "0 件 → 1 件";
}, { items: [], setup: async (page) => { await watchEnd(page); page.drawn = await watchDrawn(page, lookReader); } });

for (const [name, width, height, text] of [["1280", 1280, 800, 1], ["700", 700, 900, 1], ["1280・字 200%", 1280, 800, 2]])
  add(`${name}で、絵の出典が隠れず、横にあふれず、押すものが 44 を割らない`, async (page) => {
    if (text > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, text);
    await loaded(page, placeA); await page.waitForTimeout(500);
    for (const win of await page.locator("#reader .frame__win:has(img), #reader .near__map:has(konjaku-map)").filter({ visible: true }).all()) { await win.scrollIntoViewIfNeeded(); await win.locator(".frame__citeText").waitFor({ state: "attached" }); }   // 地図は、見えてから描く
    const r = await page.evaluate(() => {
      const frame = [...document.querySelectorAll("#reader .frame__win, #reader .near__map")]
        .filter((w) => w.checkVisibility() && w.querySelector("img"));
      return {
        image: frame.length,
        offenders: frame.filter((w) => {
          w.scrollIntoView({ block: "center", behavior: "instant" });
          const c = w.querySelector(".frame__citeText"), link = c?.closest('a[href="https://maps.gsi.go.jp/development/ichiran.html"]'); if (!link) return true;
          const a = w.getBoundingClientRect(), b = c.getBoundingClientRect();
          const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return !/国土地理院/.test(c.textContent) || !link.contains(top) || b.width < 1
            || a.right - b.right > 3 || a.bottom - b.bottom > 3 || b.left < a.left || c.scrollWidth > c.clientWidth + 1;
        }).length,
        overflowing: document.documentElement.scrollWidth - innerWidth,
        smallOnes: [...document.querySelectorAll("#list a, #list button, #reader .frame__cite, #reader .back, #reader .photo__era, #reader summary")]
          .filter((e) => e.checkVisibility()).map((e) => [e.textContent.trim().slice(0, 10), e.getBoundingClientRect()])
          .filter(([, b]) => b.width < 44 || b.height < 44).map(([t]) => t),
      };
    });
    must(r.image >= 1, `絵が ${r.image} 枚しか無い（この検査が何も見ていない）`);
    must(!r.offenders, `出典が隠れている・右下に無い絵が ${r.offenders} / ${r.image} 枚`);
    must(r.overflowing <= 0, `横に ${r.overflowing}px あふれている`);
    must(!r.smallOnes.length, `44 を割る: ${r.smallOnes}`);
    return `絵 ${r.image} 枚とも右下に出典`;
  }, { width, height });

add("700 より狭い幅では、行はリンクのまま。広げると右に出る", async (page) => {
  await page.waitForFunction(() => document.querySelectorAll("#listItems a").length === 3);
  must(!(await inspect(page)).emerges, "狭い幅で、右の読み物が出ている");
  await page.setViewportSize({ width: 700, height: 800 }); await loaded(page, placeA);
  await page.setViewportSize({ width: 699, height: 800 });
  await page.waitForFunction(() => !document.querySelector("#reader article"));
  await rowOf(page, 1).click();
  await page.waitForURL((u) => u.searchParams.has("ll"));
  return new URL(page.url()).pathname;
}, { width: 699 });

add("合言葉で受け取ると、件数を言い、1 件目の読み物が開く", async (page) => {
  const handoffCode = await page.evaluate(async (items) => {
    const payload = await KonjakuSaved.toText(items, async (t) => {
      const s = new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"));
      return KonjakuSaved.bytes2b64(new Uint8Array(await new Response(s).arrayBuffer()));
    });
    const res = await fetch("/api/handoff", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
    return (await res.json()).code;
  }, [placeA, placeB]);
  await page.locator("#recvIn").fill(handoffCode); await page.locator("#recvGo").click();
  await page.waitForURL((u) => u.pathname === "/saved"); await loaded(page, placeA);
  const r = await inspect(page); allReady(r, placeA, "受け取ったあと");
  must(r.rows === 2, `一覧が ${r.rows} 件（2 件のはず）`);
  must(await page.locator("#listSaid").isVisible(), "何件足したかの 1 行が見えない");
  const said = await page.locator("#listSaid").innerText();
  must(/2/.test(said), `何件足したかを言っていない: ${said}`);
  return said;
}, { items: null, path: "/take", setup: (page) => handoffEndpoint(page) });

{
  // 要求の並びが場所で変わると、見ている地方が配信元へ伝わる。3 つは、東京・金沢・札幌
  const requested = [];
  add("どの地方の場所を選んでも、このサイトへ頼むものは同じ", async (page) => {
    const settle = async (p) => {
      await loaded(page, p);
      await page.waitForFunction(() => document.getElementById("nearSec")?.hidden === false, null, { timeout: 20000 });
      await page.waitForEnd();   // 読み物が出たあとに続けて頼む分も、終わるまで待つ
      return [...requested].sort();
    };
    const data = (paths) => paths.filter((u) => u.startsWith("/data/")).join(" ");
    // 開いて 1 か所めに読む物。碑の束は読めたら覚えるので、1 か所ずつ、いちばん上にして開き直す
    const opened = [];
    for (const p of [placeA, placeB, placeC]) {
      await page.evaluate(([key, items]) => localStorage.setItem(key, items), [SAVED_KEY, JSON.stringify([p, ...[placeA, placeB, placeC].filter((other) => other !== p)])]);
      await page.goto(`${NEXT_BASE}/terms`);   // 読み直しだと、前に読んでいた場所へ戻る
      requested.length = 0; await page.goto(`${NEXT_BASE}/saved`);
      opened.push(await settle(p));
    }
    must(data(opened[0]).includes("/data/monument/all.json"), `碑の束を読んでいない（この検査が何も見ていない）: ${data(opened[0])}`);
    for (const paths of opened.slice(1)) must(paths.join() === opened[0].join(), `開いた場所で、要求が違う: ${data(opened[0])} ／ ${data(paths)}`);
    // 開いたまま、ほかの 2 か所を押す
    const pressed = [];
    for (const [n, p] of [[1, placeA], [2, placeB]]) {
      requested.length = 0; await rowOf(page, n).click();
      pressed.push(await settle(p));
    }
    must(pressed[0].join() === pressed[1].join(), `押した場所で、要求が違う: ${pressed[0]} ／ ${pressed[1]}`);
    must(!data(pressed[0]), `もう読めた物を、押すたびに頼んでいる: ${data(pressed[0])}`);
    return data(opened[0]);
  }, { async setup(page) {
    requested.length = 0; await watchEnd(page);
    page.on("request", (r) => { const u = new URL(r.url()); if (u.origin === NEXT_BASE && u.pathname !== "/api/events") requested.push(u.pathname + u.search); });
  } });
}

// 場所が、どこへ届くか。/privacy の文と合うことは、ほかの検査が見る。
{
  const J = "www.j-shis.bosai.go.jp", gsi = ["cyberjapandata.gsi.go.jp", "maps.gsi.go.jp"];
  const linkTarget = [];   // { 段, 宛先, 字, 本文 }
  let level = "";
  const carriesCoordinates = (text, p) => [p.lat, p.lon].some((n) => text.includes(n.toFixed(2)));
  const addressee = (name) => [...new Set(linkTarget.filter((r) => r.level === name && r.recipient !== "自分").map((r) => r.recipient))].sort().join(" ");
  add("開いただけで 1 件目が、押すとその場所が、国土地理院と J-SHIS にだけ届く", async (page) => {
    await loaded(page, placeA); await page.waitForTimeout(800);
    level = "押す"; await rowOf(page, 1).click(); await loaded(page, placeB);
    const guidance = page.locator('#reader a[href*="disaportal"]');
    await guidance.waitFor();
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(800);
    for (const [name, p] of [["開く", placeA], ["押す", placeB]]) {
      must(addressee(name) === [...gsi, J].sort().join(" "), `${name}: 宛先が違う: ${addressee(name)}`);
      const isListed = new Set(linkTarget.filter((r) => r.level === name && carriesCoordinates(r.text, p)).map((r) => r.recipient));
      must([...isListed].join() === J, `${name}: 緯度・経度が届いた先が違う: ${[...isListed]}`);
    }
    must(new URL(page.url()).search + new URL(page.url()).hash === "", `URL に何か載っている: ${page.url()}`);
    const own = linkTarget.filter((r) => r.recipient === "自分");
    must(own.length > 20, `自分のサイトへの要求を ${own.length} 本しか見ていない`);
    const telemetry = own.filter((r) => /\/api\/events/.test(r.text)).map((r) => JSON.parse(r.body));
    must(telemetry.length === 1 && telemetry[0].event_type === "page_load" && telemetry[0].metadata.page === "saved",
      `計測が 1 本でない: ${JSON.stringify(telemetry)}`);
    // 公式のハザードマップへは、押したときに初めて届く
    level = "案内";
    const [opened] = await Promise.all([page.waitForEvent("popup"), guidance.click()]);
    must(carriesCoordinates(opened.url(), placeB), `案内の行き先に場所が無い: ${opened.url()}`);
    await opened.close();
    return `${addressee("開く")} ／ 自分のサイトへ ${own.length} 本・座標 0・計測 1 本`;
  }, {
    async setup(page) {
      linkTarget.length = 0; level = "開く";
      await page.context().route(/disaportal\.gsi\.go\.jp/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "" }));
      await page.route((u) => u.hostname === J, (r) => r.fulfill({ status: 503, headers: openUp, body: "" }));   // 節は出る
      await page.route("**/*", async (r) => {
        const q = r.request(), u = new URL(q.url());
        linkTarget.push({ level, recipient: u.origin === NEXT_BASE ? "自分" : u.hostname, body: q.postData(),
          text: decodeURIComponent([q.url(), q.headers().referer ?? "", q.postData() ?? ""].join(" ")) });
        return u.pathname === "/api/events" ? r.fulfill({ status: 204, body: "" }) : r.fallback();
      });
    },
  });
}
