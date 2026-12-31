// 実描画 — 地図の下地（描き方の差し替えと、画像へ戻る道）。
//
// 外の地図は 1 枚も読まない。偽物（basemap-fake.mjs）と、白でない絵だけを返す。
// 戻る道があると、下地が壊れていても画面は出る。だから「ベクトルで描けたこと」を、画素で直接見る。

import { NEXT_BASE, must, photoPng, eraRoute, ERA_TILE_IDS } from "./lib.mjs";
import { 成り立ちへ, 写真へ, 写真をやめる } from "./next.mjs";
import { 地図, 返す, タイル, 字だけ, 注記, 建物, addCopyOf } from "./basemap-fake.mjs";
import { placeAt, tilePosition } from "../map-math.mjs";

const SP = { width: 375, height: 667 }, 広い = { width: 1280, height: 800 };
const PATH = "/?ll=35.6553,139.7967";
const 右端のタイル = Math.floor(tilePosition(139.7967, 35.6553, 16)[0] + (広い.width - 400) / 2 / 256);   // 400 は左の板
const ベクトル = "**/optimal_bvmap-v1.pmtiles", 画像 = "**/xyz/pale/**";

const 待つ = (page, fn, 名) => page.waitForFunction(fn, null, { timeout: 15000 })
  .catch(() => { throw new Error(`${名}にならないまま 15 秒たった`); });
const 描けた = async (page) => {
  await 待つ(page, () => {
    const t = [...document.querySelectorAll("[data-tile]")];
    return t.length > 0 && t.every((e) => e.dataset.state === "ok");
  }, "ベクトルで描けた状態");
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));   // 字は次のコマで置く
};
const 画像に戻った = (page) => 待つ(page, () => {
  const i = [...document.querySelectorAll('[data-layer="base"] img')];
  return i.length > 0 && i.every((e) => e.complete && e.naturalWidth) && !document.querySelector("[data-tile]");
}, "画像の地図に戻った状態");
// 2 枚の絵の、違う画素の数・外枠・色（前 → 後）
const 違い = (page, 前, 後) => page.evaluate(async (二枚) => {
  const [a, b] = await Promise.all(二枚.map(async (s) => {
    const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const g = new OffscreenCanvas(i.width, i.height).getContext("2d"); g.drawImage(i, 0, 0);
    return g.getImageData(0, 0, i.width, i.height);
  }));
  const 点 = [];
  for (let i = 0; i < a.data.length; i += 4) {
    const [p, q] = [a, b].map((d) => d.data.slice(i, i + 3).join());
    if (p !== q) 点.push({ x: i / 4 % a.width, y: Math.floor(i / 4 / a.width), 色: `${p} → ${q}` });
  }
  if (!点.length) return "画素は同じ";
  const [x, y] = ["x", "y"].map((k) => 点.map((t) => t[k]));
  return `${a.width}×${a.height} のうち ${点.length} 画素、x ${Math.min(...x)}〜${Math.max(...x)}・y ${Math.min(...y)}〜${Math.max(...y)}、色 ${[...new Set(点.map((t) => t.色))].slice(0, 4).join(" ／ ")}`;
}, [前, 後].map((b) => b.toString("base64")));
const 塞ぐ = (page) => page.route(画像, (r) => r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
// タイルの真ん中から外れた 1 画素の色と、theme.css の色
const 色 = (page) => page.evaluate(() => {
  const 値 = (n) => { const e = document.body.appendChild(document.createElement("i")); e.style.color = `var(--map-${n})`;
    const c = getComputedStyle(e).color; e.remove(); return c; };
  const 画素 = [...document.querySelectorAll("[data-tile]")].map((c) =>
    `rgb(${[...copyOf(c).getImageData(40, 40, 1, 1).data].slice(0, 3).join(", ")})`);
  return { 画素: [...new Set(画素)], 水: 値("water"), 緑: 値("park") };
});
const 引く = async (page, dx, 離す前に = async () => {}) => {
  const p = await page.evaluate((dx) => {
    const m = document.getElementById("map");
    for (let y = 120; y < innerHeight - 90; y += 12) for (let x = 12; x < innerWidth - 12; x += 12)
      if (x + dx > 5 && x + dx < innerWidth - 5 && [0, dx].every((d) => m.contains(document.elementFromPoint(x + d, y)))) return { x, y };
    return null;
  }, dx);
  must(p, "引ける点が見つからない（この検査は何も見ていない）");
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y, { steps: 6 }); await 離す前に(); await page.mouse.up();
};
// 成り立ちの塗り。どのタイルも、縦の帯に分けて塗る。null の帯は塗らない。帯は、タイルの x で替えられる
const 帯で塗る = (page, 帯の) => page.route(/experimental_landformclassification1/, (r) => {
  const [z, x, y] = r.request().url().match(/(\d+)\/(\d+)\/(\d+)\.geojson/).slice(1).map(Number), 帯 = 帯の(x, z);
  const features = 帯.flatMap((code, i) => {
    const [西, 北] = placeAt(x + i / 帯.length, y, z), [東, 南] = placeAt(x + (i + 1) / 帯.length, y + 1, z);
    return code ? [{ type: "Feature", properties: { code }, geometry: { type: "Polygon", coordinates: [[[西, 北], [東, 北], [東, 南], [西, 南], [西, 北]]] } }] : [];
  });
  return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ type: "FeatureCollection", features }) });
});

const 八つ = ["10101", "10701", "10501", "10202", "10301", "10401", "10601", "10801"];   // 広い幅の凡例は 6 つまで。それより多く

