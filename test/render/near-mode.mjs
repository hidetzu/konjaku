// 実描画 — 地図の下の帯の「近く」。画面につないだ全体を見る（印だけは walk.mjs、一覧だけは nearby-parts.mjs）。
//
// 碑と散歩道は配っているデータ。境目は、場所で決まる返事が要る所だけ、border の返りを差し替える。
import { NEXT_BASE, must } from "./lib.mjs";

export const CASES = [];
const 束 = "/data/monument/all.json", 道 = "/data/walk.json";
const 所 = { 富岡: [35.672062, 139.799647], 豊洲: [35.6553, 139.7967], 東陽: [35.67355, 139.81303], 点線だけ: [35.67281, 139.80396],   // 番号 7 と 8 のまん中。320px では、どちらも画面の外
  金沢: [36.5613, 136.6563], 帯広: [42.924, 143.196], 山: [43.45, 142.95] };
const 足す = (name, 始め, check, more = {}) => CASES.push({ name: `「近く」の画面: ${name}`, path: 始め ? `/?ll=${所[始め]}` : "/",
  origin: NEXT_BASE, viewport: { width: 390, height: 664 }, ...more, check });
const 待つ = (page, fn, 名, 渡す = null, timeout = 20000) => page.waitForFunction(fn, 渡す, { timeout }).catch(() => { throw new Error(`${名}（待っても、そうならない）`); });
const 答え待ち = (page) => 待つ(page, () => { const t = document.getElementById("gloss").textContent.trim(); return t.length > 2 && !t.endsWith("調べています"); }, "答えが出る");
const 席 = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join());
const 近くへ = (page) => page.locator('#modes [data-mode="near"]').click();
// 現在地のボタンで、その場所へ動かす。URL の ll は使わない
const 動かす = async (page, 名) => {
  await page.evaluate(([la, lo]) => { Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: la, longitude: lo } }) } }); }, 所[名]);
  await page.click("#here"); await page.waitForTimeout(300); await 答え待ち(page);
};
// 無い、のとき evidence の unread が 0。読めなければ null
const 境目を渡す = (page, v) => page.evaluate((v) => {
  Konjaku.border = async (lon, lat) => (v === "無い" ? { ok: false, state: "absent", why: "遠い", evidence: { tiles: 9, absent: 0, unread: 0 } }
    : v === null ? null : { ok: true, state: "ok", value: "水部", from: "旧水部", m: Math.hypot(...v), 方角: KonjakuBorder.方角(Math.atan2(v[0], v[1]) * 180 / Math.PI),
      点: [lon + v[0] / (111195 * Math.cos(lat * Math.PI / 180)), lat + v[1] / 111195], evidence: { tiles: 9, absent: 0, unread: 0 } });
}, v);
// 計測（/api/events）は、場所を送らないことを別の検査が見ている
const 自分の = (reqs) => reqs.filter((u) => u.startsWith(NEXT_BASE) && u !== `${NEXT_BASE}/api/events`).map((u) => u.slice(NEXT_BASE.length));
const 見る = (page) => page.evaluate(() => ({ 頭: document.getElementById("gloss").textContent, 札: document.getElementById("nearNote").checkVisibility() ? document.getElementById("nearNote").textContent : "",
  一行: document.getElementById("say").checkVisibility() ? document.getElementById("say").textContent : "", 見: document.getElementById("app").dataset.mode,
  番: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).length, 状: [...document.querySelectorAll(".near-list__status")].map((e) => e.textContent), 口: document.querySelectorAll(".near-list__retry").length }));

