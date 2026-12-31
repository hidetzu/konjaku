// 実描画 — 地図の下地（描き方の差し替えと、画像へ戻る道）。
//
// 外の地図は 1 枚も読まない。偽物（basemap-fake.mjs）と、白でない絵だけを返す。
// 戻る道があると、下地が壊れていても画面は出る。だから「ベクトルで描けたこと」を、画素で直接見る。

import { NEXT_BASE, must, photoPng, eraRoute, ERA_TILE_IDS } from "./lib.mjs";
import { toFormation, toPhoto, leavePhoto } from "./next.mjs";
import { map, respondWith, tile, textOnly, annotation, building, addCopyOf } from "./basemap-fake.mjs";
import { placeAt, tilePosition } from "../map-math.mjs";

const SP = { width: 375, height: 667 }, isWide = { width: 1280, height: 800 };
const PATH = "/?ll=35.6553,139.7967";
const rightmostTile = Math.floor(tilePosition(139.7967, 35.6553, 16)[0] + (isWide.width - 400) / 2 / 256);   // 400 は左の板
const vector = "**/optimal_bvmap-v1.pmtiles", raster = "**/xyz/pale/**";

const waitFor = (page, fn, name) => page.waitForFunction(fn, null, { timeout: 15000 })
  .catch(() => { throw new Error(`${name}にならないまま 15 秒たった`); });
const rendered = async (page) => {
  await waitFor(page, () => {
    const t = [...document.querySelectorAll("[data-tile]")];
    return t.length > 0 && t.every((e) => e.dataset.state === "ok");
  }, "ベクトルで描けた状態");
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));   // 字は次のコマで置く
};
const backToRaster = (page) => waitFor(page, () => {
  const i = [...document.querySelectorAll('[data-layer="base"] img')];
  return i.length > 0 && i.every((e) => e.complete && e.naturalWidth) && !document.querySelector("[data-tile]");
}, "画像の地図に戻った状態");
// 2 枚の絵の、違う画素の数・外枠・色（前 → 後）
const differences = (page, before, after) => page.evaluate(async (twoTiles) => {
  const [a, b] = await Promise.all(twoTiles.map(async (s) => {
    const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const g = new OffscreenCanvas(i.width, i.height).getContext("2d"); g.drawImage(i, 0, 0);
    return g.getImageData(0, 0, i.width, i.height);
  }));
  const pointList = [];
  for (let i = 0; i < a.data.length; i += 4) {
    const [p, q] = [a, b].map((d) => d.data.slice(i, i + 3).join());
    if (p !== q) pointList.push({ x: i / 4 % a.width, y: Math.floor(i / 4 / a.width), color: `${p} → ${q}` });
  }
  if (!pointList.length) return "画素は同じ";
  const [x, y] = ["x", "y"].map((k) => pointList.map((t) => t[k]));
  return `${a.width}×${a.height} のうち ${pointList.length} 画素、x ${Math.min(...x)}〜${Math.max(...x)}・y ${Math.min(...y)}〜${Math.max(...y)}、色 ${[...new Set(pointList.map((t) => t.color))].slice(0, 4).join(" ／ ")}`;
}, [before, after].map((b) => b.toString("base64")));
const block = (page) => page.route(raster, (r) => r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
// タイルの真ん中から外れた 1 画素の色と、theme.css の色
const colorOf = (page) => page.evaluate(() => {
  const readValue = (n) => { const e = document.body.appendChild(document.createElement("i")); e.style.color = `var(--map-${n})`;
    const c = getComputedStyle(e).color; e.remove(); return c; };
  const pixels = [...document.querySelectorAll("[data-tile]")].map((c) =>
    `rgb(${[...copyOf(c).getImageData(40, 40, 1, 1).data].slice(0, 3).join(", ")})`);
  return { pixels: [...new Set(pixels)], water: readValue("water"), green: readValue("park") };
});
const lookUp = async (page, dx, beforeRelease = async () => {}) => {
  const p = await page.evaluate((dx) => {
    const m = document.getElementById("map");
    for (let y = 120; y < innerHeight - 90; y += 12) for (let x = 12; x < innerWidth - 12; x += 12)
      if (x + dx > 5 && x + dx < innerWidth - 5 && [0, dx].every((d) => m.contains(document.elementFromPoint(x + d, y)))) return { x, y };
    return null;
  }, dx);
  must(p, "引ける点が見つからない（この検査は何も見ていない）");
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y, { steps: 6 }); await beforeRelease(); await page.mouse.up();
};
// 成り立ちの塗り。どのタイルも、縦の帯に分けて塗る。null の帯は塗らない。帯は、タイルの x で替えられる
const paintByBand = (page, ofBand) => page.route(/experimental_landformclassification1/, (r) => {
  const [z, x, y] = r.request().url().match(/(\d+)\/(\d+)\/(\d+)\.geojson/).slice(1).map(Number), band = ofBand(x, z);
  const features = band.flatMap((code, i) => {
    const [west, north] = placeAt(x + i / band.length, y, z), [east, south] = placeAt(x + (i + 1) / band.length, y + 1, z);
    return code ? [{ type: "Feature", properties: { code }, geometry: { type: "Polygon", coordinates: [[[west, north], [east, north], [east, south], [west, south], [west, north]]] } }] : [];
  });
  return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ type: "FeatureCollection", features }) });
});

const eight = ["10101", "10701", "10501", "10202", "10301", "10401", "10601", "10801"];   // 広い幅の凡例は 6 つまで。それより多く

// 見るのは自前の描き方。basemap.js の「使う」を画像へ戻しているあいだも、同じ物を見る
const chooseRenderer = (page, name) => page.route("**/map/basemap.js", async (r) => {
  const original = await (await r.fetch()).text(), after = original.replace(/const basemapKind = "[^"]*";/, `const basemapKind = "${name}";`);
  must(original.includes("const basemapKind = "), "basemap.js に、描き方を決める行が無い");
  await r.fulfill({ contentType: "text/javascript", body: after });
});
const addCase = (name, setup, check, active = "selfHosted", viewport = SP) => ({ name, path: PATH, origin: NEXT_BASE, viewport,
  async setup(page) { await addCopyOf(page); await block(page); await chooseRenderer(page, active); await setup(page); }, check });