// 見るのは自前の描き方。basemap.js の「使う」を画像へ戻しているあいだも、同じ物を見る
const 描き方を選ぶ = (page, 名) => page.route("**/basemap.js", async (r) => {
  const 元 = await (await r.fetch()).text(), 後 = 元.replace(/const 使う = "[^"]*";/, `const 使う = "${名}";`);
  must(元.includes("const 使う = "), "basemap.js に、描き方を決める行が無い");
  await r.fulfill({ contentType: "text/javascript", body: 後 });
});
const 件 = (name, setup, check, 使う = "自前", viewport = SP) => ({ name, path: PATH, origin: NEXT_BASE, viewport,
  async setup(page) { await addCopyOf(page); await 塞ぐ(page); await 描き方を選ぶ(page, 使う); await setup(page); }, check });
const 出典 = (page) => page.evaluate(() => ["attribText", "attribWhat"].map((id) => document.getElementById(id).textContent));
const 出典は = async (page, 札, 文) => {
  const r = await 出典(page);
  must(r[0] === 札 && r[1] === 文, `出典が違う: ${JSON.stringify(r)}`);
};
const ベクトルの = ["出典 国土地理院（加工）", "国土地理院最適化ベクトルタイルを加工して作成"];
const 画像の = ["出典 国土地理院", "国土地理院の淡色地図"], 写真の = ["名前は、いまのもの　出典 国土地理院（加工）", "国土地理院最適化ベクトルタイルを加工して作成。国土地理院の空中写真"];
const 写真を出す = async (page) => {
  await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });
  await 写真へ(page);
  await page.locator(".era").first().click();
};