足す("地図をどこへ動かしても、このサイトへ頼むものは同じで、碑の束と散歩道は 1 回ずつ", null, async (page, reqs) => {
  await 答え待ち(page); await page.waitForTimeout(2500);
  const 初め = 自分の(reqs);
  must(初め.filter((p) => p === 束).length === 1 && 初め.filter((p) => p === 道).length === 1, `「近く」を押す前に、束と散歩道を 1 回ずつ読んでいない: ${初め.filter((p) => p.startsWith("/data/"))}`);
  for (const 名 of ["富岡", "金沢", "帯広", "山"]) {
    await 動かす(page, 名);
    if (await page.locator('#modes [data-mode="near"]').isVisible()) { await 近くへ(page); await page.waitForTimeout(500); }
    await page.waitForTimeout(1200);
    const 後 = 自分の(reqs).slice(初め.length);
    must(!後.length, `${名}へ動かしたら、このサイトへ頼んだ: ${後}`);
  }
  const 全 = 自分の(reqs);
  must(!全.some((p) => /\d+\/\d+\.json|tiles\.json|[?&]ll=/.test(p)), `地方の番号か座標が、このサイトへの要求に出ている: ${全}`);
  return `4 か所へ動かして、増えた要求 0（初めに ${初め.length}）`;
});

足す("碑の束は、最初の答えより先に頼まない。答えが読めない場所でも、同じように頼む", null, async (page, reqs) => {
  for (let i = 0; i < 50 && !page.待ち.length; i++) await page.waitForTimeout(100);
  must(page.待ち.length, "地形を止められていない（この検査が何も見ていない）");
  await page.waitForTimeout(1200);
  must(!自分の(reqs).some((p) => p === 束 || p === 道), "答えが出る前に、束か散歩道を頼んでいる");
  page.止める = false;
  for (const r of page.待ち.splice(0)) await r.abort().catch(() => {});
  for (let i = 0; i < 100 && !自分の(reqs).includes(束); i++) await page.waitForTimeout(100);
  must(自分の(reqs).includes(束) && 自分の(reqs).includes(道), "答えを読めなかった場所で、束を頼んでいない（読む・読まないが、場所で変わる）");
  return "答えのあとに頼む";
}, { setup: async (page) => { page.止める = true; page.待ち = [];
  await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.abort())); } });

足す("碑も境目も散歩道も無いと確かめた場所でだけ、席を外して「ありません」と言う", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page); await 境目を渡す(page, "無い");
  await 動かす(page, "豊洲");
  await 待つ(page, () => document.querySelector('#modes [data-mode="near"]').hidden, "何も無い場所で、「近く」の席が外れる");
  const r = await 見る(page);
  must(r.見 === "map" && r.一行 === "この近くに、災害の碑も土地の境目もありません", `無いことを言っていない: ${JSON.stringify(r)}`);
  await 境目を渡す(page, null); await 動かす(page, "東陽"); await 動かす(page, "豊洲"); await page.waitForTimeout(2600);
  must((await 席(page)).includes("near"), "境目を読めないのに、「近く」の席を外した");
  await 近くへ(page);
  const 読 = await 見る(page);
  must(!/ありません/.test(読.一行 + 読.頭) && 読.頭 === "土地の境目を、うまく読み込めませんでした", `読めないのに「無い」と言ったか、黙った: ${JSON.stringify(読)}`);
  return r.一行;
});