const credit = (page) => page.evaluate(() => ["attribText", "attribWhat"].map((id) => document.getElementById(id).textContent));
const creditIs = async (page, label, sentence) => {
  const r = await credit(page);
  must(r[0] === label && r[1] === sentence, `出典が違う: ${JSON.stringify(r)}`);
};
const ofVector = ["出典 国土地理院（加工）", "国土地理院最適化ベクトルタイルを加工して作成"];
const ofRaster = ["出典 国土地理院", "国土地理院の淡色地図"], ofPhoto = ["名前は、いまのもの　出典 国土地理院（加工）", "国土地理院最適化ベクトルタイルを加工して作成。国土地理院の空中写真"];
const showPhoto = async (page) => {
  await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });
  await toPhoto(page);
  await page.locator(".era").first().click();
};

export const CASES = [
  // 口だけを知っていれば、描き方を替えられる。中身の無い偽の描き方を差して、画面が動くかを見る
  addCase("下地: 別の描き方を差しても、画面が動く", (page) => page.route("**/map/basemap-vector.js", (r) => r.fulfill({
    contentType: "text/javascript", body: `globalThis.called = [];
      globalThis.KonjakuBasemapVector = { create: ({ changed }) => ({
        surface: Object.assign(document.createElement("b"), { id: "偽の面" }), text: Object.assign(document.createElement("b"), { id: "偽の字" }), credit: { sentence: "", isProcessed: false },
        render: (r) => called.push(["描く", r]), colorScheme: (v) => called.push(["色み", v]),
        getStatus: () => "ok", dispose: () => called.push(["片づける"]) }) };` })),
  async (page) => {
    await waitFor(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "答えが出た状態");
    const finalOne = (name) => page.evaluate((n) => globalThis.called.filter((c) => c[0] === n).at(-1)?.[1], name);
    const before = await finalOne("描く");
    const area = await page.evaluate(() => [document.getElementById("map").clientWidth, document.getElementById("map").clientHeight]);
    must(before?.z === 16 && before.w === area[0] && before.h === area[1], `渡した範囲が違う: ${JSON.stringify(before)} ／ 地図 ${area}`);
    await lookUp(page, -60);
    const after = await finalOne("描く");
    must(Math.abs(after.left - before.left - 60) <= 1, `60px 引いて、${after.left - before.left}px しか渡っていない`);
    const order = await page.evaluate(() => {
      const m = [...document.getElementById("map").children], spot = (id) => m.findIndex((e) => e.querySelector(`#${id}`));
      return [spot("偽の面"), m.findIndex((e) => e.dataset.layer === "paint"), spot("偽の字")];
    });
    must(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], `下から 面・塗り・字 の順になっていない: ${order}`);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.waitForTimeout(100);
    must(await finalOne("色み") === "dark", "暗い画面に替えたのに、描き方へ伝わっていない");
    must(await page.locator('[data-layer="base"] img').count() === 0, "読めているのに、画像の地図も出ている");
    return "範囲・60px の動き・重ね順・明暗が、口だけで渡る";
  }),

  addCase("下地: ベクトルで描け、画像の地図は読まない", (page) => page.route(vector, (r) => respondWith(r, map())),
  async (page, reqs) => {
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await rendered(page);
    const light = await colorOf(page);
    must(light.pixels.length === 1 && light.pixels[0] === light.water, `水の色で塗れていない: ${JSON.stringify(light)}`);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.waitForTimeout(200);
    const dark = await colorOf(page);
    must(dark.water !== light.water && dark.pixels[0] === dark.water, `暗い画面の色に塗り直していない: ${JSON.stringify(dark)}`);
    must(!reqs.some((u) => u.includes("/xyz/pale/")), "画像の地図も読みに行っている");
    await creditIs(page, ...ofVector);
    return `水 ${light.water} → 暗い画面で ${dark.water}`;
  }),

  // 目次から順に 3 回読む。1 回ずつは待てる長さなら、合わせて 4 秒を超えても待つ
  addCase("下地: 電波が弱くて合わせて 4 秒を超えても、進んでいるうちは画像に替えない", (page) => page.route(vector, async (r) => {
    await new Promise((ok) => setTimeout(ok, 2500));
    await respondWith(r, map()).catch(() => {});
  }), async (page) => {
    const begin = Date.now();
    await page.evaluate(() => { new MutationObserver(() => { if (document.querySelector('[data-layer="base"] img')) globalThis.rasterShown = true; })
      .observe(document.querySelector('[data-layer="base"]'), { childList: true, subtree: true }); });
    await rendered(page);
    must(!await page.evaluate(() => globalThis.rasterShown), "待つあいだに、画像の地図へ替えた");
    return `ベクトルのまま（見始めてから ${((Date.now() - begin) / 1000).toFixed(1)} 秒）`;
  }),

  // 絵の渡し方は 2 つ。どちらでも、塗り直したときに前の絵が残らない。縁の半端な画素は、重ねて描くと濃くなるので、全部の画素で比べる
  ...[["1 枚の絵として渡す", null], ["OffscreenCanvas が無い", () => { delete globalThis.OffscreenCanvas; }],
    ["OffscreenCanvas が 2d を返さない", () => { OffscreenCanvas.prototype.getContext = () => null; }]].map(([way, breakIt]) =>
    addCase(`下地: 明るさを替えて戻しても、広げたまま替えても、前の絵が残らない（${way}）`, async (page) => {
      if (breakIt) await page.addInitScript(breakIt);
      await page.route(vector, (r) => respondWith(r, map({ content: tile.slantedRiverAndBridge })));
    }, async (page) => {
      const cdp = await page.context().newCDPSession(page);
      const read = async (theme) => { await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme); await page.waitForTimeout(200);
        return page.evaluate(() => [...document.querySelectorAll("[data-tile], [data-water]")].map((c) => { const d = copyOf(c).getImageData(0, 0, c.width, c.height).data; let sum = 0, part = 0;
          for (let i = 0; i < d.length; i += 4) { sum = (sum * 31 + (d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3])) | 0; if (d[i + 3] && d[i + 3] < 255) part++; } return { sum, part }; })); };
      await rendered(page);
      await page.locator('#modes [data-mode="land"]').click();   // 水の絵も出る
      const isDirect = await page.evaluate(() => !!document.querySelector("[data-water]").getContext("2d"));
      must(isDirect === !!breakIt, `ねらった渡し方になっていない（この検査が何も見ていない）: じかに描く ${isDirect}`);
      const light = await read("light"), dark = await read("dark");
      must(light.every((v) => v.part > 100) && String(dark.map((v) => v.sum)) !== String(light.map((v) => v.sum)), `縁の半端な画素が無いか、塗り直していない（この検査が何も見ていない）: ${JSON.stringify([light, dark])}`);
      must(JSON.stringify(await read("light")) === JSON.stringify(light), "塗り直したら、前の絵が残っている");
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
      must(JSON.stringify(await read("dark")) === JSON.stringify(dark), "広げたまま塗り直したら、前の絵が残っている");
      must(!await page.locator('[data-layer="base"] img').count(), "読めているのに、画像の地図に替わった");
      return `${light.length} 枚`;
    })),

  // 手放した絵は 0×0。あとから届いた物を描くと、見えない所で大きさが戻り、積もっていく
  (() => {
    let isHeld = false, isDown = false, held = [];
    return addCase("下地: 画面の外へ出たタイルと、画像へ替えたあとの前の絵は手放し、あとから届いても描かない", (page) => {
      isHeld = isDown = false; held = [];
      return page.route(vector, (r) => (isDown ? r.abort() : isHeld ? held.push(r) : respondWith(r, map())));
    }, async (page) => {
      await rendered(page);
      await page.locator('#modes [data-mode="land"]').click();   // 水の絵も出る
      const keep = () => page.evaluate(() => { window.seenTiles ??= new Set(); for (const c of document.querySelectorAll("[data-tile], [data-water]")) seenTiles.add(c); });
      const left = () => page.evaluate(() => { const gone = [...seenTiles].filter((c) => !c.isConnected); return { n: gone.length, waiting: gone.filter((c) => c.dataset.state === "pending").length, water: gone.filter((c) => c.dataset.water).length, kept: gone.filter((c) => c.width || c.height).length }; });
      await keep(); isHeld = true;
      for (let i = 0; i < 3; i++) { await lookUp(page, -200); await keep(); }   // 読み終わる前に、外へ出す
      for (let i = 0; i < 4; i++) { await lookUp(page, 200); await keep(); }
      const before = await left();
      isHeld = false; for (const r of held) await respondWith(r, map()).catch(() => {});
      await page.waitForTimeout(800);
      const after = await left();
      must(before.waiting > 0, `読んでいる途中で外へ出たタイルが無い（この検査が何も見ていない）: ${JSON.stringify(before)}`);
      must(!before.kept && !after.kept, `外へ出たタイルの絵を、手放していないか、あとから描いた: ${JSON.stringify([before, after])}`);
      await keep(); isDown = true;
      for (let i = 0; i < 8; i++) await lookUp(page, -200);
      await backToRaster(page);
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
      for (const m of ["map", "land", "map"]) await page.locator(`#modes [data-mode="${m}"]`).click();
      await page.waitForTimeout(500);
      const end = await left();
      must(end.n > after.n && end.water > after.water && !end.kept, `画像の地図へ替えたのに、前の絵を手放していない: ${JSON.stringify(end)}`);
      return `手放した ${end.n} 枚、うち読んでいる途中 ${after.waiting} 枚`;
    });
  })(),

  // 水の絵は、下地とは別の番で描く。その番を止めておき、待つあいだに片方だけが見えないことと、待つあいだに替わった物が残らないこと
  ...[["そのまま待つ", async () => {}],
    ["「地図」へ替える", (page) => page.locator('#modes [data-mode="map"]').click()],
    ["「地図」へ替えて戻す", async (page) => { for (const m of ["map", "land"]) await page.locator(`#modes [data-mode="${m}"]`).click(); }],
    ["明るさを替える", (page) => page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"))],
    ["画面の外へ出す", async (page) => { for (let i = 0; i < 6; i++) await lookUp(page, 200); }],
    ["画像の地図へ替わる", async (page) => { page.isVectorDown = true; for (let i = 0; i < 8; i++) await lookUp(page, -200); await backToRaster(page); }],
  ].map(([name, act]) => addCase(`下地: 新しいタイルは、水の絵がそろってから一緒に見せる（待つあいだに: ${name}）`, async (page) => {
    await page.addInitScript(() => {
      window.heldTurns = []; window.isHolding = false;
      const post = scheduler.postTask.bind(scheduler);
      scheduler.postTask = (run, options) => (window.isHolding && options?.priority === "background" ? (heldTurns.push(run), Promise.resolve()) : post(run, options));
    });
    await page.addInitScript(() => { window.made = []; const make = document.createElement.bind(document); document.createElement = (name, ...rest) => { const e = make(name, ...rest); if (name === "canvas") made.push(e); return e; }; });
    await page.route(vector, (r) => (page.isVectorDown ? r.abort() : respondWith(r, map({ content: tile.slantedRiverAndBridge }))));
  }, async (page) => {
    await rendered(page); await page.locator('#modes [data-mode="land"]').click();
    const goTurn = () => page.evaluate(async () => { for (const run of heldTurns.splice(0)) run(); await new Promise((ok) => setTimeout(ok, 100)); });
    const read = () => page.evaluate(() => { const seen = (c) => !!c && c.checkVisibility({ visibilityProperty: true }), sum = (c) => { const d = copyOf(c).getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i++) n = (n * 31 + d[i]) | 0; return n; };
      const all = [...document.querySelectorAll("[data-tile]")].map((c) => { const water = document.querySelector(`[data-water="${c.dataset.tile}"]`); return { key: c.dataset.tile, state: c.dataset.state, base: seen(c) && c.width > 300 && sum(c), water: seen(water) && sum(water), waters: document.querySelectorAll(`[data-water="${c.dataset.tile}"]`).length }; });
      return { all, waters: document.querySelectorAll("[data-water]").length, ready: all.filter((t) => t.state === "ok") }; });
    await page.evaluate(() => { isHolding = true; });
    for (let i = 0; i < 4 && !await page.evaluate(() => heldTurns.length); i++) { await lookUp(page, -200); await page.waitForTimeout(200); }
    await goTurn();   // 下地を描く番だけを通す
    const waiting = await read(), late = waiting.all.filter((t) => t.state === "pending").map((t) => t.key);
    must(late.length && await page.evaluate(() => heldTurns.length), `水の絵を待つタイルが無い（この検査が何も見ていない）: ${JSON.stringify(waiting.all)}`);
    must(waiting.all.every((t) => !!t.base === !!t.water), `下地か水の、片方だけが見えている: ${JSON.stringify(waiting.all)}`);
    await act(page);
    await page.evaluate(() => { isHolding = false; }); await goTurn();
    // 手放した絵は 0×0 で、待っていた番が来ても、新しい絵を作らない
    const stray = () => page.evaluate(() => made.filter((c) => (c.dataset.tile || c.dataset.water) && !c.isConnected).map((c) => `${c.dataset.tile ? "下地" : "水"} ${c.width}`));
    must((await stray()).every((c) => c.endsWith(" 0")), `片づけた絵が残っている: ${await stray()}`);
    if (name === "画像の地図へ替わる") {
      must(!await page.locator("[data-tile], [data-water]").count(), "画像の地図へ替わったのに、前の絵が残っている");
      return `待った ${late.length} 枚`;
    }
    await rendered(page); await page.waitForTimeout(300);
    const end = await read();
    must(end.all.every((t) => t.base) && new Set(end.all.map((t) => t.base)).size === 1, `下地が見えないか、前の色の絵が残っている: ${JSON.stringify(end.all)}`);
    must(name === "「地図」へ替える" ? !end.waters : end.waters === end.all.length && new Set(end.all.map((t) => t.water)).size === 1 && end.all[0].water, `水の絵が、余っているか、足りないか、前の色のまま: ${JSON.stringify(end)}`);
    must(name !== "画面の外へ出す" || late.some((k) => !end.all.some((t) => t.key === k)), "待つあいだに外へ出たタイルが無い（この検査が何も見ていない）");
    return `待った ${late.length} 枚、いま ${end.all.length} 枚`;
  })),

  // 読めたうえで「この場所のタイルは無い」（遠い海など）。画像へ戻すと、無いことと読めないことが混ざる
  addCase("下地: データに無い場所は「読めない」にしない", (page) => page.route(vector, (r) => respondWith(r, map({ zoom: [13] }))),
  async (page) => {
    await waitFor(page, () => { const t = [...document.querySelectorAll("[data-tile]")];
      return t.length > 0 && t.every((e) => e.dataset.state !== "pending"); }, "読み終えた状態");
    const r = await page.evaluate(() => ({ getStatus: [...new Set([...document.querySelectorAll("[data-tile]")].map((e) => e.dataset.state))],
      raster: document.querySelectorAll('[data-layer="base"] img').length }));
    must(r.getStatus.join() === "absent" && r.raster === 0, `無い場所の扱いが違う: ${JSON.stringify(r)}`);
    return "無い、のまま。画像へは戻さない";
  }),

  ...[
    ["断られる", (r) => r.fulfill({ status: 503, body: "" })],
    ["通信が切れる", (r) => r.abort()],
    ["返事が来ない", () => {}],
    ["知っている層が 1 つも無い", (r) => respondWith(r, map({ content: tile.unknownLayer }))],
    ["地図のファイルでない物が返る", (r) => respondWith(r, Buffer.alloc(1 << 16, "<p>"))],
    ["ファイルの版が返らない", (r) => respondWith(r, map(), null)],
    ["ファイルが読むたびに替わる", ((n) => (r) => respondWith(r, map(), `"${n++}"`))(0)],
  ].map(([name, perform]) => addCase(`下地: ${name}と、画像の地図に戻る`, (page) => page.route(vector, perform),
  async (page) => {
    await backToRaster(page);
    const n = await page.evaluate(() => document.querySelector('[data-layer="base-text"]').childElementCount);
    must(n === 0, "画像へ戻したのに、前の描き方の字が残っている");
    await creditIs(page, ...ofRaster);
    return "画像の地図が出て、ベクトルの面と字は残らない。出典も「加工」と言わない";
  })),

  // 読む部品（vendor/vector-tile-reader.js）だけが届かない。ページの誤りが 1 つでも出れば、流す側が落とす
  ...[SP, isWide].map((viewport) => {
    let stopped = 0;
    return addCase(`下地: 地図データを読む部品が届かなくても、画像の地図と答えが出る（${viewport.width}px）`, (page) => {
      stopped = 0;
      return page.route("**/vendor/vector-tile-reader.js", (r) => { stopped++; return r.abort(); });
    }, async (page, reqs) => {
      must(stopped > 0 && await page.evaluate(() => !globalThis.VTRead), "読む部品が届いている（この検査は何も見ていない）");
      await backToRaster(page);
      await page.waitForFunction(() => !document.getElementById("share").hidden, null, { timeout: 20000 });
      must((await page.locator("#gloss").textContent()).trim().length > 2, "答えの字が出ていない");
      must(!reqs.some((u) => u.includes("optimal_bvmap")), "読む部品が無いのに、ベクトルのデータを読みに行っている");
      await creditIs(page, ...ofRaster);
      return "画像の地図と答えが出る";
    }, "selfHosted", viewport);
  }),

  // はじめは描けていて、動かした先で読めなくなる
  ...[["断られる", (r) => r.fulfill({ status: 503, body: "" })], ["返事が来ない", () => {}]].map(([name, perform]) => {
    let stopped = false, afterStop = 0;
    return addCase(`下地: 開いているあいだに${name}ようになると、画像の地図に戻る`, (page) => {
      stopped = false; afterStop = 0;
      return page.route(vector, (r) => (stopped ? (afterStop++, perform(r)) : respondWith(r, map())));
    }, async (page) => {
      await rendered(page);
      stopped = true;
      for (let i = 0; i < 4; i++) await lookUp(page, -200);
      await backToRaster(page);
      must(afterStop > 0, "動かした先を読んでいない（この検査は何も見ていない）");
      return "動かした先で読めなくなっても、画面の下地は全部、画像に替わる";
    });
  }),

  // 画像の地図には、上に出し直す水の絵が無い。灰色にすると、川と海の青まで消える
  ...["開いたときから読めない", "見ているあいだに読めなくなる"].map((when) => {
    const midway = when.startsWith("見て");
    let stopped = false;
    return addCase(`成り立ち: 画像の地図では、下地を灰色にしない（${when}）`, (page) => {
      stopped = !midway;
      return page.route(vector, (r) => (stopped ? r.fulfill({ status: 503, body: "" }) : respondWith(r, map())));
    }, async (page) => {
      const readFilter = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-layer="base"]')).filter);
      await (midway ? rendered : backToRaster)(page); await toFormation(page);
      if (midway) {
        must(await readFilter() === "grayscale(1)", "ベクトルの下地が灰色でない（この検査は何も見ていない）");
        stopped = true;
        for (let i = 0; i < 4; i++) await lookUp(page, -200);
        await backToRaster(page);
      }
      must(await readFilter() === "none", "画像の地図が灰色になり、川と海の青も消えている");
      await page.locator('.tabs__item[data-mode="meiji"]').click();
      await waitFor(page, () => document.querySelector('.tabs__item[data-mode="meiji"]').getAttribute("aria-pressed") === "true", "明治期を選んだ状態");
      must(await readFilter() === "grayscale(1)", "明治期で、画像の地図が灰色になっていない");
      return "成り立ちは青いまま、明治期は灰色";
    });
  }),

  // 開いたまま、配信元のファイルが差し替わる。前の目次の場所には、新しいファイルでは別の所の絵が在る
  (() => {
    let version = 0, lead = 0;
    const beforeItem = map(), afterItem = map({ before: Buffer.concat([tile.green, Buffer.alloc(tile.waterAndText.length - tile.green.length)]) });
    return addCase("下地: 開いているあいだにファイルが差し替わっても、別の所の絵を出さない", (page) => {
      version = lead = 0;
      return page.route(vector, (r) => {
        if (/bytes=0-/.test(r.request().headers().range)) lead++;
        return respondWith(r, version ? afterItem : beforeItem, `"${version}"`);
      });
    }, async (page) => {
      await rendered(page);
      const before = await page.locator("[data-tile]").evaluateAll((a) => a.map((e) => e.dataset.tile)), beforeHead = lead;
      version = 1;
      for (let i = 0; i < 4; i++) await lookUp(page, -200);
      await waitFor(page, () => [...document.querySelectorAll("[data-tile]")].every((e) => e.dataset.state !== "pending"), "読み終えた状態");
      const after = await page.locator("[data-tile]").evaluateAll((a) => a.map((e) => e.dataset.tile));
      must(after.some((k) => !before.includes(k)), "新しいタイルを読んでいない（この検査は何も見ていない）");
      const c = await colorOf(page);
      must(!c.pixels.includes(c.green), "前の目次で新しいファイルを読み、別の所の絵を出している");
      must(c.pixels.join() === c.water && lead > beforeHead, `目次を読み直して描けていない: ${JSON.stringify(c)} ／ 目次 ${beforeHead} → ${lead} 回`);
      return `目次を読み直した（${beforeHead} → ${lead} 回）`;
    });
  })(),

  addCase("下地: 地名の字が、塗りより上に描かれる", (page) => page.route(vector, (r) => respondWith(r, map())),
  async (page) => {
    await rendered(page);
    const n = await page.evaluate(() => {
      const c = document.querySelector('[data-layer="base-text"] canvas'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n;
    });
    must(n > 100, `字の層に、字が描かれていない（色の付いた画素 ${n}）`);
    return `字の層に ${n} 画素`;
  }),

  // 何を選び、どこに置くかは test/unit/basemap-vector.test.mjs が見る。ここは、決めた色で描かれることだけ
  addCase("下地: 建物、記号、国道の番号、橋と通称の名が、決めた色で描かれる", (page) => page.route(vector, (r) => respondWith(r, map({ content: Buffer.concat([
    building(180, 180, 60),
    annotation([[200, 300, 3232], [260, 300, 3231], [320, 300, 3213], [380, 300, 3218], [200, 360, 2901, "159"], [300, 360, 413, "偽物橋"], [400, 360, 220, "偽物森"]])]) }))),
  async (page) => {
    await rendered(page);
    const n = await page.evaluate((lookTarget) => {
      const e = document.body.appendChild(document.createElement("i"));
      const output = {}, text = document.querySelector('[data-layer="base-text"] canvas');
      for (const [name, colorName, x, y] of lookTarget) {
        e.style.color = `var(--map-${colorName})`;
        const colors = getComputedStyle(e).color.match(/\d+/g).map(Number);
        // どのタイルも同じ絵。画面の外のものもあるので、いちばん多い所を取る
        output[name] = Math.max(...[...document.querySelectorAll("[data-tile]")].map((t) => {
          const c = colorName === "building" ? t : text, k = c.width / c.clientWidth, a = t.getBoundingClientRect(), b = c.getBoundingClientRect();
          const d = copyOf(c).getImageData((a.x - b.x + x - 12) * k, (a.y - b.y + y - 12) * k, 24 * k, 24 * k).data;
          let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && colors.every((v, j) => Math.abs(d[i + j] - v) < 3)) n++;
          return n;
        }));
      }
      e.remove();
      return output;
    }, [["寺", "symbol", 200, 300], ["神社", "symbol", 260, 300], ["学校", "symbol", 320, 300], ["郵便局", "symbol", 380, 300],
      ["番号の地", "number", 200, 360], ["番号の字", "number-ink", 200, 356], ["橋", "bridge", 300, 360], ["通称", "town", 400, 360], ["建物", "building", 210, 210]]);
    must(Object.values(n).every((v) => v > 5), `描かれていない物がある（その色の画素の数）: ${JSON.stringify(n)}`);
    return JSON.stringify(n);
  }),

  // PATH の場所は、縮尺 16 の世界を 512px に区切ったマスの (310.4, 114.5) px。札は、印の 24px 上
  //   境目の輪は、器の中に黒い丸を置いて見る。印の 90px 左
  ...[["「ここ」の印", ".me", 114.5], ["「ここ」の札", ".me-label", 90.5], ["境目の印", ".edge-mark > b", 114.5, 90]].map(([name, sel, y, left = 0]) =>
    addCase(`下地: ${name}に、地名の字を重ねない`, (page) => page.route(vector, (r) => respondWith(r, map({ content: textOnly(310.4 - left, y) }))),
    async (page) => {
      await rendered(page);
      await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });   // 板が伸びきって、印が止まるまで
      if (left) {
        await page.evaluate(() => document.querySelector(".edge-mark").append(document.createElement("b")));
        await page.addStyleTag({ content: `${sel}{position:absolute;width:20px;height:20px;border-radius:50%;transform:translate(-50%,-50%);left:calc(50% - ${left}px);top:var(--aim-y);background:#000}` });
      }
      await page.addStyleTag({ content: "#map > .layer:not([data-layer=\"base-text\"]),[data-layer=\"paint\"],#bottom,#bar{visibility:hidden!important}" });
      // 印の中の字は、下の層を消しただけで縁の色が変わる（字のなめらかさの付け方が替わる）。透明にして、地の色だけで比べる
      await page.addStyleTag({ content: `${sel}{color:transparent!important}` });
      const measure = () => page.evaluate((s) => {
        const b = document.querySelector(s).getBoundingClientRect(), c = document.querySelector('[data-layer="base-text"] canvas');
        const k = c.width / c.clientWidth, d = c.getContext("2d").getImageData(b.x * k, (b.y - c.getBoundingClientRect().y) * k, b.width * k, b.height * k).data;
        let text = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) text++;
        return { text, clip: { x: b.x + b.width / 2 - 6, y: b.y + b.height / 2 - 5, width: 12, height: 10 } };
      }, sel);
      const capture = async (clip, showText) => {
        await page.evaluate((v) => document.querySelector('[data-layer="base-text"]').style.setProperty("visibility", v, "important"), showText ? "visible" : "hidden");
        return page.screenshot({ clip });
      };
      // 答えが遅れて届くと、板が伸びて印が動く。字を出す・消す・出すと撮り、前後の「出す」が同じ回（何も動いていない回）だけで決める
      for (let i = 0; i < 40; i++) {
        const { text, clip } = await measure();
        const [before, absent, after] = [await capture(clip, true), await capture(clip, false), await capture(clip, true)];
        if (text <= 50 || !before.equals(after) || JSON.stringify((await measure()).clip) !== JSON.stringify(clip)) { await page.waitForTimeout(250); continue; }
        if (!before.equals(absent)) throw new Error(`地名の字が、${name}の上に描かれている: ${await differences(page, before, absent)}`);
        return "字は下に入る";
      }
      throw new Error(`${name}の所に地名の字が来て、画面が止まる回が無い（この検査は何も見ていない）`);
    })),

  addCase("成り立ちの塗り: タイルの境に、線が出ない", (page) => paintByBand(page, () => ["10101"]), async (page) => {
    await toFormation(page);
    const inspect = () => page.evaluate(() => {
      const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let faint = 0; for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) faint++;
      return { faint, all: d.length / 4 };
    });
    let r = await inspect();
    for (let i = 0; i < 50 && r.faint > r.all / 20; i++) { await page.waitForTimeout(200); r = await inspect(); }
    must(r.faint <= r.all / 20, `塗れていない（この検査は何も見ていない）: ${JSON.stringify(r)}`);
    must(r.faint === 0, `タイルの境に、薄い画素が ${r.faint} 個ある`);
    return `${r.all} 画素に、むらが無い`;
  }),

  addCase("成り立ちの凡例: 出す種類の数は、CSS が決めた数に従う", (page) => paintByBand(page, () => eight), async (page) => {
    const readLegend = () => page.evaluate(() => ({ kinds: [...document.querySelectorAll("#legend li:not(.legend__more) span:not(.here__mark)")].flatMap((e) => e.textContent.split("、")).length, more: document.querySelector(".legend__more")?.textContent ?? "" }));
    const redraw = async () => { await leavePhoto(page); await toFormation(page); await waitFor(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態"); };
    await rendered(page); await redraw();
    const usual = await readLegend();
    must(usual.kinds === 6, `広い幅の凡例が 6 種でない: ${JSON.stringify(usual)}`);
    // CSS の数だけを替える。スクリプトが数を自分で持っていれば、ついてこない
    await page.addStyleTag({ content: '#app #legend::before{content:"4" !important}' }); await redraw();
    const fewer = await readLegend();
    must(fewer.kinds === 4 && fewer.more !== usual.more, `CSS の数を 4 にしても、凡例が変わらない: ${JSON.stringify(fewer)}`);
    return `${usual.kinds} 種（${usual.more}）→ ${fewer.kinds} 種（${fewer.more}）`;
  }, "selfHosted", isWide),
  addCase("成り立ちの一覧: 開いたまま動かすと、区分も「白い所は」も新しい場所のものになる",
    // 初めに見えている右端のタイルより東だけ、旧水部と、塗らない帯がある
    (page) => paintByBand(page, (x, z) => (z === 16 && x > rightmostTile ? ["10904", null] : eight)),
    async (page) => {
      const inspect = () => page.evaluate(() => ({ landClass: document.getElementById("sheetList").textContent, white: !document.getElementById("sheetState").hidden }));
      await rendered(page); await toFormation(page);
      await waitFor(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      await page.locator(".legend__more button").click();
      const before = await inspect();
      must(/山地斜面等/.test(before.landClass) && !/旧水部/.test(before.landClass) && !before.white, `動かす前の一覧が違う: ${JSON.stringify(before)}`);
      await lookUp(page, -300);
      await page.waitForTimeout(1500);
      const after = await inspect();
      must(/旧水部/.test(after.landClass) && after.white, `動かしたあとの一覧が、新しい場所のものにそろわない: ${JSON.stringify(after)}`);
      // 動いた先で「ほか n 種」が消えていても、閉じた人の居場所は残る
      const whereabouts = await page.evaluate(() => { document.querySelector(".legend__more").remove(); document.getElementById("sheetClose").focus();
        dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return { closed: document.getElementById("sheet").hidden, spot: document.activeElement.id }; });
      must(whereabouts.closed && whereabouts.spot === "card", `閉じたあとの居場所が無い: ${JSON.stringify(whereabouts)}`);
      return "一緒に替わる";
    }, "selfHosted", isWide),

  // 読めなかった所も白い。「まだ分類されていません」と言うと、読めなかったことが、分類の無い土地に見える
  ...[["読めないタイルが在る", true], ["タイルの地図が無い（404）", false]].map(([label, isUnread]) =>
    addCase(`成り立ちの色: ${label}とき、白い所のわけを${isUnread ? "「読み込めませんでした」" : "「まだ分類されていません」"}と言う`, async (page) => {
      await paintByBand(page, () => eight);
      page.missCount = 0;
      await page.route(/experimental_landformclassification1\/16\//, (r) => {
        if (Number(r.request().url().match(/16\/(\d+)\//)[1]) !== rightmostTile) return r.fallback();
        page.missCount++;
        return isUnread ? r.abort() : r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
      });
    }, async (page) => {
      const UNREAD = "地形分類の一部を、うまく読み込めませんでした";
      await rendered(page); await toFormation(page);
      await waitFor(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      must(page.missCount, "差し替えたタイルを頼んでいない（この検査が何も見ていない）");
      const legend = await page.evaluate(() => document.getElementById("legend").textContent);
      must(legend.includes(UNREAD) === isUnread, `色の説明が違う: ${legend}`);
      await page.locator(".legend__more button").click();
      const note = await page.evaluate(() => { const e = document.getElementById("sheetState"); return e.checkVisibility() ? e.textContent : ""; });
      must(note === (isUnread ? UNREAD : "白い所は、まだ分類されていません"), `一覧の字が違う: 「${note}」`);
      return note;
    }, "selfHosted", isWide)),

  ...[["狭い幅", SP], ["広い幅", isWide]].map(([name, width]) => addCase(`成り立ちの一覧: ほかの見かたに替えると閉じる（${name}）`, (page) => paintByBand(page, () => [...eight, null]), async (page) => {
    await rendered(page);
    for (const m of ["map", "meiji", "photo", "near"]) {
      await toFormation(page);
      await waitFor(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      // 一覧は帯の上に重なるので、指では押せない。キーボードで帯へ移った人の道を見る
      await page.evaluate(() => document.querySelector(".legend__more button").click());
      must(await page.locator("#sheetState").isVisible(), "一覧に「白い所は」が出ていない（この検査は何も見ていない）");
      await page.locator(`.tabs__item[data-mode="${m}"]`).press("Enter");
      await page.waitForTimeout(400);
      must(!await page.locator("#sheet").isVisible(), `${m} に替えても、成り立ちの一覧が残っている`);
    }
    return "4 つとも閉じる";
  }, "selfHosted", width)),

  // 画素の読み返しは重い。引くたびに読むと引っかかるので、使う一覧を開いたときだけ読む
  ...[["塗れていない所があるとき", null, true], ["全部塗れているとき", "10904", false]].map(([name, edgeBand, isWhite]) =>
    addCase(`成り立ちの塗り: 引いているあいだ画素を読み返さず、止まれば塗りも凡例もそろう（${name}）`, async (page) => {
      await page.addInitScript(() => {
        const original = CanvasRenderingContext2D.prototype.getImageData;
        window.readbacks = 0;
        CanvasRenderingContext2D.prototype.getImageData = function (...a) { if (this.canvas.dataset.layer === "paint") window.readbacks++; return original.apply(this, a); };
      });
      await paintByBand(page, () => ["10101", "10701", "10501", "10202", edgeBand]);
    }, async (page) => {
      await rendered(page);
      await toFormation(page);
      await waitFor(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });   // 板が伸びきるまで
      await page.waitForTimeout(600);
      const inspect = () => page.evaluate(() => ({ fill: document.querySelector('[data-layer="paint"]').toDataURL(), legend: document.getElementById("legend").textContent, loadedCount: window.readbacks }));
      const before = await inspect();
      let stopped;
      // 40px なら「ここ」は同じ帯の中。帯が替わると、凡例の「（ここ）」も替わる
      await lookUp(page, -40, async () => { await page.waitForTimeout(400); stopped = await inspect(); });
      await page.waitForTimeout(1500);
      const after = await inspect();
      must(stopped.fill !== before.fill, "引いても塗りが動いていない");
      must(stopped.fill === after.fill && stopped.legend === after.legend, "指を離さずに止めたとき、塗りか凡例が、離したあとと違う");
      must(after.loadedCount === 0, `一覧を開く前に、塗りの画素を ${after.loadedCount} 回読み返している`);
      await page.evaluate(() => document.querySelector(".legend__more button").click());   // 狭い画面では、畳んだ中に入る
      const r = await page.evaluate(() => { const e = document.getElementById("sheetState"); return { isShown: !e.hidden, text: e.textContent, loadedCount: window.readbacks }; });
      must(r.isShown === isWhite && /白い所は/.test(r.text) === isWhite, `一覧の「白い所は」が合わない: ${JSON.stringify(r)}`);
      must(r.loadedCount === 1, `一覧を開いて、画素を ${r.loadedCount} 回読んだ`);
      return isWhite ? "一覧に「白い所は」が出る" : "「白い所は」は出ない";
    })),

  // どの名を重ねるかは test/unit/basemap-vector.test.mjs が見る。ここは、描かれることと、いまの名だと言うこと
  addCase("下地: 昔の写真には、いまの町の名だけを重ね、「いまのもの」と言う", (page) => page.route(vector, (r) => respondWith(r, map({ content:
    annotation([[300, 360, 413, "偽物橋"], [400, 360, 220, "偽物森"]]) }))),
  async (page) => {
    await rendered(page);
    const countPixels = () => page.evaluate(() => {
      const e = document.body.appendChild(document.createElement("i")), c = document.querySelector('[data-layer="base-text"] canvas');
      const d = c.checkVisibility() ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
      const r = ["bridge", "town"].map((n) => { e.style.color = `var(--map-${n})`;
        const rgb = getComputedStyle(e).color.match(/\d+/g).map(Number); let count = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && rgb.every((v, j) => Math.abs(d[i + j] - v) < 3)) count++;
        return count; });
      e.remove(); return { bridge: r[0], town: r[1] };
    });
    const before = await countPixels();
    must(before.bridge > 5 && before.town > 5, `写真を出す前に、両方の名が出ていない: ${JSON.stringify(before)}`);
    await showPhoto(page);
    await waitFor(page, () => !document.querySelector('[data-layer="photo"]').hidden, "写真を出した状態");
    const during = await countPixels(), label = (await credit(page))[0];
    must(during.bridge === 0 && during.town > 5, `写真に重ねる名が違う: ${JSON.stringify(during)}`);
    must(label.startsWith("名前は、いまのもの"), `いまの名だと言っていない: ${label}`);
    await leavePhoto(page);
    must((await countPixels()).bridge > 5 && !/いまのもの/.test((await credit(page))[0]), "写真をやめても、地図の名が戻らない");
    return `写真の上は、町 ${during.town} 画素・橋 0`;
  }),

  addCase("下地: 出典は、いま見えている物に替わる", async (page) => {
    let hold = true;
    globalThis.letGo = () => { hold = false; };
    await page.route(vector, (r) => respondWith(r, map()));
    for (const id of ERA_TILE_IDS) await page.route(eraRoute(id), async (r) => {
      while (hold) await new Promise((ok) => setTimeout(ok, 50));
      await r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }).catch(() => {});
    });
  }, async (page) => {
    await rendered(page);
    await creditIs(page, ...ofVector);
    setTimeout(globalThis.letGo, 3000);   // 年代が在るかも、同じタイルを読んで決める
    await showPhoto(page);
    await waitFor(page, () => { const i = [...document.querySelectorAll('[data-layer="photo"] img')];
      return i.length > 0 && i.every((e) => e.complete && e.naturalWidth); }, "写真が届いた状態");
    await creditIs(page, ...ofPhoto);
    await leavePhoto(page);
    await waitFor(page, () => !document.getElementById("attribWhat").textContent.includes("写真"), "写真をやめた状態");
    await creditIs(page, ...ofVector);
    return "ベクトル → 写真（重ねた名の元も言う） → ベクトル";
  }),

  addCase("下地: 出典を押すと、使った資料と一覧への道が出る", (page) => page.route(vector, (r) => respondWith(r, map())),
  async (page) => {
    await rendered(page);
    const sheet = page.locator(".attrib__panel"), label = page.locator(".attrib__btn");
    must(!await sheet.isVisible(), "押す前から出ている");
    // 答えと年代が届くと、下の板が伸びて札も動く。落ち着いてから測る
    await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });
    await page.waitForTimeout(600);
    const before = await label.boundingBox();
    await label.click();
    must(await sheet.isVisible() && (await sheet.innerText()).includes(ofVector[1]), "押しても、使った資料が出ない");
    const r = await page.evaluate(() => {
      const b = document.querySelector(".attrib__panel").getBoundingClientRect(), a = document.querySelector(".attrib__link"), q = a.getBoundingClientRect();
      return { inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0, linkTarget: a.href, height: q.height,
        pressable: a.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)) };
    });
    must(r.inside && r.pressable && r.height >= 44 && r.linkTarget.startsWith("https://maps.gsi.go.jp/"), `一覧への道を押せない: ${JSON.stringify(r)}`);
    const after = await label.boundingBox();
    must(before.x === after.x && before.y === after.y, "開いたら、出典の札が動いた");
    await page.keyboard.press("Escape");
    must(!await sheet.isVisible(), "Esc で閉じない");
    await label.click(); await lookUp(page, -40);
    must(!await sheet.isVisible(), "地図を触っても閉じない");
    return "上へ開き、Esc と地図で閉じる";
  }),

  addCase("下地: 1 行を「画像」に替えると、いままでの地図になる", async (page) => {
    await page.route(vector, (r) => respondWith(r, map()));
    for (const id of ERA_TILE_IDS) await page.route(eraRoute(id), (r) => r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
  },
  async (page, reqs) => {
    await backToRaster(page);
    must(!reqs.some((u) => u.includes("optimal_bvmap")), "画像に替えたのに、ベクトルのタイルを読んでいる");
    await creditIs(page, ...ofRaster);
    // 名が別に無いので、重ねない。写真が全部を覆えば写真だけ、1 枚でも欠ければ、見えている下地の出典も言う
    await showPhoto(page);
    await waitFor(page, () => { const i = [...document.querySelectorAll('[data-layer="photo"] img')];
      return i.length > 0 && i.every((e) => e.complete && e.naturalWidth); }, "写真が届いた状態");
    await creditIs(page, ofRaster[0], "国土地理院の空中写真");
    await page.evaluate(() => { document.querySelector('[data-layer="photo"] img').src = "data:image/png,x"; });
    await waitFor(page, () => document.getElementById("attribWhat").textContent.includes("淡色地図"), "写真が欠けて、下地の出典も言う状態");
    return "ベクトルは 1 本も読まない";
  }, "raster"),
];