export const CASES = [
  // 口だけを知っていれば、描き方を替えられる。中身の無い偽の描き方を差して、画面が動くかを見る
  件("下地: 別の描き方を差しても、画面が動く", (page) => page.route("**/basemap-vector.js", (r) => r.fulfill({
    contentType: "text/javascript", body: `globalThis.呼ばれた = [];
      globalThis.KonjakuBasemapVector = { 作る: ({ 変わった }) => ({
        面: Object.assign(document.createElement("b"), { id: "偽の面" }), 字: Object.assign(document.createElement("b"), { id: "偽の字" }), 出典: { 文: "", 加工: false },
        描く: (r) => 呼ばれた.push(["描く", r]), 色み: (v) => 呼ばれた.push(["色み", v]),
        様子: () => "ok", 片づける: () => 呼ばれた.push(["片づける"]) }) };` })),
  async (page) => {
    await 待つ(page, () => (document.getElementById("gloss")?.textContent ?? "").trim().length > 2, "答えが出た状態");
    const 最後 = (名) => page.evaluate((n) => globalThis.呼ばれた.filter((c) => c[0] === n).at(-1)?.[1], 名);
    const 前 = await 最後("描く");
    const 広さ = await page.evaluate(() => [document.getElementById("map").clientWidth, document.getElementById("map").clientHeight]);
    must(前?.z === 16 && 前.w === 広さ[0] && 前.h === 広さ[1], `渡した範囲が違う: ${JSON.stringify(前)} ／ 地図 ${広さ}`);
    await 引く(page, -60);
    const 後 = await 最後("描く");
    must(Math.abs(後.left - 前.left - 60) <= 1, `60px 引いて、${後.left - 前.left}px しか渡っていない`);
    const 順 = await page.evaluate(() => {
      const m = [...document.getElementById("map").children], 所 = (id) => m.findIndex((e) => e.querySelector(`#${id}`));
      return [所("偽の面"), m.findIndex((e) => e.dataset.layer === "paint"), 所("偽の字")];
    });
    must(順[0] >= 0 && 順[0] < 順[1] && 順[1] < 順[2], `下から 面・塗り・字 の順になっていない: ${順}`);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.waitForTimeout(100);
    must(await 最後("色み") === "dark", "暗い画面に替えたのに、描き方へ伝わっていない");
    must(await page.locator('[data-layer="base"] img').count() === 0, "読めているのに、画像の地図も出ている");
    return "範囲・60px の動き・重ね順・明暗が、口だけで渡る";
  }),

  件("下地: ベクトルで描け、画像の地図は読まない", (page) => page.route(ベクトル, (r) => 返す(r, 地図())),
  async (page, reqs) => {
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await 描けた(page);
    const 明 = await 色(page);
    must(明.画素.length === 1 && 明.画素[0] === 明.水, `水の色で塗れていない: ${JSON.stringify(明)}`);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.waitForTimeout(200);
    const 暗 = await 色(page);
    must(暗.水 !== 明.水 && 暗.画素[0] === 暗.水, `暗い画面の色に塗り直していない: ${JSON.stringify(暗)}`);
    must(!reqs.some((u) => u.includes("/xyz/pale/")), "画像の地図も読みに行っている");
    await 出典は(page, ...ベクトルの);
    return `水 ${明.水} → 暗い画面で ${暗.水}`;
  }),

  // 目次から順に 3 回読む。1 回ずつは待てる長さなら、合わせて 4 秒を超えても待つ
  件("下地: 電波が弱くて合わせて 4 秒を超えても、進んでいるうちは画像に替えない", (page) => page.route(ベクトル, async (r) => {
    await new Promise((ok) => setTimeout(ok, 2500));
    await 返す(r, 地図()).catch(() => {});
  }), async (page) => {
    const 始 = Date.now();
    await page.evaluate(() => { new MutationObserver(() => { if (document.querySelector('[data-layer="base"] img')) globalThis.画像が出た = true; })
      .observe(document.querySelector('[data-layer="base"]'), { childList: true, subtree: true }); });
    await 描けた(page);
    must(!await page.evaluate(() => globalThis.画像が出た), "待つあいだに、画像の地図へ替えた");
    return `ベクトルのまま（見始めてから ${((Date.now() - 始) / 1000).toFixed(1)} 秒）`;
  }),

  // 絵の渡し方は 2 つ。どちらでも、塗り直したときに前の絵が残らない。縁の半端な画素は、重ねて描くと濃くなるので、全部の画素で比べる
  ...[["1 枚の絵として渡す", null], ["OffscreenCanvas が無い", () => { delete globalThis.OffscreenCanvas; }],
    ["OffscreenCanvas が 2d を返さない", () => { OffscreenCanvas.prototype.getContext = () => null; }]].map(([way, breakIt]) =>
    件(`下地: 明るさを替えて戻しても、広げたまま替えても、前の絵が残らない（${way}）`, async (page) => {
      if (breakIt) await page.addInitScript(breakIt);
      await page.route(ベクトル, (r) => 返す(r, 地図({ 中身: タイル.斜めの川と橋 })));
    }, async (page) => {
      const cdp = await page.context().newCDPSession(page);
      const read = async (theme) => { await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme); await page.waitForTimeout(200);
        return page.evaluate(() => [...document.querySelectorAll("[data-tile], [data-water]")].map((c) => { const d = copyOf(c).getImageData(0, 0, c.width, c.height).data; let sum = 0, part = 0;
          for (let i = 0; i < d.length; i += 4) { sum = (sum * 31 + (d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3])) | 0; if (d[i + 3] && d[i + 3] < 255) part++; } return { sum, part }; })); };
      await 描けた(page);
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
    return 件("下地: 画面の外へ出たタイルと、画像へ替えたあとの前の絵は手放し、あとから届いても描かない", (page) => {
      isHeld = isDown = false; held = [];
      return page.route(ベクトル, (r) => (isDown ? r.abort() : isHeld ? held.push(r) : 返す(r, 地図())));
    }, async (page) => {
      await 描けた(page);
      await page.locator('#modes [data-mode="land"]').click();   // 水の絵も出る
      const keep = () => page.evaluate(() => { window.seenTiles ??= new Set(); for (const c of document.querySelectorAll("[data-tile], [data-water]")) seenTiles.add(c); });
      const left = () => page.evaluate(() => { const gone = [...seenTiles].filter((c) => !c.isConnected); return { n: gone.length, waiting: gone.filter((c) => c.dataset.state === "pending").length, water: gone.filter((c) => c.dataset.water).length, kept: gone.filter((c) => c.width || c.height).length }; });
      await keep(); isHeld = true;
      for (let i = 0; i < 3; i++) { await 引く(page, -200); await keep(); }   // 読み終わる前に、外へ出す
      for (let i = 0; i < 4; i++) { await 引く(page, 200); await keep(); }
      const before = await left();
      isHeld = false; for (const r of held) await 返す(r, 地図()).catch(() => {});
      await page.waitForTimeout(800);
      const after = await left();
      must(before.waiting > 0, `読んでいる途中で外へ出たタイルが無い（この検査が何も見ていない）: ${JSON.stringify(before)}`);
      must(!before.kept && !after.kept, `外へ出たタイルの絵を、手放していないか、あとから描いた: ${JSON.stringify([before, after])}`);
      await keep(); isDown = true;
      for (let i = 0; i < 8; i++) await 引く(page, -200);
      await 画像に戻った(page);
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
    ["画面の外へ出す", async (page) => { for (let i = 0; i < 6; i++) await 引く(page, 200); }],
    ["画像の地図へ替わる", async (page) => { page.isVectorDown = true; for (let i = 0; i < 8; i++) await 引く(page, -200); await 画像に戻った(page); }],
  ].map(([name, act]) => 件(`下地: 新しいタイルは、水の絵がそろってから一緒に見せる（待つあいだに: ${name}）`, async (page) => {
    await page.addInitScript(() => {
      window.heldTurns = []; window.isHolding = false;
      const post = scheduler.postTask.bind(scheduler);
      scheduler.postTask = (run, options) => (window.isHolding && options?.priority === "background" ? (heldTurns.push(run), Promise.resolve()) : post(run, options));
    });
    await page.addInitScript(() => { window.made = []; const make = document.createElement.bind(document); document.createElement = (name, ...rest) => { const e = make(name, ...rest); if (name === "canvas") made.push(e); return e; }; });
    await page.route(ベクトル, (r) => (page.isVectorDown ? r.abort() : 返す(r, 地図({ 中身: タイル.斜めの川と橋 }))));
  }, async (page) => {
    await 描けた(page); await page.locator('#modes [data-mode="land"]').click();
    const goTurn = () => page.evaluate(async () => { for (const run of heldTurns.splice(0)) run(); await new Promise((ok) => setTimeout(ok, 100)); });
    const read = () => page.evaluate(() => { const seen = (c) => !!c && c.checkVisibility({ visibilityProperty: true }), sum = (c) => { const d = copyOf(c).getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i++) n = (n * 31 + d[i]) | 0; return n; };
      const all = [...document.querySelectorAll("[data-tile]")].map((c) => { const water = document.querySelector(`[data-water="${c.dataset.tile}"]`); return { key: c.dataset.tile, state: c.dataset.state, base: seen(c) && c.width > 300 && sum(c), water: seen(water) && sum(water), waters: document.querySelectorAll(`[data-water="${c.dataset.tile}"]`).length }; });
      return { all, waters: document.querySelectorAll("[data-water]").length, ready: all.filter((t) => t.state === "ok") }; });
    await page.evaluate(() => { isHolding = true; });
    for (let i = 0; i < 4 && !await page.evaluate(() => heldTurns.length); i++) { await 引く(page, -200); await page.waitForTimeout(200); }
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
    await 描けた(page); await page.waitForTimeout(300);
    const end = await read();
    must(end.all.every((t) => t.base) && new Set(end.all.map((t) => t.base)).size === 1, `下地が見えないか、前の色の絵が残っている: ${JSON.stringify(end.all)}`);
    must(name === "「地図」へ替える" ? !end.waters : end.waters === end.all.length && new Set(end.all.map((t) => t.water)).size === 1 && end.all[0].water, `水の絵が、余っているか、足りないか、前の色のまま: ${JSON.stringify(end)}`);
    must(name !== "画面の外へ出す" || late.some((k) => !end.all.some((t) => t.key === k)), "待つあいだに外へ出たタイルが無い（この検査が何も見ていない）");
    return `待った ${late.length} 枚、いま ${end.all.length} 枚`;
  })),

  // 読めたうえで「この場所のタイルは無い」（遠い海など）。画像へ戻すと、無いことと読めないことが混ざる
  件("下地: データに無い場所は「読めない」にしない", (page) => page.route(ベクトル, (r) => 返す(r, 地図({ 縮尺: [13] }))),
  async (page) => {
    await 待つ(page, () => { const t = [...document.querySelectorAll("[data-tile]")];
      return t.length > 0 && t.every((e) => e.dataset.state !== "pending"); }, "読み終えた状態");
    const r = await page.evaluate(() => ({ 様子: [...new Set([...document.querySelectorAll("[data-tile]")].map((e) => e.dataset.state))],
      画像: document.querySelectorAll('[data-layer="base"] img').length }));
    must(r.様子.join() === "absent" && r.画像 === 0, `無い場所の扱いが違う: ${JSON.stringify(r)}`);
    return "無い、のまま。画像へは戻さない";
  }),

  ...[
    ["断られる", (r) => r.fulfill({ status: 503, body: "" })],
    ["通信が切れる", (r) => r.abort()],
    ["返事が来ない", () => {}],
    ["知っている層が 1 つも無い", (r) => 返す(r, 地図({ 中身: タイル.知らない層 }))],
    ["地図のファイルでない物が返る", (r) => 返す(r, Buffer.alloc(1 << 16, "<p>"))],
    ["ファイルの版が返らない", (r) => 返す(r, 地図(), null)],
    ["ファイルが読むたびに替わる", ((n) => (r) => 返す(r, 地図(), `"${n++}"`))(0)],
  ].map(([名, する]) => 件(`下地: ${名}と、画像の地図に戻る`, (page) => page.route(ベクトル, する),
  async (page) => {
    await 画像に戻った(page);
    const n = await page.evaluate(() => document.querySelector('[data-layer="base-text"]').childElementCount);
    must(n === 0, "画像へ戻したのに、前の描き方の字が残っている");
    await 出典は(page, ...画像の);
    return "画像の地図が出て、ベクトルの面と字は残らない。出典も「加工」と言わない";
  })),

  // 読む部品（vendor/vtread.js）だけが届かない。ページの誤りが 1 つでも出れば、流す側が落とす
  ...[SP, 広い].map((viewport) => {
    let stopped = 0;
    return 件(`下地: 地図データを読む部品が届かなくても、画像の地図と答えが出る（${viewport.width}px）`, (page) => {
      stopped = 0;
      return page.route("**/vendor/vtread.js", (r) => { stopped++; return r.abort(); });
    }, async (page, reqs) => {
      must(stopped > 0 && await page.evaluate(() => !globalThis.VTRead), "読む部品が届いている（この検査は何も見ていない）");
      await 画像に戻った(page);
      await page.waitForFunction(() => !document.getElementById("share").hidden, null, { timeout: 20000 });
      must((await page.locator("#gloss").textContent()).trim().length > 2, "答えの字が出ていない");
      must(!reqs.some((u) => u.includes("optimal_bvmap")), "読む部品が無いのに、ベクトルのデータを読みに行っている");
      await 出典は(page, ...画像の);
      return "画像の地図と答えが出る";
    }, "自前", viewport);
  }),

  // はじめは描けていて、動かした先で読めなくなる
  ...[["断られる", (r) => r.fulfill({ status: 503, body: "" })], ["返事が来ない", () => {}]].map(([名, する]) => {
    let 止めた = false, 止めた後 = 0;
    return 件(`下地: 開いているあいだに${名}ようになると、画像の地図に戻る`, (page) => {
      止めた = false; 止めた後 = 0;
      return page.route(ベクトル, (r) => (止めた ? (止めた後++, する(r)) : 返す(r, 地図())));
    }, async (page) => {
      await 描けた(page);
      止めた = true;
      for (let i = 0; i < 4; i++) await 引く(page, -200);
      await 画像に戻った(page);
      must(止めた後 > 0, "動かした先を読んでいない（この検査は何も見ていない）");
      return "動かした先で読めなくなっても、画面の下地は全部、画像に替わる";
    });
  }),

  // 画像の地図には、上に出し直す水の絵が無い。灰色にすると、川と海の青まで消える
  ...["開いたときから読めない", "見ているあいだに読めなくなる"].map((when) => {
    const midway = when.startsWith("見て");
    let stopped = false;
    return 件(`成り立ち: 画像の地図では、下地を灰色にしない（${when}）`, (page) => {
      stopped = !midway;
      return page.route(ベクトル, (r) => (stopped ? r.fulfill({ status: 503, body: "" }) : 返す(r, 地図())));
    }, async (page) => {
      const readFilter = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-layer="base"]')).filter);
      await (midway ? 描けた : 画像に戻った)(page); await 成り立ちへ(page);
      if (midway) {
        must(await readFilter() === "grayscale(1)", "ベクトルの下地が灰色でない（この検査は何も見ていない）");
        stopped = true;
        for (let i = 0; i < 4; i++) await 引く(page, -200);
        await 画像に戻った(page);
      }
      must(await readFilter() === "none", "画像の地図が灰色になり、川と海の青も消えている");
      await page.locator('.tabs__item[data-mode="meiji"]').click();
      await 待つ(page, () => document.querySelector('.tabs__item[data-mode="meiji"]').getAttribute("aria-pressed") === "true", "明治期を選んだ状態");
      must(await readFilter() === "grayscale(1)", "明治期で、画像の地図が灰色になっていない");
      return "成り立ちは青いまま、明治期は灰色";
    });
  }),

  // 開いたまま、配信元のファイルが差し替わる。前の目次の場所には、新しいファイルでは別の所の絵が在る
  (() => {
    let 版 = 0, 頭 = 0;
    const 前の = 地図(), 後の = 地図({ 前: Buffer.concat([タイル.緑, Buffer.alloc(タイル.水と字.length - タイル.緑.length)]) });
    return 件("下地: 開いているあいだにファイルが差し替わっても、別の所の絵を出さない", (page) => {
      版 = 頭 = 0;
      return page.route(ベクトル, (r) => {
        if (/bytes=0-/.test(r.request().headers().range)) 頭++;
        return 返す(r, 版 ? 後の : 前の, `"${版}"`);
      });
    }, async (page) => {
      await 描けた(page);
      const 前 = await page.locator("[data-tile]").evaluateAll((a) => a.map((e) => e.dataset.tile)), 前の頭 = 頭;
      版 = 1;
      for (let i = 0; i < 4; i++) await 引く(page, -200);
      await 待つ(page, () => [...document.querySelectorAll("[data-tile]")].every((e) => e.dataset.state !== "pending"), "読み終えた状態");
      const 後 = await page.locator("[data-tile]").evaluateAll((a) => a.map((e) => e.dataset.tile));
      must(後.some((k) => !前.includes(k)), "新しいタイルを読んでいない（この検査は何も見ていない）");
      const c = await 色(page);
      must(!c.画素.includes(c.緑), "前の目次で新しいファイルを読み、別の所の絵を出している");
      must(c.画素.join() === c.水 && 頭 > 前の頭, `目次を読み直して描けていない: ${JSON.stringify(c)} ／ 目次 ${前の頭} → ${頭} 回`);
      return `目次を読み直した（${前の頭} → ${頭} 回）`;
    });
  })(),

  件("下地: 地名の字が、塗りより上に描かれる", (page) => page.route(ベクトル, (r) => 返す(r, 地図())),
  async (page) => {
    await 描けた(page);
    const n = await page.evaluate(() => {
      const c = document.querySelector('[data-layer="base-text"] canvas'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n;
    });
    must(n > 100, `字の層に、字が描かれていない（色の付いた画素 ${n}）`);
    return `字の層に ${n} 画素`;
  }),

  // 何を選び、どこに置くかは test/unit/basemap-vector.test.mjs が見る。ここは、決めた色で描かれることだけ
  件("下地: 建物、記号、国道の番号、橋と通称の名が、決めた色で描かれる", (page) => page.route(ベクトル, (r) => 返す(r, 地図({ 中身: Buffer.concat([
    建物(180, 180, 60),
    注記([[200, 300, 3232], [260, 300, 3231], [320, 300, 3213], [380, 300, 3218], [200, 360, 2901, "159"], [300, 360, 413, "偽物橋"], [400, 360, 220, "偽物森"]])]) }))),
  async (page) => {
    await 描けた(page);
    const n = await page.evaluate((見る物) => {
      const e = document.body.appendChild(document.createElement("i"));
      const 出 = {}, 字 = document.querySelector('[data-layer="base-text"] canvas');
      for (const [名, 色名, x, y] of 見る物) {
        e.style.color = `var(--map-${色名})`;
        const 色 = getComputedStyle(e).color.match(/\d+/g).map(Number);
        // どのタイルも同じ絵。画面の外のものもあるので、いちばん多い所を取る
        出[名] = Math.max(...[...document.querySelectorAll("[data-tile]")].map((t) => {
          const c = 色名 === "building" ? t : 字, k = c.width / c.clientWidth, a = t.getBoundingClientRect(), b = c.getBoundingClientRect();
          const d = copyOf(c).getImageData((a.x - b.x + x - 12) * k, (a.y - b.y + y - 12) * k, 24 * k, 24 * k).data;
          let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && 色.every((v, j) => Math.abs(d[i + j] - v) < 3)) n++;
          return n;
        }));
      }
      e.remove();
      return 出;
    }, [["寺", "symbol", 200, 300], ["神社", "symbol", 260, 300], ["学校", "symbol", 320, 300], ["郵便局", "symbol", 380, 300],
      ["番号の地", "number", 200, 360], ["番号の字", "number-ink", 200, 356], ["橋", "bridge", 300, 360], ["通称", "town", 400, 360], ["建物", "building", 210, 210]]);
    must(Object.values(n).every((v) => v > 5), `描かれていない物がある（その色の画素の数）: ${JSON.stringify(n)}`);
    return JSON.stringify(n);
  }),

  // PATH の場所は、縮尺 16 の世界を 512px に区切ったマスの (310.4, 114.5) px。札は、印の 24px 上
  //   境目の輪は、器の中に黒い丸を置いて見る。印の 90px 左
  ...[["「ここ」の印", ".me", 114.5], ["「ここ」の札", ".me-label", 90.5], ["境目の印", ".edge-mark > b", 114.5, 90]].map(([名, sel, y, 左 = 0]) =>
    件(`下地: ${名}に、地名の字を重ねない`, (page) => page.route(ベクトル, (r) => 返す(r, 地図({ 中身: 字だけ(310.4 - 左, y) }))),
    async (page) => {
      await 描けた(page);
      await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });   // 板が伸びきって、印が止まるまで
      if (左) {
        await page.evaluate(() => document.querySelector(".edge-mark").append(document.createElement("b")));
        await page.addStyleTag({ content: `${sel}{position:absolute;width:20px;height:20px;border-radius:50%;transform:translate(-50%,-50%);left:calc(50% - ${左}px);top:var(--aim-y);background:#000}` });
      }
      await page.addStyleTag({ content: "#map > .layer:not([data-layer=\"base-text\"]),[data-layer=\"paint\"],#bottom,#bar{visibility:hidden!important}" });
      // 印の中の字は、下の層を消しただけで縁の色が変わる（字のなめらかさの付け方が替わる）。透明にして、地の色だけで比べる
      await page.addStyleTag({ content: `${sel}{color:transparent!important}` });
      const 測る = () => page.evaluate((s) => {
        const b = document.querySelector(s).getBoundingClientRect(), c = document.querySelector('[data-layer="base-text"] canvas');
        const k = c.width / c.clientWidth, d = c.getContext("2d").getImageData(b.x * k, (b.y - c.getBoundingClientRect().y) * k, b.width * k, b.height * k).data;
        let 字 = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) 字++;
        return { 字, clip: { x: b.x + b.width / 2 - 6, y: b.y + b.height / 2 - 5, width: 12, height: 10 } };
      }, sel);
      const 撮る = async (clip, 字を出す) => {
        await page.evaluate((v) => document.querySelector('[data-layer="base-text"]').style.setProperty("visibility", v, "important"), 字を出す ? "visible" : "hidden");
        return page.screenshot({ clip });
      };
      // 答えが遅れて届くと、板が伸びて印が動く。字を出す・消す・出すと撮り、前後の「出す」が同じ回（何も動いていない回）だけで決める
      for (let i = 0; i < 40; i++) {
        const { 字, clip } = await 測る();
        const [前, 無い, 後] = [await 撮る(clip, true), await 撮る(clip, false), await 撮る(clip, true)];
        if (字 <= 50 || !前.equals(後) || JSON.stringify((await 測る()).clip) !== JSON.stringify(clip)) { await page.waitForTimeout(250); continue; }
        if (!前.equals(無い)) throw new Error(`地名の字が、${名}の上に描かれている: ${await 違い(page, 前, 無い)}`);
        return "字は下に入る";
      }
      throw new Error(`${名}の所に地名の字が来て、画面が止まる回が無い（この検査は何も見ていない）`);
    })),

  件("成り立ちの塗り: タイルの境に、線が出ない", (page) => 帯で塗る(page, () => ["10101"]), async (page) => {
    await 成り立ちへ(page);
    const 見る = () => page.evaluate(() => {
      const c = document.querySelector('[data-layer="paint"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let 薄い = 0; for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) 薄い++;
      return { 薄い, 全部: d.length / 4 };
    });
    let r = await 見る();
    for (let i = 0; i < 50 && r.薄い > r.全部 / 20; i++) { await page.waitForTimeout(200); r = await 見る(); }
    must(r.薄い <= r.全部 / 20, `塗れていない（この検査は何も見ていない）: ${JSON.stringify(r)}`);
    must(r.薄い === 0, `タイルの境に、薄い画素が ${r.薄い} 個ある`);
    return `${r.全部} 画素に、むらが無い`;
  }),

  件("成り立ちの凡例: 出す種類の数は、CSS が決めた数に従う", (page) => 帯で塗る(page, () => 八つ), async (page) => {
    const readLegend = () => page.evaluate(() => ({ kinds: [...document.querySelectorAll("#legend li:not(.legend__more) span:not(.here__mark)")].flatMap((e) => e.textContent.split("、")).length, more: document.querySelector(".legend__more")?.textContent ?? "" }));
    const redraw = async () => { await 写真をやめる(page); await 成り立ちへ(page); await 待つ(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態"); };
    await 描けた(page); await redraw();
    const usual = await readLegend();
    must(usual.kinds === 6, `広い幅の凡例が 6 種でない: ${JSON.stringify(usual)}`);
    // CSS の数だけを替える。スクリプトが数を自分で持っていれば、ついてこない
    await page.addStyleTag({ content: '#app #legend::before{content:"4" !important}' }); await redraw();
    const fewer = await readLegend();
    must(fewer.kinds === 4 && fewer.more !== usual.more, `CSS の数を 4 にしても、凡例が変わらない: ${JSON.stringify(fewer)}`);
    return `${usual.kinds} 種（${usual.more}）→ ${fewer.kinds} 種（${fewer.more}）`;
  }, "自前", 広い),
  件("成り立ちの一覧: 開いたまま動かすと、区分も「白い所は」も新しい場所のものになる",
    // 初めに見えている右端のタイルより東だけ、旧水部と、塗らない帯がある
    (page) => 帯で塗る(page, (x, z) => (z === 16 && x > 右端のタイル ? ["10904", null] : 八つ)),
    async (page) => {
      const 見る = () => page.evaluate(() => ({ 区分: document.getElementById("sheetList").textContent, 白: !document.getElementById("sheetState").hidden }));
      await 描けた(page); await 成り立ちへ(page);
      await 待つ(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      await page.locator(".legend__more button").click();
      const 前 = await 見る();
      must(/山地斜面等/.test(前.区分) && !/旧水部/.test(前.区分) && !前.白, `動かす前の一覧が違う: ${JSON.stringify(前)}`);
      await 引く(page, -300);
      await page.waitForTimeout(1500);
      const 後 = await 見る();
      must(/旧水部/.test(後.区分) && 後.白, `動かしたあとの一覧が、新しい場所のものにそろわない: ${JSON.stringify(後)}`);
      // 動いた先で「ほか n 種」が消えていても、閉じた人の居場所は残る
      const 居場所 = await page.evaluate(() => { document.querySelector(".legend__more").remove(); document.getElementById("sheetClose").focus();
        dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return { 閉じた: document.getElementById("sheet").hidden, 所: document.activeElement.id }; });
      must(居場所.閉じた && 居場所.所 === "card", `閉じたあとの居場所が無い: ${JSON.stringify(居場所)}`);
      return "一緒に替わる";
    }, "自前", 広い),

  // 読めなかった所も白い。「まだ分類されていません」と言うと、読めなかったことが、分類の無い土地に見える
  ...[["読めないタイルが在る", true], ["タイルの地図が無い（404）", false]].map(([label, isUnread]) =>
    件(`成り立ちの色: ${label}とき、白い所のわけを${isUnread ? "「読み込めませんでした」" : "「まだ分類されていません」"}と言う`, async (page) => {
      await 帯で塗る(page, () => 八つ);
      page.missCount = 0;
      await page.route(/experimental_landformclassification1\/16\//, (r) => {
        if (Number(r.request().url().match(/16\/(\d+)\//)[1]) !== 右端のタイル) return r.fallback();
        page.missCount++;
        return isUnread ? r.abort() : r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
      });
    }, async (page) => {
      const UNREAD = "地形分類の一部を、うまく読み込めませんでした";
      await 描けた(page); await 成り立ちへ(page);
      await 待つ(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      must(page.missCount, "差し替えたタイルを頼んでいない（この検査が何も見ていない）");
      const legend = await page.evaluate(() => document.getElementById("legend").textContent);
      must(legend.includes(UNREAD) === isUnread, `色の説明が違う: ${legend}`);
      await page.locator(".legend__more button").click();
      const note = await page.evaluate(() => { const e = document.getElementById("sheetState"); return e.checkVisibility() ? e.textContent : ""; });
      must(note === (isUnread ? UNREAD : "白い所は、まだ分類されていません"), `一覧の字が違う: 「${note}」`);
      return note;
    }, "自前", 広い)),

  ...[["狭い幅", SP], ["広い幅", 広い]].map(([名, 幅]) => 件(`成り立ちの一覧: ほかの見かたに替えると閉じる（${名}）`, (page) => 帯で塗る(page, () => [...八つ, null]), async (page) => {
    await 描けた(page);
    for (const m of ["map", "meiji", "photo", "near"]) {
      await 成り立ちへ(page);
      await 待つ(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      // 一覧は帯の上に重なるので、指では押せない。キーボードで帯へ移った人の道を見る
      await page.evaluate(() => document.querySelector(".legend__more button").click());
      must(await page.locator("#sheetState").isVisible(), "一覧に「白い所は」が出ていない（この検査は何も見ていない）");
      await page.locator(`.tabs__item[data-mode="${m}"]`).press("Enter");
      await page.waitForTimeout(400);
      must(!await page.locator("#sheet").isVisible(), `${m} に替えても、成り立ちの一覧が残っている`);
    }
    return "4 つとも閉じる";
  }, "自前", 幅)),

  // 画素の読み返しは重い。引くたびに読むと引っかかるので、使う一覧を開いたときだけ読む
  ...[["塗れていない所があるとき", null, true], ["全部塗れているとき", "10904", false]].map(([名, 端の帯, 白い]) =>
    件(`成り立ちの塗り: 引いているあいだ画素を読み返さず、止まれば塗りも凡例もそろう（${名}）`, async (page) => {
      await page.addInitScript(() => {
        const 元 = CanvasRenderingContext2D.prototype.getImageData;
        window.読み返し = 0;
        CanvasRenderingContext2D.prototype.getImageData = function (...a) { if (this.canvas.dataset.layer === "paint") window.読み返し++; return 元.apply(this, a); };
      });
      await 帯で塗る(page, () => ["10101", "10701", "10501", "10202", 端の帯]);
    }, async (page) => {
      await 描けた(page);
      await 成り立ちへ(page);
      await 待つ(page, () => !!document.querySelector(".legend__more button"), "「ほか n 種を見る」が出た状態");
      await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });   // 板が伸びきるまで
      await page.waitForTimeout(600);
      const 見る = () => page.evaluate(() => ({ 塗り: document.querySelector('[data-layer="paint"]').toDataURL(), 凡例: document.getElementById("legend").textContent, 読: window.読み返し }));
      const 前 = await 見る();
      let 止めた;
      // 40px なら「ここ」は同じ帯の中。帯が替わると、凡例の「（ここ）」も替わる
      await 引く(page, -40, async () => { await page.waitForTimeout(400); 止めた = await 見る(); });
      await page.waitForTimeout(1500);
      const 後 = await 見る();
      must(止めた.塗り !== 前.塗り, "引いても塗りが動いていない");
      must(止めた.塗り === 後.塗り && 止めた.凡例 === 後.凡例, "指を離さずに止めたとき、塗りか凡例が、離したあとと違う");
      must(後.読 === 0, `一覧を開く前に、塗りの画素を ${後.読} 回読み返している`);
      await page.evaluate(() => document.querySelector(".legend__more button").click());   // 狭い画面では、畳んだ中に入る
      const r = await page.evaluate(() => { const e = document.getElementById("sheetState"); return { 出ている: !e.hidden, 字: e.textContent, 読: window.読み返し }; });
      must(r.出ている === 白い && /白い所は/.test(r.字) === 白い, `一覧の「白い所は」が合わない: ${JSON.stringify(r)}`);
      must(r.読 === 1, `一覧を開いて、画素を ${r.読} 回読んだ`);
      return 白い ? "一覧に「白い所は」が出る" : "「白い所は」は出ない";
    })),

  // どの名を重ねるかは test/unit/basemap-vector.test.mjs が見る。ここは、描かれることと、いまの名だと言うこと
  件("下地: 昔の写真には、いまの町の名だけを重ね、「いまのもの」と言う", (page) => page.route(ベクトル, (r) => 返す(r, 地図({ 中身:
    注記([[300, 360, 413, "偽物橋"], [400, 360, 220, "偽物森"]]) }))),
  async (page) => {
    await 描けた(page);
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
    await 写真を出す(page);
    await 待つ(page, () => !document.querySelector('[data-layer="photo"]').hidden, "写真を出した状態");
    const during = await countPixels(), label = (await 出典(page))[0];
    must(during.bridge === 0 && during.town > 5, `写真に重ねる名が違う: ${JSON.stringify(during)}`);
    must(label.startsWith("名前は、いまのもの"), `いまの名だと言っていない: ${label}`);
    await 写真をやめる(page);
    must((await countPixels()).bridge > 5 && !/いまのもの/.test((await 出典(page))[0]), "写真をやめても、地図の名が戻らない");
    return `写真の上は、町 ${during.town} 画素・橋 0`;
  }),

  件("下地: 出典は、いま見えている物に替わる", async (page) => {
    let 待たせる = true;
    globalThis.放す = () => { 待たせる = false; };
    await page.route(ベクトル, (r) => 返す(r, 地図()));
    for (const id of ERA_TILE_IDS) await page.route(eraRoute(id), async (r) => {
      while (待たせる) await new Promise((ok) => setTimeout(ok, 50));
      await r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }).catch(() => {});
    });
  }, async (page) => {
    await 描けた(page);
    await 出典は(page, ...ベクトルの);
    setTimeout(globalThis.放す, 3000);   // 年代が在るかも、同じタイルを読んで決める
    await 写真を出す(page);
    await 待つ(page, () => { const i = [...document.querySelectorAll('[data-layer="photo"] img')];
      return i.length > 0 && i.every((e) => e.complete && e.naturalWidth); }, "写真が届いた状態");
    await 出典は(page, ...写真の);
    await 写真をやめる(page);
    await 待つ(page, () => !document.getElementById("attribWhat").textContent.includes("写真"), "写真をやめた状態");
    await 出典は(page, ...ベクトルの);
    return "ベクトル → 写真（重ねた名の元も言う） → ベクトル";
  }),

  件("下地: 出典を押すと、使った資料と一覧への道が出る", (page) => page.route(ベクトル, (r) => 返す(r, 地図())),
  async (page) => {
    await 描けた(page);
    const 板 = page.locator(".attrib__panel"), 札 = page.locator(".attrib__btn");
    must(!await 板.isVisible(), "押す前から出ている");
    // 答えと年代が届くと、下の板が伸びて札も動く。落ち着いてから測る
    await page.locator(".era").first().waitFor({ state: "attached", timeout: 30000 });
    await page.waitForTimeout(600);
    const 前 = await 札.boundingBox();
    await 札.click();
    must(await 板.isVisible() && (await 板.innerText()).includes(ベクトルの[1]), "押しても、使った資料が出ない");
    const r = await page.evaluate(() => {
      const b = document.querySelector(".attrib__panel").getBoundingClientRect(), a = document.querySelector(".attrib__link"), q = a.getBoundingClientRect();
      return { 中: b.left >= 0 && b.right <= innerWidth && b.top >= 0, 先: a.href, 高: q.height,
        押せる: a.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)) };
    });
    must(r.中 && r.押せる && r.高 >= 44 && r.先.startsWith("https://maps.gsi.go.jp/"), `一覧への道を押せない: ${JSON.stringify(r)}`);
    const 後 = await 札.boundingBox();
    must(前.x === 後.x && 前.y === 後.y, "開いたら、出典の札が動いた");
    await page.keyboard.press("Escape");
    must(!await 板.isVisible(), "Esc で閉じない");
    await 札.click(); await 引く(page, -40);
    must(!await 板.isVisible(), "地図を触っても閉じない");
    return "上へ開き、Esc と地図で閉じる";
  }),

  件("下地: 1 行を「画像」に替えると、いままでの地図になる", async (page) => {
    await page.route(ベクトル, (r) => 返す(r, 地図()));
    for (const id of ERA_TILE_IDS) await page.route(eraRoute(id), (r) => r.fulfill({ status: 200, contentType: "image/png", body: photoPng() }));
  },
  async (page, reqs) => {
    await 画像に戻った(page);
    must(!reqs.some((u) => u.includes("optimal_bvmap")), "画像に替えたのに、ベクトルのタイルを読んでいる");
    await 出典は(page, ...画像の);
    // 名が別に無いので、重ねない。写真が全部を覆えば写真だけ、1 枚でも欠ければ、見えている下地の出典も言う
    await 写真を出す(page);
    await 待つ(page, () => { const i = [...document.querySelectorAll('[data-layer="photo"] img')];
      return i.length > 0 && i.every((e) => e.complete && e.naturalWidth); }, "写真が届いた状態");
    await 出典は(page, 画像の[0], "国土地理院の空中写真");
    await page.evaluate(() => { document.querySelector('[data-layer="photo"] img').src = "data:image/png,x"; });
    await 待つ(page, () => document.getElementById("attribWhat").textContent.includes("淡色地図"), "写真が欠けて、下地の出典も言う状態");
    return "ベクトルは 1 本も読まない";
  }, "画像"),
];