足す("碑の束を読めるまでと、読めなかったときは、席を残して「分かっていません」と言い、1 つの口で読み直せる", "豊洲", async (page, reqs) => {
  await 答え待ち(page); await 境目を渡す(page, "無い"); await 動かす(page, "東陽"); await 動かす(page, "豊洲"); await page.waitForTimeout(2600);
  must(page.束待ち, "束を止められていない（この検査が何も見ていない）");
  must((await 席(page)).includes("near"), "束を読んでいるあいだに、「近く」の席を外した");
  await 近くへ(page);
  const 途中 = await 見る(page);
  must(途中.頭 === "この場所を調べています" && !/ありません/.test(途中.一行), `途中なのに、無いと言っている: ${JSON.stringify(途中)}`);
  await page.束待ち.abort(); page.束待ち = null;
  await 待つ(page, () => /分かっていません/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
  await page.locator("#tall").click();
  const 後 = await 見る(page);
  must(後.状.join() === "うまく読み込めませんでした。この近くに碑が在るかどうかは分かっていません" && 後.口 === 1 && (await 席(page)).includes("near"), `読めなかったときの形が違う: ${JSON.stringify(後)}`);
  // 読めないまま、動かすたびに取りに行かない
  for (const 名 of ["東陽", "富岡", "豊洲"]) await 動かす(page, 名);
  await page.waitForTimeout(500);
  must(自分の(reqs).filter((p) => p === 束).length === 1, "読めなかった束を、動かすたびに取りに行っている");
  page.通す = true;
  await page.locator(".near-list__retry").click();
  await 待つ(page, () => document.getElementById("app").dataset.mode === "map" && /ありません/.test(document.getElementById("say").textContent), "読み直して、無いと分かったら、そう言う");
  must(自分の(reqs).filter((p) => p === 束).length === 2 && 自分の(reqs).filter((p) => p === 道).length === 1, "読めた散歩道まで、読み直している");
  return "途中 → 読めない → 読み直し";
}, { setup: (page) => page.route(`**${束}`, (r) => (page.通す ? r.fallback() : void (page.束待ち = r))) });

足す("「点線は順番です」は、番号か点線が見えているあいだだけ出る。遠ければ、いちばん近い目印の方角を言う", "富岡", async (page) => {
  await 答え待ち(page); await 境目を渡す(page, "無い"); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  const 近 = await 見る(page);
  must(近.番 >= 1 && 近.札 === "点線は順番です", `番号が見えているのに、断りが無い: ${JSON.stringify(近)}`);
  await page.locator("#tall").click();
  // 説明を上げると地図が狭くなる。残った地図に線が見えるなら、断りも見える
  const 上 = await page.evaluate(() => { const c = document.getElementById("card").getBoundingClientRect(), n = document.getElementById("nearNote").getBoundingClientRect();
    const 番 = [...document.querySelectorAll(".near-mark")].some((e) => { const q = e.getBoundingClientRect(); return e.checkVisibility() && q.top + 22 < c.top; });
    return { 番, 札: document.getElementById("nearNote").checkVisibility() && n.top >= c.top && n.bottom <= innerHeight }; });
  must(!上.番 || 上.札, "説明を上げたら、番号は見えているのに断りが隠れた");
  await page.locator("#tall").click();
  await 動かす(page, "東陽");
  await 待つ(page, () => /^いちばん近い目印は、木場公園/.test(document.getElementById("nearNote").textContent), "番号が入らない場所で、目印の方角を言う");
  const 遠 = await 見る(page);
  must(遠.番 === 0 && 遠.札 === "いちばん近い目印は、木場公園（西へ 430m）", `遠い目印の字が違う: ${JSON.stringify(遠)}`);
  await page.locator('#modes [data-mode="map"]').click();
  must((await 見る(page)).札 === "" && !await page.locator(".near-marks").isVisible(), "「地図」へ戻っても、断りか印が残っている");
  return 遠.札;
});

足す("番号が 1 つも見えず、点線だけが見える所でも、「点線は順番です」と言う", "点線だけ", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.getElementById("nearNote").checkVisibility(), "散歩道の 1 行が出る");
  const 線 = await page.evaluate(() => { const l = document.querySelector(".near-marks__dots"), m = l.getScreenCTM(), 点 = [...l.points].map((p) => p.matrixTransform(m)), 下 = document.getElementById("card").getBoundingClientRect().top;
    return l.checkVisibility() && 点.some((b, i) => { const a = 点[i - 1]; return a && Math.min(a.x, b.x) < 0 && Math.max(a.x, b.x) > innerWidth && [a, b].every((p) => p.y > 80 && p.y < 下); }); });
  const r = await 見る(page);
  must(線 && r.番 === 0, `点線だけが見える形になっていない（この検査が何も見ていない）: 線 ${線} ${JSON.stringify(r)}`);
  must(/^点線は順番です。いちばん近い目印は、.+（.+）$/.test(r.札), `点線が見えているのに、順番だと言っていない: ${JSON.stringify(r)}`);
  return r.札;
}, { viewport: { width: 320, height: 568 } });

足す("番号を押すと、そこがふつうの答えになり、番号は選ばれたまま残る", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 押す所の端のほうを押す。地図も同じ押しを受けると、目印から外れた所へ動いてしまう
  await page.evaluate(() => { window.取った = 0; document.getElementById("map").addEventListener("gotpointercapture", () => { 取った++; }); });
  await page.locator(".near-mark:visible", { hasText: "深川不動尊" }).click({ position: { x: 8, y: 36 } });
  must(await page.evaluate(() => 取った) === 0, "番号の押しを、下の地図も受けている");
  await 待つ(page, () => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6"), "押した番号が選ばれる");
  await 答え待ち(page); await page.waitForTimeout(500);
  const r = await 見る(page);
  must(/^ここは/.test(r.頭) && r.見 === "near" && r.札 === "点線は順番です", `ふつうの答えになっていないか、断りが消えた: ${JSON.stringify(r)}`);
  return r.頭;
});

足す("ほかの見かたから替えると、前の色も、写真も、年代の帯も残らず、戻すと「近く」の印が残らない", "富岡", async (page) => {
  await 答え待ち(page);
  await 待つ(page, () => document.querySelectorAll("#eras .era").length > 0, "年代が出る");
  const 形 = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]'), d = c.width && c.height ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
    let 塗 = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) 塗++;
    const 見える = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).length;
    return { 塗, 凡例: document.getElementById("legend").innerText.trim(), 写真: 見える('[data-layer="photo"] img'), 年代: 見える("#eras, #eraNote:not(:empty), .eras__label"), 番: 見える(".near-mark"), 一覧: 見える(".near-list"), 札: 見える("#nearNote") }; });
  const 選ぶ = (m) => page.locator(`#modes [data-mode="${m}"]`).click();
  for (const [m, 前] of [["land", (r) => r.塗 > 0 && r.凡例], ["meiji", (r) => r.塗 > 0 && r.凡例], ["photo", (r) => r.写真 > 0 && r.年代 > 0]]) {
    await 選ぶ(m);
    for (let i = 0; i < 80 && !前(await 形()); i++) await page.waitForTimeout(100);
    const 元 = await 形();
    must(前(元), `${m}: 前の見かたの色か写真が出ていない（この検査が何も見ていない）: ${JSON.stringify(元)}`);
    must(!元.番 && !元.一覧 && !元.札, `${m}: 「近く」のものが残っている: ${JSON.stringify(元)}`);
    await 近くへ(page); await page.waitForTimeout(700);   // 走っていた塗りが、あとから戻ってこないかも見る
    const r = await 形();
    must(!r.塗 && !r.凡例 && !r.写真 && !r.年代, `${m}から「近く」へ替えたのに、残っている: ${JSON.stringify(r)}`);
    must(r.番 > 0 && r.札, `${m}から替えたら、番号か断りが出ない: ${JSON.stringify(r)}`);
  }
  return "成り立ち・明治期・写真のどれからでも";
});

for (const [何, 返す, 期待] of [["地形の区分が無い", (r) => r.fulfill({ status: 404, body: "" }), null], ["地形を読めない", (r) => r.abort(), "土地の境目を、うまく読み込めませんでした"]])
  足す(`${何}場所では、境目のために、国土地理院へ余分に頼まない`, "豊洲", async (page, reqs) => {
    await 答え待ち(page); await page.waitForTimeout(2600);
    const 地形 = () => reqs.filter((u) => u.endsWith(".geojson"));
    // 地形の区分は、詳しい版と広い版の 2 枚で分かる（読めなければ 1 枚で止まる）。境目の 9 枚は頼まない
    const 初め = 地形().length;
    must(初め >= 1 && 初め <= 2, `地形に ${初め} 回頼んだ: ${地形()}`);
    // 豊洲は近くに碑も目印も無い。境目も無いと分かれば席を外し、読めなければ残して、そう言う
    must((await 席(page)).includes("near") === !!期待, `「近く」の席が違う: ${await 席(page)}`);
    if (期待) { await 近くへ(page); must((await 見る(page)).頭 === 期待, `言うことが違う: ${JSON.stringify(await 見る(page))}`); }
    for (const 名 of ["金沢", "豊洲"]) { await 動かす(page, 名); await page.waitForTimeout(400); }
    const 後 = 地形().length - 初め;
    must(後 <= 4, `2 か所へ動かして、地形に ${後} 回頼んだ`);
    return `1 か所めに ${初め} 回、あと 2 か所で ${後} 回`;
  }, { setup: (page) => page.route("**/*.geojson", 返す) });

for (const [幅, 高, 字] of [[390, 664, 1], [320, 568, 1], [320, 568, 2]])
  足す(`答えの字と、地図の印が同じ方角に見え、印は「ここ」の札に隠れない（${幅}px・字 ${字 * 100}%）`, "東陽", async (page) => {
    if (字 > 1) await page.evaluate((b) => { document.documentElement.style.fontSize = `${b * 100}%`; dispatchEvent(new Event("resize")); }, 字);
    await 答え待ち(page); await 近くへ(page);
    const 出た = [];
    for (const [名, 度] of [["北", 0], ["北東", 45], ["東", 90], ["南東", 135], ["南", 180], ["南西", 225], ["西", 270], ["北西", 315]]) {
      await 境目を渡す(page, [10 * Math.sin(度 * Math.PI / 180), 10 * Math.cos(度 * Math.PI / 180)]);
      await 動かす(page, "帯広"); await 動かす(page, "東陽");
      await 待つ(page, (n) => document.getElementById("gloss").textContent === `いちばん近いのは、${n}へ 10m 先` && document.querySelectorAll(".near-dot").length === 1, `${名}: 字と印が出る`, 名);
      const r = await page.evaluate(() => { const 箱 = (s) => document.querySelector(s).getBoundingClientRect(), 中 = (q) => [q.x + q.width / 2, q.y + q.height / 2];
        const d = 箱(".near-dot"), [x, y] = 中(d), [a, b] = 中(箱(".me")), 当 = (k) => d.left < k.right - 1 && k.left < d.right - 1 && d.top < k.bottom - 1 && k.top < d.bottom - 1;
        return { 向: (Math.atan2(x - a, b - y) * 180 / Math.PI + 360) % 360, px: Math.hypot(x - a, y - b), 重: 当(箱(".me")) || 当(箱(".me-label")) }; });
      const 狂 = Math.abs((r.向 - 度 + 540) % 360 - 180);
      must(狂 <= 46, `字は「${名}へ」なのに、印は ${r.向.toFixed()} 度に見える`);
      must(!r.重, `${名}: 印が「ここ」の点か札に重なる`);
      出た.push([狂, r.px]);
    }
    return `8 方角、ずれは ${Math.max(...出た.map((x) => x[0])).toFixed()} 度、「ここ」から ${Math.max(...出た.map((x) => x[1])).toFixed()}px まで`;
  }, { viewport: { width: 幅, height: 高 } });

// ---- 部品は、最初の答えのあとに読む（near-late.js） ----
{
  const 部品 = (u) => /\/(monument|near|walk|nearby-words|near-mode|near-list|near-marks)\.(js|css)$/.test(u.pathname);
  const 止める = async (page) => { page.止める = true; page.待ち = [];
    await page.route(部品, (r) => (page.止める ? void page.待ち.push(r) : r.fallback())); };
  const 放す = async (page, する = (r) => r.fallback()) => { page.止める = false; for (const r of page.待ち.splice(0)) await する(r); };
  const 番号が出る = (page) => 待つ(page, () => document.getElementById("app").dataset.mode === "near" && [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility())
    && getComputedStyle(document.querySelector(".near-marks")).position === "absolute", "番号が、部品の見た目で出る");

  足す("部品が届かなくても、最初の答えが出る。届く前に押しても、押したことが残る", "富岡", async (page, reqs) => {
    await 答え待ち(page);
    const 答え = await 見る(page);
    await 近くへ(page);
    const r = await 見る(page);
    must(page.待ち.length === 9, `部品を止められていない（この検査が何も見ていない）: ${page.待ち.length}`);
    must(r.見 === "near" && r.頭 === "この場所を調べています" && !/ありません/.test(r.一行), `押したことが消えたか、待つあいだの字が違う: ${JSON.stringify(r)}`);
    await page.waitForTimeout(2600);
    must((await 席(page)).includes("near"), "部品を待つあいだに、「近く」の席を外した");
    await 動かす(page, "豊洲"); await 動かす(page, "富岡");
    must(!自分の(reqs).some((p) => p === 束 || p === 道), "部品が届く前に、束か散歩道を頼んでいる");
    await 放す(page); await 番号が出る(page);
    must((await 見る(page)).頭 === 答え.頭, `届いたあと、目印の場所の答えが違う: ${JSON.stringify(await 見る(page))}`);
    must(自分の(reqs).filter((p) => p === 束).length === 1, "束を 1 回だけ読んでいない");
    return 答え.頭;
  }, { setup: 止める });

  足す("部品は、最初の答えより先に頼まない", null, async (page, reqs) => {
    for (let i = 0; i < 50 && !page.待ち.length; i++) await page.waitForTimeout(100);
    must(page.待ち.length, "地形を止められていない（この検査が何も見ていない）");
    await page.waitForTimeout(800);
    const 頼んだ = () => reqs.filter((u) => 部品(new URL(u)));
    must(!頼んだ().length, `答えが出る前に、部品を頼んでいる: ${頼んだ()}`);
    page.止める = false; for (const r of page.待ち.splice(0)) await r.abort().catch(() => {});
    for (let i = 0; i < 100 && 頼んだ().length < 9; i++) await page.waitForTimeout(100);
    must(頼んだ().length === 9, `答えを読めなかった場所で、部品を頼んでいない: ${頼んだ().length}`);
    return "答えのあとに 9 つ";
  }, { setup: async (page) => { page.止める = true; page.待ち = [];
    await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.abort())); } });

  足す("部品を読めないとき、席を残して「分かっていません」と言い、押せば読み直す", "富岡", async (page) => {
    await 答え待ち(page); await 近くへ(page);
    await 待つ(page, () => /分かっていません$/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
    await page.waitForTimeout(2600);
    must((await 席(page)).includes("near"), "部品を読めないのに、「近く」の席を外した");
    await page.locator("#tall").click();
    const 口 = page.locator("#nearList button"), r = await 見る(page), 枠 = await 口.boundingBox();
    must(!/ありません/.test(r.一行 + r.頭) && await 口.innerText() === "もう一度調べる" && 枠.width >= 44 && 枠.height >= 44, `読めなかったときの形が違う: ${JSON.stringify([r, 枠])}`);
    page.断る = false; await 口.click();
    await 番号が出る(page);
    await 待つ(page, () => document.querySelector("#nearList .near-list__items") && !document.querySelector("#nearList .near__again"), "読み直すと、一覧が出る");
    return r.頭;
  }, { setup: (page) => { page.断る = true; return page.route((u) => u.pathname === "/walk.js", (r) => (page.断る ? r.abort() : r.fallback())); } });

  足す("「近く」で終わったタブを開き直すと、部品が遅れても「近く」のまま始まる", "富岡", async (page) => {
    await 答え待ち(page); await 近くへ(page); await 番号が出る(page);
    await 止める(page); await page.reload({ waitUntil: "domcontentloaded" }); await 待つ(page, () => document.getElementById("app").dataset.mode === "near", "「近く」で始まる");
    for (let i = 0; i < 100 && page.待ち.length < 9; i++) await page.waitForTimeout(100);
    const r = await 見る(page);
    must(page.待ち.length === 9 && r.見 === "near" && r.頭 === "この場所を調べています", `待つあいだの形が違う: ${page.待ち.length} ${JSON.stringify(r)}`);
    await 放す(page); await 番号が出る(page);
    return (await 見る(page)).頭;
  });
}
