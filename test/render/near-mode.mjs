// 実描画 — 地図の下の帯の「近く」。画面につないだ全体を見る（印だけは walk.mjs、一覧だけは nearby-parts.mjs）。
//
// 碑と散歩道は配っているデータ。境目は、場所で決まる返事が要る所だけ、border の返りを差し替える。
import { crc32, deflateSync } from "node:zlib";
import { NEXT_BASE, must, watchTime, passTime } from "./lib.mjs";
import { 地図, 返す, タイル, addCopyOf } from "./basemap-fake.mjs";
import { METERS_PER_DEGREE, metersPerPixel } from "../map-math.mjs";

export const CASES = [];
const 束 = "/data/monument/all.json", 道 = "/data/walk.json";
const 所 = { 深川: [35.672062, 139.799647], 富岡: [35.672062, 139.799647], 豊洲: [35.6553, 139.7967], besideStop: [35.6730, 139.7985], 東陽: [35.67355, 139.81303], 点線だけ: [35.67281, 139.80396],   // 番号 7 と 8 のまん中。320px では、どちらも画面の外
  金沢: [36.5613, 136.6563], 帯広: [42.924, 143.196], 山: [43.45, 142.95] };
const 足す = (name, 始め, check, more = {}) => CASES.push({ name: `「近く」の画面: ${name}`, path: 始め ? `/?ll=${所[始め]}` : "/",
  origin: NEXT_BASE, viewport: { width: 390, height: 664 }, ...more, check,
  setup: async (page) => { await page.addInitScript(recordSeatChange); await more.setup?.(page); } });
// 下の帯の席が、最後に入れ替わった時刻を控える
const recordSeatChange = () => new MutationObserver((records) => {
  if (records.some((r) => r.target.matches?.("#modes [data-mode]"))) window.seatsChangedAt = performance.now();
}).observe(document, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
const 待つ = (page, fn, 名, 渡す = null, timeout = 20000) => page.waitForFunction(fn, 渡す, { timeout }).catch(() => { throw new Error(`${名}（待っても、そうならない）`); });
const 答え待ち = (page) => 待つ(page, () => { const t = document.getElementById("gloss").textContent.trim(); return t.length > 2 && !t.endsWith("調べています"); }, "答えが出る");
const 席 = (page) => page.evaluate(() => [...document.querySelectorAll("#modes [data-mode]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mode).join());
// 帯は、席が入れ替わってから 0.3 秒、押しを受けない（mode-bar.js）。受けるようになってから押す。近くへ は、見かたが替わったことも見る
const pressNear = async (page) => {
  await 待つ(page, () => performance.now() - (window.seatsChangedAt ?? -Infinity) > 300, "下の帯が、押しを受ける");
  await page.locator('#modes [data-mode="near"]').click();
};
const 近くへ = async (page) => {
  await pressNear(page);
  await 待つ(page, () => document.getElementById("app").dataset.mode === "near", "「近く」を押して、見かたが替わる", null, 5000);
};
// 現在地のボタンで、その場所へ動かす。URL の ll は使わない
const moveTo = async (page, 名) => {
  await page.evaluate(([la, lo]) => { Object.defineProperty(navigator, "geolocation", { configurable: true,
    value: { getCurrentPosition: (ok) => ok({ coords: { latitude: la, longitude: lo } }) } }); }, 所[名]);
  await page.click("#here");
  // 「くわしく」の行き先は、その場所の答えが届いたときに替わる。前の場所の答えを、読み違えない
  await 待つ(page, ([la, lo]) => { const ll = new URL(document.getElementById("deepLink").href).searchParams.get("ll")?.split(","); return ll && Math.abs(ll[0] - la) < .0001 && Math.abs(ll[1] - lo) < .0001; }, `${名}へ動く`, 所[名]);
};
// 席の並びが変わってから 300 ミリ秒は、帯が押しを受けない（mode-bar.js）。それが過ぎるまで待つ
const 動かす = async (page, 名) => { await moveTo(page, 名); await 答え待ち(page); await page.waitForTimeout(320); };   // 短い待ちは、時計を進めるより待つほうが速い
// 無い、のときは、本物と同じく 9 枚とも読めて、500m より先まで見た形。読めなければ null
const 境目を渡す = (page, v) => page.evaluate(([v, perDegree]) => {
  Konjaku.border = async (point) => {
    const evidence = { tiles: 9, absent: 0, unread: 0 };
    if (v === null) return null;
    if (v === "無い") return { ok: false, state: "absent", why: "遠い", evidence: { ...evidence, readableMeters: 600 } };
    const to = { lon: point.lon + v[0] / (perDegree * Math.cos(point.lat * Math.PI / 180)), lat: point.lat + v[1] / perDegree };
    return { ok: true, state: "ok", value: "水部", from: "旧水部", m: Math.hypot(...v), 方角: KonjakuDisplacement.directionBetween(point, to), 点: to, evidence };
  };
}, [v, METERS_PER_DEGREE]);
// 計測（/api/events）は、場所を送らないことを別の検査が見ている
const 自分の = (reqs) => reqs.filter((u) => u.startsWith(NEXT_BASE) && u !== `${NEXT_BASE}/api/events`).map((u) => u.slice(NEXT_BASE.length));
const 見る = (page) => page.evaluate(() => ({ 頭: document.getElementById("gloss").textContent, 札: document.getElementById("nearNote").checkVisibility() ? document.getElementById("nearNote").textContent : "",
  一行: document.getElementById("say").checkVisibility() ? document.getElementById("say").textContent : "", 見: document.getElementById("app").dataset.mode,
  番: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).length, 状: [...document.querySelectorAll(".near-list__status")].map((e) => e.textContent), 口: document.querySelectorAll(".near-list__retry").length }));

const nothingNear = "この近くに、災害の碑も土地の境目もありません";
const noMonument = "500m以内に、この資料の碑はありません";
// 山のまわりの地形分類 9 枚は、本物でも 404。返事の速さに頼らないよう、ここで返す
const emptyMountain = (page) => page.route(/\/experimental_landformclassification1\/16\/5879[0-2]\/2396[7-9]\.geojson/, (r) => r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" }));
// 「近く」の押し、見かたの変わり、境目の答えの届きを、起きた順に控える。境目の答えは変えない（差し替えるなら、これより先に）
const watchNear = (page) => page.evaluate(() => {
  const app = document.getElementById("app"), ask = Konjaku.border;
  window.nearTrail = [];
  new MutationObserver((list) => list.forEach((m, i) => {
    const to = list[i + 1]?.oldValue ?? app.dataset.mode;
    if (m.oldValue !== to) nearTrail.push(`${m.oldValue}→${to}`);
  })).observe(app, { attributes: true, attributeOldValue: true, attributeFilter: ["data-mode"] });
  addEventListener("pointerup", (e) => { if (e.target.closest('#modes [data-mode="near"]')) nearTrail.push("押す"); }, true);
  Konjaku.border = async ({ lon, lat }) => {
    const here = window.borderHere = { lat, state: "" };
    let v = null;
    try { v = await ask({ lon, lat }); return v; } finally { here.state = v?.ok ? "在る" : v?.state === "absent" && !v.evidence.unread ? "無い" : "読めない"; nearTrail.push(`境目が${here.state}`); }
  };
});
// 落ちたときに、押す前に「地図」へ戻っていたのか、押して替わったあとに戻ったのかを言う
const nearTrail = async (page) => {
  const t = await page.evaluate(() => nearTrail), press = t.lastIndexOf("押す"), back = t.lastIndexOf("near→map");
  return `${press < 0 ? "押していない" : back < 0 ? "「地図」へ戻っていない" : back < press ? "押す前に「地図」へ戻っていた" : "押して替わったあと「地図」へ戻った"}（${t.join("、")}）`;
};

足す("地図をどこへ動かしても、このサイトへ頼むものは同じで、碑の束と散歩道は 1 回ずつ", null, async (page, reqs) => {
  await 答え待ち(page); await passTime(page, 2500);
  const 初め = 自分の(reqs);
  must(初め.filter((p) => p === 束).length === 1 && 初め.filter((p) => p === 道).length === 1, `「近く」を押す前に、束と散歩道を 1 回ずつ読んでいない: ${初め.filter((p) => p.startsWith("/data/"))}`);
  await watchNear(page);
  for (const 名 of ["富岡", "金沢", "帯広", "山"]) {
    await page.evaluate(() => { nearTrail.length = 0; });
    await 動かす(page, 名);
    if (名 !== "山") {
      must((await 席(page)).includes("near"), `${名}で、「近く」の席が無い: ${await nearTrail(page)}`);
      await 近くへ(page); await passTime(page, 500);
      must((await 見る(page)).見 === "near", `${名}で「近く」を押しても、替わらない（この検査が何も見ていない）: ${await nearTrail(page)}`);
    } else {
      // 山のまわりには、詳しい地形の地図が無い。境目が無いとは言えないので、「近く」のまま、席も残る
      await 待つ(page, (la) => Math.abs(borderHere.lat - la) < .0001 && borderHere.state, "山の境目の答えが届く", 所.山[0]);
      await passTime(page, 2400);
      const r = await 見る(page), seat = (await 席(page)).includes("near");
      must(await page.evaluate(() => borderHere.state) === "無い", `山の境目が「無い」にならない（この検査が何も見ていない）: ${await nearTrail(page)}`);
      must(seat && r.見 === "near" && r.頭 === noMonument && !r.一行, `地形の地図が無い山で、「近く」が消えたか、碑のほかのことを言った: ${await nearTrail(page)} ${JSON.stringify(r)}・席は${seat ? "残る" : "外れる"}`);
    }
    await passTime(page, 1200);
    const 後 = 自分の(reqs).slice(初め.length);
    must(!後.length, `${名}へ動かしたら、このサイトへ頼んだ: ${後}`);
  }
  const 全 = 自分の(reqs);
  must(!全.some((p) => /\d+\/\d+\.json|tiles\.json|[?&]ll=/.test(p)), `地方の番号か座標が、このサイトへの要求に出ている: ${全}`);
  return `4 か所へ動かして、増えた要求 0（初めに ${初め.length}）`;
}, { setup: async (page) => { await watchTime(page); await emptyMountain(page); } });

// 境目の答えを止めておき、無いと分かる時を、押しの前と後に決めて作る
for (const before of [true, false])
  足す(`何も無いと分かるのが、${before ? "押す前（席が決まったあと）" : "押したすぐあと"}でも、「地図」へ戻って「ありません」と言い、前の印も一覧も高さの色も残らない`, "金沢", async (page) => {
    const left = async () => ({ 高さ: await 高さを見る(page), ...await page.evaluate(() => ({ 印: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).length, 行: document.querySelectorAll("#nearList li").length, markLegend: document.querySelectorAll("#legend li").length })) });
    const back = async (when) => {
      const r = await 見る(page), l = await left();
      must(r.見 === "map" && r.一行 === nothingNear, `${when}、「地図」へ戻らないか、無いと言わない: ${await nearTrail(page)} ${JSON.stringify(r)}`);
      must(!l.印 && !l.行 && !l.markLegend && !l.高さ.色 && !l.高さ.説明 && l.高さ.出典 === "ふつう" && !r.札, `${when}、前の印・一覧・印の説明・高さの色のどれかが残っている: ${await nearTrail(page)} ${JSON.stringify([l, r.札])}`);
    };
    await 答え待ち(page); await 近くへ(page); await 色が(page, "ok");
    await 待つ(page, () => document.querySelector("#nearList li"), "金沢の一覧が出る");   // 境目の答えが届くまで、行は出ない
    const had = await left();
    must(had.印 && had.行 && had.markLegend && had.高さ.色 && had.高さ.説明, `金沢で、印・一覧・印の説明・高さの色が出ていない（この検査が何も見ていない）: ${JSON.stringify(had)}`);
    if (!before) await page.locator('#modes [data-mode="map"]').click();
    await page.evaluate(() => { Konjaku.border = () => new Promise((ok) => { window.sendNone = () => ok({ ok: false, state: "absent", why: "遠い", evidence: { tiles: 9, absent: 0, unread: 0, readableMeters: 600 } }); }); });
    await watchNear(page);
    await moveTo(page, "豊洲"); await passTime(page, before ? 2400 : 320);
    if (!before) await 近くへ(page);
    const wait = await 見る(page);
    must(wait.見 === "near" && wait.頭 === "この場所を調べています", `境目を待つあいだの形が違う（この検査が何も見ていない）: ${await nearTrail(page)} ${JSON.stringify(wait)}`);
    await page.evaluate(() => sendNone());
    await 待つ(page, () => document.getElementById("app").dataset.mode === "map", "無いと分かったら、「地図」へ戻る").catch(async (e) => { throw new Error(`${e.message}: ${await nearTrail(page)}`); });
    await passTime(page, 500); await back("無いと分かったとき");
    if (before) {
      must((await 席(page)).includes("near"), "席が決まったあとなのに、「近く」の席が動いた");
      await pressNear(page); await passTime(page, 500); await back("残った席を押したとき");   // 替わってすぐ「地図」へ戻るので、替わったところは待たない
    }
    const t = await nearTrail(page);
    must(t.startsWith(before ? "押す前に" : "押して替わったあと"), `作りたかった順になっていない（この検査が何も見ていない）: ${t}`);
    return t;
  }, { setup: async (page) => { await watchTime(page); await 標高を返す(page); } });

// 軽井沢のように、詳しい地形の地図が 1 枚も配られていない土地。開いたときから席が在り、押すと碑のことだけを言う
足す("詳しい地形の地図が無い土地でも、席は残り、押すと碑のことだけを言う", "山", async (page) => {
  await 答え待ち(page); await passTime(page, 2600);
  must((await 席(page)).includes("near"), `開いたとき、「近く」の席が消えた: ${await 席(page)}`);
  await 近くへ(page); await passTime(page, 500);
  const r = await 見る(page);
  must(r.見 === "near" && r.頭 === noMonument && !r.一行 && !r.口 && !r.状.length, `押したあとの字が違う: ${JSON.stringify(r)}`);
  return r.頭;
}, { setup: async (page) => { await watchTime(page); await emptyMountain(page); } });

足す("地図の無いタイルに、読めないタイルが 1 枚混ざれば「読み込めませんでした」と言い、調べ直して読めたら替わる", "山", async (page) => {
  await 答え待ち(page); await passTime(page, 2600);
  must((await 席(page)).includes("near"), `「近く」の席が消えた: ${await 席(page)}`);
  await 近くへ(page); await passTime(page, 500);
  const mixed = await 見る(page);
  must(page.brokenCount && mixed.頭 === "土地の境目を、うまく読み込めませんでした" && mixed.口 === 1, `読めないと言わないか、調べ直せない: ${page.brokenCount} ${JSON.stringify(mixed)}`);
  page.isBroken = false;
  await page.evaluate(() => document.querySelector(".near-list__retry").click());   // 口は、上げる前の説明の中に在る
  await 待つ(page, (t) => document.getElementById("gloss").textContent === t, "調べ直すと、碑のことだけを言う形に替わる", noMonument);
  must(!(await 見る(page)).口, "読めたのに、調べ直す口が残っている");
  return `${mixed.頭} → ${noMonument}`;
}, { setup: async (page) => {
  await watchTime(page); await emptyMountain(page);
  page.isBroken = true; page.brokenCount = 0;
  await page.route(/\/experimental_landformclassification1\/16\/58792\/23969\.geojson/, (r) => (page.isBroken ? (page.brokenCount++, r.abort()) : r.fallback()));
} });

// 場所ごとに名の違う碑と境目を出し、出ている字がどの場所のものかを見る。豊洲には碑が無く、境目は分からない
const placeNames = ["富岡", "東陽"];
for (const [width, viewport] of [["狭い幅", { width: 390, height: 664 }], ["広い幅", { width: 1280, height: 800 }]])
  足す(`場所を続けて 2 回替え、前の場所の返事が遅れて届いても、出る字は後の場所のものだけ（${width}）`, "富岡", async (page) => {
    await page.evaluate(() => { window.held = [];
      Konjaku.border = ({ lon, lat }) => new Promise((ok) => held.push({ lat, answer: (name) => ok(name
        ? { ok: true, state: "ok", value: `${name}の区分`, from: "手前の区分", m: 40, 方角: "E", 点: { lon: lon + .0004, lat }, evidence: { tiles: 9, absent: 0, unread: 0 } }
        : { ok: false, state: "absent", why: "足元が無い", evidence: { tiles: 8, absent: 1, unread: 0 } }) })); });
    const release = async (place, name) => {
      await 待つ(page, (lat) => held.some((h) => Math.abs(h.lat - lat) < .0001), `${place}の境目を頼む`, 所[place][0]);
      await page.evaluate(([lat, name]) => { const isHere = (h) => Math.abs(h.lat - lat) < .0001; for (const h of held.filter(isHere)) h.answer(name); held = held.filter((h) => !isHere(h)); }, [所[place][0], name]);
    };
    const onlyFrom = async (place, when) => {
      const text = await page.evaluate(() => ["gloss", "nearNote", "nearList", "say"].map((id) => document.getElementById(id)).filter((e) => !e.hidden).map((e) => e.textContent).join("｜"));
      for (const name of placeNames) for (const kind of ["碑", "区分"]) must(text.includes(`${name}の${kind}`) === (name === place), `${when}: ${name}の${kind}が${name === place ? "無い" : "残っている"}: ${text}`);
      return text;
    };
    const settled = () => 待つ(page, () => /富岡の区分/.test(document.getElementById("nearList").textContent), "富岡の碑と境目が出る");
    // 初めの場所の境目は、差し替える前に頼んでいる。いちど離れて戻り、作りものの返事にそろえる
    await 答え待ち(page); await moveTo(page, "東陽"); await moveTo(page, "富岡"); await release("富岡", "富岡");
    await 近くへ(page); await settled(); await onlyFrom("富岡", "はじめ");
    // 境目の返事が、後の場所、前の場所の順に届く
    await release("東陽", "東陽"); await moveTo(page, "東陽"); await moveTo(page, "豊洲"); await release("豊洲", null);
    await 待つ(page, (t) => document.getElementById("gloss").textContent === t, "豊洲の答えが出る", noMonument);
    const first = await onlyFrom("豊洲", "後の場所の返事が届いたとき");
    await release("東陽", "東陽"); await passTime(page, 600);
    must(await onlyFrom("豊洲", "前の境目が遅れて届いたとき") === first, "前の場所の境目の返事で、字が替わった");
    // 地形の返事が遅れ、前の場所の答えが出ないうちに、次へ動く
    page.holdsLand = true; page.heldLand = [];
    await page.evaluate(([la, lo]) => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (ok) => ok({ coords: { latitude: la, longitude: lo } }) } }), 所.帯広);
    await page.click("#here");
    for (let i = 0; i < 50 && !page.heldLand.length; i++) await page.waitForTimeout(100);
    must(page.heldLand.length, "帯広の地形を止められていない（この検査が何も見ていない）");
    page.holdsLand = false;
    await moveTo(page, "富岡"); await release("富岡", "富岡"); await settled();
    const again = await onlyFrom("富岡", "戻ったとき");
    for (const r of page.heldLand.splice(0)) await r.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "" });
    await passTime(page, 600);
    must(await onlyFrom("富岡", "前の地形が遅れて届いたとき") === again, "前の場所の地形の返事で、字が替わった");
    return `豊洲は「${noMonument}」だけ・富岡は自分の碑と境目だけ`;
  }, { viewport, setup: async (page) => {
    await watchTime(page);
    const places = placeNames.map((name) => [name, ...所[name]]);
    await page.route("**/monument.js", async (r) => {
      const a = await r.fetch();
      await r.fulfill({ response: a, body: `${await a.text()}
;(() => { const read = KonjakuMonument.束を読む;
KonjakuMonument.束を読む = async (...a) => { const r = await read(...a); return { ...r, items: ${JSON.stringify(places)}.map(([name, lat, lon]) => ({ ...r.items[0], id: name, name: name + "の碑", lat: lat + .0005, lon })) }; }; })();` });
    });
    await page.route("**/*.geojson", (r) => (page.holdsLand ? void page.heldLand.push(r) : r.fallback()));
  } });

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
  await 境目を渡す(page, null); await 動かす(page, "東陽"); await 動かす(page, "豊洲"); await passTime(page, 2600);
  must((await 席(page)).includes("near"), "境目を読めないのに、「近く」の席を外した");
  await 近くへ(page);
  const 読 = await 見る(page);
  must(!/ありません/.test(読.一行 + 読.頭) && 読.頭 === "土地の境目を、うまく読み込めませんでした", `読めないのに「無い」と言ったか、黙った: ${JSON.stringify(読)}`);
  return r.一行;
}, { setup: watchTime });

足す("碑の束を読めるまでと、読めなかったときは、席を残して「読み込めませんでした」と言い、1 つの口で読み直せる", "豊洲", async (page, reqs) => {
  const held = (url) => url.endsWith(束);
  await 答え待ち(page); await 境目を渡す(page, "無い"); await 動かす(page, "東陽"); await 動かす(page, "豊洲"); await passTime(page, 2600, held);
  must(page.束待ち, "束を止められていない（この検査が何も見ていない）");
  must((await 席(page)).includes("near"), "束を読んでいるあいだに、「近く」の席を外した");
  await 近くへ(page);
  const 途中 = await 見る(page);
  must(途中.頭 === "この場所を調べています" && !/ありません/.test(途中.一行), `途中なのに、無いと言っている: ${JSON.stringify(途中)}`);
  await page.束待ち.abort(); page.束待ち = null;
  await 待つ(page, () => /災害の碑を、うまく読み込めませんでした/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
  await page.locator("#tall").click();
  const 後 = await 見る(page);
  must(後.状.join() === "災害の碑を、うまく読み込めませんでした" && 後.口 === 1 && (await 席(page)).includes("near"), `読めなかったときの形が違う: ${JSON.stringify(後)}`);
  // 読めないまま、動かすたびに取りに行かない
  for (const 名 of ["東陽", "富岡", "豊洲"]) await 動かす(page, 名);
  await passTime(page, 500);
  must(自分の(reqs).filter((p) => p === 束).length === 1, "読めなかった束を、動かすたびに取りに行っている");
  page.通す = true;
  await page.locator(".near-list__retry").click();
  await 待つ(page, () => document.getElementById("app").dataset.mode === "map" && /ありません/.test(document.getElementById("say").textContent), "読み直して、無いと分かったら、そう言う");
  must(自分の(reqs).filter((p) => p === 束).length === 2 && 自分の(reqs).filter((p) => p === 道).length === 1, "読めた散歩道まで、読み直している");
  return "途中 → 読めない → 読み直し";
}, { setup: async (page) => { await watchTime(page); await page.route(`**${束}`, (r) => (page.通す ? r.fallback() : void (page.束待ち = r))); } });

足す("「点線は、散歩道の順番です」は、番号か点線が見えているあいだだけ出る。遠ければ、いちばん近い目印の方角を言う", "富岡", async (page) => {
  await 答え待ち(page); await 境目を渡す(page, "無い"); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  const 近 = await 見る(page);
  must(近.番 >= 1 && 近.札 === "点線は、散歩道の順番です", `番号が見えているのに、断りが無い: ${JSON.stringify(近)}`);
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
  must((await 見る(page)).札 === "" && !await page.locator(":not(.edge-mark) > .near-marks").isVisible(), "「地図」へ戻っても、断りか印が残っている");
  return 遠.札;
});

足す("番号が 1 つも見えず、点線だけが見える所でも、「点線は、散歩道の順番です」と言う", "点線だけ", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.getElementById("nearNote").checkVisibility(), "散歩道の 1 行が出る");
  const 線 = await page.evaluate(() => { const l = document.querySelector(".near-marks__dots"), m = l.getScreenCTM(), 点 = [...l.points].map((p) => p.matrixTransform(m)), 下 = document.getElementById("card").getBoundingClientRect().top;
    return l.checkVisibility() && 点.some((b, i) => { const a = 点[i - 1]; return a && Math.min(a.x, b.x) < 0 && Math.max(a.x, b.x) > innerWidth && [a, b].every((p) => p.y > 80 && p.y < 下); }); });
  const r = await 見る(page);
  must(線 && r.番 === 0, `点線だけが見える形になっていない（この検査が何も見ていない）: 線 ${線} ${JSON.stringify(r)}`);
  must(/^点線は、散歩道の順番です。いちばん近い目印は、.+（.+）$/.test(r.札), `点線が見えているのに、順番だと言っていない: ${JSON.stringify(r)}`);
  return r.札;
}, { viewport: { width: 320, height: 568 } });

足す("番号を押すと、そこがふつうの答えになり、番号は選ばれたまま残る", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 押す所の端のほうを押す。地図も同じ押しを受けると、目印から外れた所へ動いてしまう
  await page.evaluate(() => { window.取った = 0; window.すべった = false; new MutationObserver(() => { すべった = true; }).observe(document.getElementById("map"), { attributeFilter: ["data-sliding"] });
    document.getElementById("map").addEventListener("gotpointercapture", () => { 取った++; }); });
  await page.locator(".near-mark:visible", { hasText: "深川不動尊" }).click({ position: { x: 8, y: 36 } });
  must(await page.evaluate(() => すべった), "番号を押したとき、地図がすべらずに飛んだ");
  must(await page.evaluate(() => 取った) === 0, "番号の押しを、下の地図も受けている");
  await 待つ(page, () => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6"), "押した番号が選ばれる");
  await 答え待ち(page); await page.waitForTimeout(500);
  const r = await 見る(page);
  must(/^ここは/.test(r.頭) && r.見 === "near" && r.札 === "点線は、散歩道の順番です", `ふつうの答えになっていないか、断りが消えた: ${JSON.stringify(r)}`);
  return r.頭;
});

// 「ここ」から [東, 南] px の所に、境目の印が来るまで待つ（前の場所の印を拾わない）
const 一px = metersPerPixel(35.672, 16);   // 富岡で、地図の 1px が何 m か
const 境目が来る = (page, 差) => 待つ(page, ([a, b]) => { const 中 = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, d = document.querySelector(".near-dot--border");
  return d && Math.hypot(中(d)[0] - 中(document.querySelector(".me"))[0] - a, 中(d)[1] - 中(document.querySelector(".me"))[1] - b) < 4; }, "境目の印が来る", 差);
for (const [名, 幅, 高] of [["スマホ", 390, 664], ["字の大きい小さな端末", 320, 568]])
足す(`碑と境目の印を押すと、「ここ」は動かず、一覧のその行が選ばれて見える（${名}）`, "富岡", async (page) => {
  if (幅 === 320) await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
  await 答え待ち(page); await 境目を渡す(page, [80, 40]); await 動かす(page, "東陽"); await 動かす(page, "富岡"); await 近くへ(page);
  // 字が大きいと印がずれるので、位置ではなく、富岡の答えと、渡した境目の行で見る
  await 待つ(page, (ll) => document.getElementById("deepLink").href.includes(ll) && document.querySelector(".near-dot--border")
    && / 90m/.test(document.querySelector(".near-list__item:has(.near-list__mark--border)")?.textContent), "渡した境目の行", 所.富岡[0].toFixed(5));
  const 場所 = () => page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1")); return `${v.lat},${v.lon}`; });
  const 元 = await 場所(), 見た = [];
  for (const 種 of ["border", "monument"]) {
    // 印の真ん中から 9px 外れた所。印の絵の外でも、押せる広さの中
    const 点 = await page.evaluate((種) => [...document.querySelectorAll(`.near-dot--${種}`)].flatMap((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return [[9, 0], [-9, 0], [0, -9], [0, 9]].map(([a, b]) => ({ x: x + a, y: y + b, id: e.dataset.id })); }).find((p) => { const e = document.elementFromPoint(p.x, p.y); return e?.closest("#map") && !e.closest("button,details,a"); }), 種);
    if (!点) { must(種 === "monument" && 幅 === 320, `${種}: 押せる印が無い（この検査が何も見ていない）`); continue; }
    await page.waitForTimeout(500);   // 前の押しの「続けて 2 回」に入れない
    await page.mouse.click(点.x, 点.y);
    const r = await page.evaluate(() => { const 選 = [...document.querySelectorAll(".near-list [aria-current]")], c = document.getElementById("card").getBoundingClientRect(), q = 選[0]?.getBoundingClientRect();
      return { 数: 選.length, 字: 選[0]?.innerText, 形: 選[0]?.querySelector(".near-list__mark").className, 見える: !!q && q.top < c.bottom && q.bottom > c.top && (q.top >= c.top || q.bottom >= c.bottom), 声: document.getElementById("voice").textContent, 滑: document.getElementById("map").hasAttribute("data-sliding") }; });
    must(r.数 === 1 && r.形.includes(種) && r.声 === r.字, `${種}の印を押しても、その行が選ばれない: ${JSON.stringify(r)}`);
    must(r.見える, `${種}: 選ばれた行が、板の外に在る`);
    must(!r.滑 && await 場所() === 元, `${種}の印を押したら、「ここ」が動いた`);
    見た.push(r.字.split("\n")[1]);
  }
  await page.locator('#modes [data-mode="map"]').click(); await 近くへ(page);
  must(!await page.locator(".near-list [aria-current]").count(), "見かたを替えても、前の行が選ばれたまま");
  return 見た.join(" ／ ");
}, { viewport: { width: 幅, height: 高 } });

// 広い幅は、板の下に 3 つのボタンを留めている。その陰に在る行を選んだら、ボタンの上まで送る。背の低い画面で送るのは、板の外の器。
for (const [width, height, scale] of [[844, 390, 1], [1280, 360, 1], [1280, 600, 1.5]])
足す(`印を押すと、ボタンの陰に在った行が、3 つのボタンの上に出る（${width}×${height}${scale > 1 ? "・字 150%" : ""}）`, "富岡", async (page) => {
  if (scale > 1) await page.evaluate((n) => { document.documentElement.style.fontSize = `${n * 100}%`; }, scale);
  await 答え待ち(page); await 境目を渡す(page, [80, 40]); await 動かす(page, "東陽"); await 動かす(page, "富岡"); await 近くへ(page);
  await 待つ(page, () => document.querySelector(".near-dot--border") && / 90m/.test(document.querySelector(".near-list__item:has(.near-list__mark--border)")?.textContent), "渡した境目の行");
  await page.waitForTimeout(500);
  const measure = () => page.evaluate(() => {
    const row = document.querySelector(".near-list__item:has(.near-list__mark--border)").getBoundingClientRect(), list = document.querySelector(".stack");
    const card = document.getElementById("card"), scroller = card.scrollHeight > card.clientHeight + 1 && getComputedStyle(card).overflowY !== "visible" ? card : list;
    return { top: row.top, bottom: row.bottom, from: scroller.getBoundingClientRect().top, to: document.querySelector(".act__row").getBoundingClientRect().top, current: !!document.querySelector(".near-list [aria-current] .near-list__mark--border") };
  });
  // 行を、ボタンの陰に置く
  await page.evaluate(() => { const row = document.querySelector(".near-list__item:has(.near-list__mark--border)"), buttons = document.querySelector(".act__row").getBoundingClientRect();
    for (const e of [document.getElementById("card"), document.querySelector(".stack")]) { e.scrollTop = 0; e.scrollTop += row.getBoundingClientRect().bottom - buttons.bottom + 2; } });
  const before = await measure();
  must(!before.current && before.bottom > before.to + 10, `行が、ボタンの陰に無い（この検査が何も見ていない）: ${JSON.stringify(before)}`);
  const dot = await page.evaluate(() => { const r = document.querySelector(".near-dot--border").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(dot.x, dot.y);
  const after = await measure();
  must(after.current, "境目の印を押しても、その行が選ばれない");
  must(after.top >= after.from - 1 && after.bottom <= after.to + 1, `選んだ行が、3 つのボタンの上に出ない: ${JSON.stringify(after)}`);
  return `行の下 ${Math.round(before.bottom)} → ${Math.round(after.bottom)}（ボタンの上 ${Math.round(after.to)}）`;
}, { viewport: { width, height } });

足す("番号の押せる広さの中でも、碑か境目の印のほうが近ければ、そちらを選ぶ", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 番号のすぐ横に境目を置く（「ここ」から番号への向きに、20px ずらす）
  const 差 = await page.evaluate(() => { const 中 = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [x, y] = 中(document.querySelector(".me"));
    const [a, b] = [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map(中).find(([a, b]) => Math.hypot(a - x, b - y) > 50); return [a - x, b - y]; });
  await 境目を渡す(page, [差[0] * 一px, -(差[1] - 21) * 一px]); await 動かす(page, "東陽"); await 動かす(page, "富岡");
  await 境目が来る(page, [差[0], 差[1] - 21]);
  const 点 = await page.evaluate(() => { const r = document.querySelector(".near-dot--border").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return { x, y, 番号の中: !!document.elementFromPoint(x, y)?.closest(".near-mark") }; });
  must(点.番号の中, "境目の印が、番号の押せる広さの中に無い（この検査が何も見ていない）");
  await page.mouse.click(点.x, 点.y);
  must(await page.evaluate(() => document.querySelector(".near-list [aria-current] .near-list__mark--border") && !document.getElementById("map").hasAttribute("data-sliding")), "近い境目ではなく、番号を選んだ");
  return "境目";
});

for (const [placeName, width, height] of [["富岡", 390, 664], ["豊洲", 390, 664], ["金沢", 320, 568], ["金沢", 390, 664]])
足す(`印の説明は、見えている印の種類だけを並べ、ほかの物と重ならず、「地図」へ戻すと消える（${placeName}・幅 ${width}）`, placeName, async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll("#legend li").length > 0, "印の説明が出る");
  if (placeName === "金沢") await 待つ(page, () => document.querySelector(".near-height-key")?.checkVisibility(), "土地の高さの説明が出る");
  await passTime(page, 1500);   // 碑・境目・目印は、別々に届く
  const r = await page.evaluate(() => {
    const rectOf = (e) => e.getBoundingClientRect(), L = rectOf(document.getElementById("legend")), cardRect = rectOf(document.getElementById("card")), searchRect = rectOf(document.getElementById("bar"));
    // 真ん中が、板と検索欄に隠れていない印
    const isSeen = (s) => [...document.querySelectorAll(`#nearby ${s}`)].some((e) => { const q = rectOf(e), x = q.x + q.width / 2, y = q.y + q.height / 2;
      return e.checkVisibility() && x >= 0 && x <= innerWidth && y <= innerHeight && y > searchRect.bottom && y < cardRect.top; });
    const overlaps = ["#heightKey > *", "#attrib", ".me", ".me-label", "#bar"].filter((s) => { const e = document.querySelector(s), q = e?.checkVisibility() ? rectOf(e) : null; return q && q.left < L.right && L.left < q.right && q.top < L.bottom && L.top < q.bottom; });
    return { names: [...document.querySelectorAll("#legend li")].map((e) => e.innerText.trim()), expected: [[".near-dot--monument", "災害の碑"], [".near-dot--border", "土地の境目"], [".near-mark", "散歩道の目印"]].filter(([s]) => isSeen(s)).map(([, n]) => n),
      visible: document.getElementById("legend").checkVisibility(), overlaps, sampleColors: [...document.querySelectorAll("#legend .near-mark__n")].map((e) => getComputedStyle(e).backgroundColor), markColor: getComputedStyle(document.querySelector("#nearby .near-mark__n") ?? document.body).backgroundColor };
  });
  must(r.visible && r.names.length && r.names.join() === r.expected.join(), `見えている印と、説明が違う: ${JSON.stringify(r)}`);
  must(!r.overlaps.length, `印の説明が ${r.overlaps} に重なる`);
  must(r.sampleColors.every((c) => c === r.markColor), "説明の色が、地図の印と違う");
  await page.locator('#modes [data-mode="map"]').click();
  must(!await page.locator("#legend").isVisible() && !await page.locator("#legend li").count(), "「地図」へ戻しても、印の説明が残っている");
  return r.names.join("、");
}, { viewport: { width, height }, setup: async (page) => { await watchTime(page); await 標高を返す(page); } });

足す("印の説明は、広い幅では出ない。幅を狭めると出て、広げると消える。一覧は、どちらでも出る", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  const listed = () => page.evaluate(() => document.getElementById("nearList").checkVisibility() && ["災害の碑", "土地の境目"].every((label) => document.getElementById("nearList").innerText.includes(label)));
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8 && document.querySelectorAll("#nearby .near-dot--monument").length && document.querySelectorAll("#nearby .near-dot--border").length, "3 種の印が出る");
  must(!await page.locator("#legend").isVisible() && await listed(), "広い幅で、印の説明が出ているか、印の意味の分かる一覧が無い");
  // 番号に重ねると名が出るのは、広い幅だけ
  const showsHint = async () => {
    const point = await page.evaluate(() => [...document.querySelectorAll(".near-mark:not([aria-current]):not([hidden])")].map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2]).find(([x, y]) => document.elementFromPoint(x, y)?.closest(".near-mark")));
    must(point, "重ねられる番号が無い（この検査が何も見ていない）");
    await page.mouse.move(...point); return page.locator("#mapHint").isVisible();
  };
  must(await showsHint(), "広い幅で、番号に重ねても名が出ない");
  await page.setViewportSize({ width: 390, height: 664 });
  await 待つ(page, () => document.getElementById("legend").checkVisibility() && document.querySelectorAll("#legend li").length === 3, "狭めると、印の説明が 3 つ出る");
  await page.waitForTimeout(400);   // 幅を替えたあとの描き直しが済んでから重ねる。途中だと、出ても、すぐしまわれる
  must(!await showsHint(), "スマホの幅で、重ねると名が出る");
  await page.setViewportSize({ width: 1280, height: 800 });
  await 待つ(page, () => !document.getElementById("legend").checkVisibility(), "広げると、印の説明が消える");
  must(await listed(), "広げたあと、一覧が無い");
  return "広い幅では一覧だけ、狭い幅では説明が出る";
}, { viewport: { width: 1280, height: 800 } });

足す("番号とごく近い所では「ここ」の点が上に出て、番号を押して真上へ移ると、番号が読める", "besideStop", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  const r = await page.evaluate(() => { const me = document.querySelector(".me"), b = me.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    const disc = [...document.querySelectorAll(".near-mark__n")].map((e) => e.getBoundingClientRect()).some((d) => d.left < b.right && b.left < d.right && d.top < b.bottom && b.top < d.bottom);
    const pressed = document.elementFromPoint(x, y)?.closest(".near-mark")?.innerText ?? "";
    me.style.pointerEvents = "auto"; const top = document.elementFromPoint(x, y) === me; me.style.pointerEvents = "none";
    return { x, y, disc, pressed, top }; });
  must(r.disc, "「ここ」と番号が重なっていない（この検査が何も見ていない）");
  must(r.top, "「ここ」の点が、番号の下に隠れている");
  must(r.pressed.startsWith("6"), `押しが番号に届かない: ${JSON.stringify(r)}`);
  await page.mouse.click(r.x, r.y);
  await 待つ(page, () => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6") && !document.getElementById("map").hasAttribute("data-sliding"), "押した番号の真上へ移る");
  await passTime(page, 300);
  const onStop = await page.evaluate(() => { const rectOf = (s) => document.querySelector(s).getBoundingClientRect(), disc = rectOf(".near-mark[aria-current] .near-mark__n"), label = rectOf(".me-label"), me = document.querySelector(".me");
    me.style.pointerEvents = "auto"; const covered = document.elementFromPoint(disc.left + disc.width / 2, disc.top + disc.height / 2) === me; me.style.pointerEvents = "none";
    return { covered, labelAbove: label.bottom <= disc.top + 1 && document.querySelector(".me-label").checkVisibility() }; });
  must(!onStop.covered && onStop.labelAbove, `番号の真上で、数字か「ここ」の札が読めない: ${JSON.stringify(onStop)}`);
  return "少しずれていれば点が上、真上なら番号が上";
}, { setup: watchTime });

// 出典の押せる広さ（44px）は、見えている札より上へ広い。そこへ印を持ってくる。答えの段の高さで札が動くので、掛かるまで置き直す。
const underAttrib = (page, sel) => page.evaluate((sel) => { const box = document.getElementById("attribText").getBoundingClientRect(), me = document.querySelector(".me").getBoundingClientRect(), to = { x: box.right - 30, y: box.top - 10 };
  const marks = [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, el = document.elementFromPoint(x, y);
    return { x, y, covered: !!el?.closest("#attrib") && !el.closest(".attrib__box"), far: Math.hypot(x - to.x, y - to.y) }; }).sort((a, b) => a.far - b.far);
  return { at: marks.find((m) => m.covered) ?? null, near: marks[0] ?? null, to, me: { x: me.x + me.width / 2, y: me.y + me.height / 2 }, box: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, empty: { x: box.right - 4, y: box.top - 14 } }; }, sel);
const attribOpen = (page) => page.evaluate(() => document.getElementById("attrib").open);
for (const viewport of [{ width: 390, height: 664 }, { width: 1280, height: 800 }]) {
足す(`出典の見えない押し代に掛かった境目の輪を押すと、出典は開かず、境目の行が選ばれる。札を押せば開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  let r = await underAttrib(page, ".near-dot--border");
  for (let i = 0; i < 4 && !r.at; i++) {
    const d = [r.to.x - r.me.x, r.to.y - r.me.y];
    await 境目を渡す(page, [d[0] * 一px, -d[1] * 一px]); await 動かす(page, "東陽"); await 動かす(page, "富岡"); await 境目が来る(page, d);
    r = await underAttrib(page, ".near-dot--border");
  }
  must(r.at, `輪に、出典の押し代が掛かっていない（この検査が何も見ていない）: ${JSON.stringify(r)}`);
  await page.mouse.click(r.at.x, r.at.y);
  must(!await attribOpen(page) && await page.evaluate(() => !!document.querySelector(".near-list [aria-current] .near-list__mark--border")), "輪を押したのに、境目の行が選ばれないか、出典が開いた");
  await page.waitForTimeout(600);   // 続けて 2 回押したことにしない
  const { box } = await underAttrib(page, ".near-dot--border");
  await page.mouse.click(box.x, box.y); must(await attribOpen(page), "出典の札を押しても、開かない");
  return "輪は境目、札は出典";
}, { viewport });
// 続けて 2 回押しても、Shift を押しながらでも、1 回と同じ
for (const [pressName, press] of [["", (page, at) => page.mouse.click(at.x, at.y)], ["続けて 2 回", async (page, at) => { for (const wait of [250, 0]) { await page.mouse.click(at.x, at.y); await page.waitForTimeout(wait); } }],   // 1 回目で地図が動いてから、同じ所を押す
  ["Shift を押しながら", async (page, at) => { await page.keyboard.down("Shift"); await page.mouse.click(at.x, at.y); await page.keyboard.up("Shift"); }]])
足す(`出典の見えない押し代に掛かった番号を${pressName}押すと、出典は開かず、その目印へ動く。印が無ければ出典が開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  await page.waitForTimeout(600);
  let r = await underAttrib(page, ".near-mark");
  if (!r.at) { await page.mouse.click(r.empty.x, r.empty.y); must(await attribOpen(page), "印の無い押し代を押しても、出典が開かない"); await page.waitForTimeout(600); await page.mouse.click(r.box.x, r.box.y); }
  for (let i = 0; i < 4 && !r.at; i++) {
    const dx = r.to.x - r.near.x, dy = r.to.y - r.near.y, from = await page.evaluate(() => {   // 印もボタンも無い地面から引く
      const m = document.getElementById("map").getBoundingClientRect();
      for (let x = m.left + 20; x < m.right; x += 20) for (let y = 220; y < 460; y += 20) if ([[0, 0], [22, 0], [-22, 0], [0, 22], [0, -22]].every(([a, b]) => { const e = document.elementFromPoint(x + a, y + b); return e?.closest("#map") && !e.closest("button, a, details"); })) return { x, y };
      return null; });
    must(from, "引き始められる地面が無い");
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    for (const k of [.5, 1]) await page.mouse.move(from.x + dx * k, from.y + dy * k);
    await page.mouse.up(); await page.waitForTimeout(700); await 答え待ち(page);
    r = await underAttrib(page, ".near-mark");
  }
  must(r.at, `出典の押し代の下に、番号が無い（この検査が何も見ていない）: ${JSON.stringify(r)}`);
  await press(page, r.at);
  must(!await attribOpen(page), "番号を押したのに、出典が開いた");
  await 待つ(page, () => { const mid = (e) => { const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; }, [x, y] = mid(document.querySelector(".me"));
    return !document.querySelector("#map[data-sliding]") && [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility() && Math.hypot(mid(e)[0] - x, mid(e)[1] - y) < 30); }, "押した番号が「ここ」へ来る");
  return "番号へ";
}, { viewport });
足す(`見えている出典の札を押したら、印の押せる広さが掛かっていても、出典が開く（幅 ${viewport.width}）`, "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  let r = await underAttrib(page, ".near-dot--border");
  for (let i = 0; i < 4 && !r.at; i++) {
    const d = [r.to.x - r.me.x, r.to.y - r.me.y];
    await 境目を渡す(page, [d[0] * 一px, -d[1] * 一px]); await 動かす(page, "東陽"); await 動かす(page, "富岡"); await 境目が来る(page, d);
    r = await underAttrib(page, ".near-dot--border");
  }
  must(r.at, `札のすぐ上に、輪が無い: ${JSON.stringify(r)}`);
  // 輪の真下の、札の上の端。輪の押せる広さ（44px）の中
  const at = await page.evaluate((mark) => { const x = mark.x, y = document.getElementById("attribText").getBoundingClientRect().top + 4;
    return { x, y, onLabel: !!document.elementFromPoint(x, y)?.closest(".attrib__box"), away: y - mark.y }; }, r.at);
  must(at.onLabel && at.away > 0 && at.away < 22, `札に、輪の押せる広さが掛かっていない（この検査が何も見ていない）: ${JSON.stringify(at)}`);
  await page.mouse.click(at.x, at.y);
  must(await attribOpen(page) && !await page.evaluate(() => !!document.querySelector(".near-list [aria-current]")), "札を押したのに、出典が開かないか、輪が選ばれた");
  return `輪から ${at.away.toFixed()}px 下の札で、出典が開く`;
}, { viewport });
}

足す("地図を続けて 2 回押したとき、1 回目で動いてきた番号を、2 回目で選ばない", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length === 8, "番号が出る");
  // 「ここ」と番号のまん中を押すと、番号がちょうどそこへ動いてくる
  const 点 = await page.evaluate(() => { const 中 = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [x, y] = 中(document.querySelector(".me"));
    return [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map((e) => { const [a, b] = 中(e); return { x: (a + x) / 2, y: (b + y) / 2, 名: e.innerText }; })
      .find((p) => { const e = document.elementFromPoint(p.x, p.y); return Math.hypot(p.x - x, p.y - y) > 30 && e?.closest("#map") && !e.closest("button,details,a"); }); });
  must(点, "「ここ」と番号のまん中に、押せる地図が無い（この検査が何も見ていない）");
  await page.evaluate(() => addEventListener("pointerdown", (e) => { window.当たり = !!e.target.closest(".near-mark"); }, true));
  // 選んだ番号の色では見分けられない（番号の近くに着けば、それだけで付く）。場所が、番号の所へ動いたかで見る
  const 場所 = () => page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("konjaku-place-v1")); return `${v.lat},${v.lon}`; });
  const 元 = await 場所(); await page.mouse.click(点.x, 点.y); const 一回 = await 場所(); await page.mouse.click(点.x, 点.y);
  must(一回 !== 元, "1 回目で動いていない");
  must(await page.evaluate(() => 当たり), "2 回目が番号に当たっていない（この検査が何も見ていない）");
  await 答え待ち(page);
  must(await 場所() === 一回, "2 回目が、動いてきた番号を選んだ");
  return 点.名;
}, { setup: (page) => page.emulateMedia({ reducedMotion: "reduce" }) });   // すべり終わりを待たずに、番号が来るように

足す("ほかの見かたから替えると、前の色も、写真も、年代の帯も残らず、戻すと「近く」の印が残らない", "富岡", async (page) => {
  await 答え待ち(page);
  await 待つ(page, () => document.querySelectorAll("#eras .era").length > 0, "年代が出る");
  const 形 = () => page.evaluate(() => { const c = document.querySelector('[data-layer="paint"]'), d = c.width && c.height ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data : [];
    let 塗 = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) 塗++;
    const 見える = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).length;
    return { 塗, 凡例: [...document.querySelectorAll("#legend li:has(i), #legend .legend__miss")].map((e) => e.innerText.trim()).join("、"), 写真: 見える('[data-layer="photo"] img'), 年代: 見える("#eras, #eraNote:not(:empty)"), 番: 見える(".near-mark"), 一覧: 見える(".near-list"), 札: 見える("#nearNote") }; });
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

for (const [何, 返す, 期待] of [["地形の区分が無い", (r) => r.fulfill({ status: 404, body: "" }), noMonument], ["地形を読めない", (r) => r.abort(), "土地の境目を、うまく読み込めませんでした"]])
  足す(`${何}場所では、境目のために、国土地理院へ余分に頼まない`, "豊洲", async (page, reqs) => {
    await 答え待ち(page); await passTime(page, 2600);
    const 地形 = () => reqs.filter((u) => u.endsWith(".geojson"));
    // 地形の区分は、詳しい版と広い版の 2 枚で分かる（読めなければ 1 枚で止まる）。境目の 9 枚は頼まない
    const 初め = 地形().length;
    must(初め >= 1 && 初め <= 2, `地形に ${初め} 回頼んだ: ${地形()}`);
    // 豊洲は近くに碑も目印も無い。どちらも席は残る。地図が無ければ碑のことだけを、読めなければ、読めなかったと言う
    must((await 席(page)).includes("near"), `「近く」の席が違う: ${await 席(page)}`);
    await 近くへ(page); must((await 見る(page)).頭 === 期待, `言うことが違う: ${JSON.stringify(await 見る(page))}`);
    for (const 名 of ["金沢", "豊洲"]) { await 動かす(page, 名); await passTime(page, 400); }
    const 後 = 地形().length - 初め;
    must(後 <= 4, `2 か所へ動かして、地形に ${後} 回頼んだ`);
    return `1 か所めに ${初め} 回、あと 2 か所で ${後} 回`;
  }, { setup: async (page) => { await watchTime(page); await page.route("**/*.geojson", 返す); } });

// いちばん狭い所だけで見る。字と、印の場所が合うことは test/unit/near-direction.test.mjs が見る。
足す("答えの字と、地図の印が同じ方角に見え、印は「ここ」の札に隠れない（320px・字 200%）", "東陽", async (page) => {
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; dispatchEvent(new Event("resize")); });
  await 答え待ち(page); await 近くへ(page);
  const 出た = [];
  for (const [名, 度] of [["北", 0], ["北東", 45], ["東", 90], ["南東", 135], ["南", 180], ["南西", 225], ["西", 270], ["北西", 315]]) {
    await 境目を渡す(page, [10 * Math.sin(度 * Math.PI / 180), 10 * Math.cos(度 * Math.PI / 180)]);
    await 動かす(page, "帯広"); await 動かす(page, "東陽");
    await 待つ(page, (n) => document.getElementById("gloss").textContent === `いちばん近い土地の境目は、${n}へ 10m 先` && document.querySelectorAll("#nearby .near-dot").length === 1, `${名}: 字と印が出る`, 名);
    const r = await page.evaluate(() => { const 箱 = (s) => document.querySelector(s).getBoundingClientRect(), 中 = (q) => [q.x + q.width / 2, q.y + q.height / 2];
      const d = 箱("#nearby .near-dot"), [x, y] = 中(d), [a, b] = 中(箱(".me")), 当 = (k) => d.left < k.right - 1 && k.left < d.right - 1 && d.top < k.bottom - 1 && k.top < d.bottom - 1;
      return { 向: (Math.atan2(x - a, b - y) * 180 / Math.PI + 360) % 360, px: Math.hypot(x - a, y - b), 重: 当(箱(".me")) || 当(箱(".me-label")) }; });
    const 狂 = Math.abs((r.向 - 度 + 540) % 360 - 180);
    must(狂 <= 46, `字は「${名}へ」なのに、印は ${r.向.toFixed()} 度に見える`);
    must(!r.重, `${名}: 印が「ここ」の点か札に重なる`);
    出た.push([狂, r.px]);
  }
  return `8 方角、ずれは ${Math.max(...出た.map((x) => x[0])).toFixed()} 度、「ここ」から ${Math.max(...出た.map((x) => x[1])).toFixed()}px まで`;
}, { viewport: { width: 320, height: 568 } });

// ---- 土地の高さ（金沢だけ） ----
// 標高タイルを組み立てて返す。m(x, y) はその画素の標高（m）、null は「値が無い」。
const 標高の絵 = (m) => {
  const 塊 = (名, 中) => { const n = Buffer.alloc(4), 字 = Buffer.concat([Buffer.from(名), 中]), c = Buffer.alloc(4); n.writeUInt32BE(中.length); c.writeUInt32BE(crc32(字)); return Buffer.concat([n, 字, c]); };
  const 頭 = Buffer.alloc(13); 頭.writeUInt32BE(256, 0); 頭.writeUInt32BE(256, 4); 頭[8] = 8; 頭[9] = 2;
  const 行 = (y) => Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => { const h = m(x, y), v = h === null ? 2 ** 23 : (Math.round(h * 100) + 2 ** 24) % 2 ** 24; return [v >> 16, (v >> 8) & 255, v & 255]; }).flat()]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), 塊("IHDR", 頭), 塊("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, (_, y) => 行(y))))), 塊("IEND", Buffer.alloc(0))]);
};
const 標高の道 = /cyberjapandata\.gsi\.go\.jp\/xyz\/dem_png\//, 許す = { "access-control-allow-origin": "*" };
// 縦の帯で、値が無い・海面より低い・5m・12m … 60m と並べる
const 並び = [null, -3, 5, 12, 17, 22, 27, 35, 45, 60], 並べた絵 = 標高の絵((x) => 並び[Math.min(9, x >> 4)]);
const 標高を返す = (page, 落とす = () => false) => page.route(標高の道, (r) => (落とす(r.request().url()) ? r.abort() : r.fulfill({ status: 200, contentType: "image/png", headers: 許す, body: 並べた絵 })));
const 標高の数 = (reqs) => reqs.filter((u) => 標高の道.test(u)).length;
const 色が = (page, s) => 待つ(page, (s) => document.querySelector(".near-height")?.dataset.state === s, `土地の高さが ${s} になる`, s);
const 高さを見る = (page) => page.evaluate(() => { const e = document.querySelector(".near-height"), k = document.getElementById("heightKey");
  return { 色: !!e?.checkVisibility(), 濃さ: e && getComputedStyle(e).opacity, 説明: k.checkVisibility() ? k.innerText.replace(/\s+/g, " ").trim() : "",
    // 「（加工）」は、下地がベクトルか、高さの色が出ているときに付く。標高の出典の行は、高さの色だけに付いて回る
    出典: (() => { const 高 = !document.getElementById("attribHeight").hidden, 字 = document.getElementById("attribText").textContent;
      return 字 !== `出典 国土地理院${高 || document.querySelector("[data-tile]") ? "（加工）" : ""}` ? "食い違い" : 高 ? "加工" : "ふつう"; })() }; });
// 帯ごとの、塗った色 [r, g, b, a]
const 塗った色 = (page) => page.evaluate(() => { const p = document.querySelector(".near-height__tile").getContext("2d"); return Array.from({ length: 10 }, (_, i) => [...p.getImageData(i * 16 + 8, 9, 1, 1).data]); });
const 明るさ = ([r, g, b]) => .299 * r + .587 * g + .114 * b;

足す("金沢の散歩道が近くに在るあいだだけ、土地の高さの色と説明を出し、ほかでは標高を取りにも行かない", "深川", async (page, reqs) => {
  await page.emulateMedia({ colorScheme: "light" });
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => document.querySelectorAll(".near-mark").length > 0, "深川の番号が出る");
  await page.waitForTimeout(500);
  let r = await 高さを見る(page);
  must(!r.色 && !r.説明 && r.出典 === "ふつう" && !標高の数(reqs), `深川で、土地の高さを出したか、取りに行った: ${JSON.stringify(r)}・${標高の数(reqs)} 枚`);
  await page.locator('#modes [data-mode="map"]').click(); await 動かす(page, "金沢"); await page.waitForTimeout(500);
  must(!標高の数(reqs), "「近く」を押す前に、標高を取りに行った");
  await 近くへ(page); await 色が(page, "ok");
  r = await 高さを見る(page);
  must(r.色 && r.出典 === "加工" && r.濃さ === "0.4" && r.説明 === "土地の高さ 低い 高い", `色か説明が違う: ${JSON.stringify(r)}`);
  await page.locator(".attrib__btn").click();
  const 板 = await page.locator(".attrib__panel").innerText();
  must(板.includes("国土地理院の標高タイルを加工して作成") && 板.includes("国土地理院最適化ベクトルタイルを加工して作成"), `出典を押しても、使った資料が出ない: ${板}`);
  must(await page.evaluate(() => { const b = document.querySelector(".attrib__panel").getBoundingClientRect(), a = document.querySelector(".attrib__link"), q = a.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && q.height >= 44 && a.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); }), "出典の一覧への道が、画面の外か、押せない");
  await page.keyboard.press("Escape");
  must(!await page.locator(".attrib__panel").isVisible(), "出典が Esc で閉じない");
  const c = await 塗った色(page);
  must(c[0][3] === 0, `値の無い所を塗った（低い所に見える）: ${c[0]}`);
  must(c.slice(1).every((x) => x[3] === 255) && String(c[1]) === String(c[2]) && new Set(c.slice(2).map(String)).size === 8, `高さごとの色が違う: ${JSON.stringify(c)}`);
  must(c.slice(3).every((x, i) => 明るさ(x) < 明るさ(c[i + 2])), "明るい画面で、高いほど濃くなっていない");
  const 順 = await page.evaluate(() => { const 後 = (a, b) => !!(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
    return 後('[data-layer="base"]', ".near-height") && 後(".near-height", '[data-layer="photo"]') && 後(".near-height", '[data-layer="paint"]') && 後(".near-height", ".me"); });
  must(順, "土地の高さが、下地のすぐ上に入っていない");
  const 枚 = 標高の数(reqs);
  await page.locator('#modes [data-mode="land"]').click(); await page.waitForTimeout(300);
  r = await 高さを見る(page);
  must(!r.色 && !r.説明 && r.出典 === "ふつう", `ほかの見かたへ替えても残っている: ${JSON.stringify(r)}`);
  await 近くへ(page); await 色が(page, "ok");
  must(標高の数(reqs) === 枚, "戻っただけで、同じ標高を取り直した");
  await 動かす(page, "帯広"); await page.waitForTimeout(300);
  r = await 高さを見る(page);
  must(!r.色 && !r.説明 && r.出典 === "ふつう" && 標高の数(reqs) === 枚, `離れても残っているか、取りに行った: ${JSON.stringify(r)}`);
  return `金沢で ${枚} 枚`;
}, { setup: (page) => 標高を返す(page) });

足す("土地の高さは、映っている 1 枚でも読めなければ、色も説明も出さず、印は残す", "金沢", async (page, reqs) => {
  await 答え待ち(page); await 近くへ(page); await 色が(page, "unreachable");
  await page.waitForTimeout(500);
  const 枚 = 標高の数(reqs); let r = await 高さを見る(page);
  must(枚 >= 2 && page.落ちた === 1, `1 枚だけを落とせていない（この検査が何も見ていない）: ${page.落ちた}/${枚}`);
  must(!r.色 && !r.説明 && r.出典 === "ふつう", `読めないのに、残りの色か説明を出した: ${JSON.stringify(r)}`);
  must((await 見る(page)).番 > 0, "土地の高さを読めないだけで、番号まで消えた");
  await page.locator('#modes [data-mode="map"]').click(); page.直った = true; await 近くへ(page); await 色が(page, "ok");
  r = await 高さを見る(page);
  must(r.説明 && r.出典 === "加工", `読み直せたのに、説明か出典が出ない: ${JSON.stringify(r)}`);
  return `${枚} 枚のうち 1 枚`;
}, { setup: async (page) => { page.落ちた = 0; await page.route("**/optimal_bvmap-v1.pmtiles", (r) => r.abort());   // 下地は画像。「（加工）」が高さの色だけで決まる
  return 標高を返す(page, () => !page.直った && !page.落ちた && !!++page.落ちた); } });

足す("土地の高さの色は、地図を動かしているあいだも消えず、明暗を替えると読み直さずに塗り直す", "金沢", async (page, reqs) => {
  await page.emulateMedia({ colorScheme: "light" });
  await 答え待ち(page); await 近くへ(page); await 色が(page, "ok");
  const 枚 = 標高の数(reqs), 明 = await 塗った色(page);
  await page.evaluate(() => { const e = document.querySelector(".near-height"); window.消えた = 0;
    new MutationObserver(() => { if (e.hidden || !e.isConnected || !document.getElementById("heightKey").firstChild) 消えた++; }).observe(document.getElementById("app"), { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] }); });
  const 左 = () => page.evaluate(() => parseFloat(document.querySelector(".near-height__tile").style.left)), 前 = await 左();
  await page.mouse.move(200, 250); await page.mouse.down(); await page.mouse.move(240, 260, { steps: 6 });
  must(Math.abs(await 左() - 前 - 40) < 1, "色が、地図と一緒に動いていない");
  await page.mouse.up(); await page.waitForTimeout(300); await 答え待ち(page);
  must(await page.evaluate(() => 消えた) === 0, "動かしたら、色か説明が消えた");
  must(標高の数(reqs) === 枚, "同じ所の標高を取り直した");
  // まだ読んでいない所へ引く。届くまで、前の色を残す
  page.待たせる = true;
  //   西へ。次の標高タイルが端に入っても、真ん中は散歩道（犀川大橋）の近くのまま
  await page.mouse.move(40, 250); await page.mouse.down(); await page.mouse.move(280, 250, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(200);
  must(page.待ち.length && await page.evaluate(() => 消えた) === 0, `新しい所を読むあいだに、色か説明が消えた（待たせた ${page.待ち.length} 枚）`);
  page.待たせる = false; for (const f of page.待ち.splice(0)) await f();
  await 色が(page, "ok");
  const 全 = 標高の数(reqs);
  await page.emulateMedia({ colorScheme: "dark" });
  await 待つ(page, (明) => { const c = document.querySelector(".near-height__tile").getContext("2d").getImageData(40, 9, 1, 1).data; return String([...c]) !== 明; }, "暗い画面の色に替わる", String(明[2]));
  const 暗 = await 塗った色(page);
  must(暗.slice(3).every((x, i) => 明るさ(x) > 明るさ(暗[i + 2])), "暗い画面で、高いほど明るくなっていない");
  must(標高の数(reqs) === 全, "明暗を替えただけで、標高を取り直した");
  return `${枚} 枚、引いて ${全} 枚`;
}, { setup: async (page) => { await 標高を返す(page); page.待ち = [];
  await page.route(標高の道, (r) => (page.待たせる ? void page.待ち.push(() => r.fallback()) : r.fallback())); } });

足す("土地の高さの色が出ているあいだだけ、水を、その上に地図と同じ色で描く。橋は水に隠れない", "金沢", async (page) => {
  await page.emulateMedia({ colorScheme: "light" });
  await 答え待ち(page);
  const 水 = () => page.evaluate(() => [...document.querySelectorAll("[data-water]")].map((c) => { const 元 = document.querySelector(`[data-tile="${c.dataset.water}"]`), 画素 = (e, x, y) => String(copyOf(e).getImageData(x, y, 1, 1).data);
    return { 位置: c.style.left === 元.style.left && c.style.top === 元.style.top, 水の所: [画素(c, 40, 40), 画素(元, 40, 40)], 橋: [画素(c, 40, 256), 画素(元, 40, 256)], 陸: 画素(c, 400, 40) }; }));
  // 要らないあいだは、空の層も置かない（上に空の層が在ると、下の層が押しを受けても気づけない）
  const 層 = () => page.evaluate(() => [...document.querySelectorAll("#map > .layer")].map((e) => e.dataset.layer).join());
  const 無い = async (何) => must(!(await 水()).length && await 層() === "base,photo,base-text", `${何}、水の層が在る: ${await 層()}`);
  await 無い("高さの色が無いのに");
  await 近くへ(page); await 色が(page, "ok");
  const 合う = (r, 何) => must(r.length && r.every((x) => x.位置 && x.水の所[0] === x.水の所[1] && x.橋[0] === x.橋[1] && x.橋[0] !== x.水の所[0] && x.陸 === "0,0,0,0"), `${何}、水が地図と違う: ${JSON.stringify(r)}`);
  const 明 = await 水(); 合う(明, "はじめ");
  must(await page.evaluate(() => { const 後 = (a, b) => !!(document.querySelector(a).compareDocumentPosition(document.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING); return 後(".near-height", "[data-water]") && 後("[data-water]", ".me") && 後("[data-water]", '[data-layer="photo"]'); }), "水の重なる順が違う");
  must(await 層() === "base,base-water,photo,base-text", `水の層が、高さの色のすぐ上に 1 枚でない: ${await 層()}`);
  // 引いている途中も、地図と同じだけ動く。水の層が押しを受けず、ブラウザに絵のドラッグとして取り上げられない
  const 居る = () => page.evaluate(() => { window.見る水 ??= document.querySelector("[data-water]"); window.見る地 ??= document.querySelector(`[data-tile="${見る水.dataset.water}"]`);
    return { 水: 見る水.getBoundingClientRect().left, 地: 見る地.getBoundingClientRect().left, 取られた: window.取られた ?? 0 }; });
  await page.evaluate(() => addEventListener("dragstart", () => { window.取られた = (window.取られた ?? 0) + 1; }, true));
  const 前 = await 居る();
  await page.mouse.move(200, 250); await page.mouse.down(); await page.mouse.move(120, 230, { steps: 6 });
  const 途中 = await 居る();
  must(Math.abs(途中.水 - 前.水 + 80) <= 1 && Math.abs(途中.地 - 前.地 + 80) <= 1 && !途中.取られた, `80px 引いて、水と地図が一緒に動かない: ${JSON.stringify([前, 途中])}`);
  await page.mouse.up(); await 答え待ち(page);
  合う(await 水(), "引いたあと");
  await page.emulateMedia({ colorScheme: "dark" });
  await 待つ(page, (前) => String(copyOf(document.querySelector("[data-water]")).getImageData(40, 40, 1, 1).data) !== 前, "水が暗い色に替わる", 明[0].水の所[0]);
  合う(await 水(), "暗い画面で");
  // 「成り立ち」は、道を灰色にする代わりに水を出す（next.mjs の「成り立ち」が見る）ので、何も重ねない「地図」で見る
  await page.locator('#modes [data-mode="map"]').click();
  await 無い("高さの色を消しても");
  return `${明.length} 枚`;
}, { setup: async (page) => { await addCopyOf(page); await 標高を返す(page); await page.route("**/optimal_bvmap-v1.pmtiles", (r) => 返す(r, 地図({ 中身: タイル.川と橋 }))); } });

// 水の層は、地図の絵を水の形に切り抜いた写し。切り抜かないと、陸の上の道まで高さの色の上に出る
足す("陸の上の道は、土地の高さの色の下に在り、水と同じ層に出てこない", "金沢", async (page) => {
  await page.emulateMedia({ colorScheme: "light" });
  await 答え待ち(page); await 近くへ(page); await 色が(page, "ok");
  const r = await page.evaluate(() => [...document.querySelectorAll("[data-water]")].map((c) => {
    const 元 = document.querySelector(`[data-tile="${c.dataset.water}"]`), 画素 = (e, x, y) => String(copyOf(e).getImageData(x * e.width / 512, y * e.height / 512, 1, 1).data);
    // 左半分が水。道は真ん中を横切り、(100, 256) では橋、(400, 256) では陸の上
    return { 橋: 画素(c, 100, 256), 地図の道: 画素(元, 400, 256), 水の層の道: 画素(c, 400, 256),
      高さの下: !!(元.compareDocumentPosition(document.querySelector(".near-height")) & Node.DOCUMENT_POSITION_FOLLOWING) }; }));
  must(r.length && r.every((x) => x.地図の道.endsWith(",255") && x.橋 === x.地図の道), `陸の上の道か、橋を読めていない（この検査が何も見ていない）: ${JSON.stringify(r)}`);
  must(r.every((x) => x.高さの下 && x.水の層の道 === "0,0,0,0"), `陸の上の道が、高さの色の上に出ている: ${JSON.stringify(r)}`);
  return `${r.length} 枚`;
}, { setup: async (page) => { await addCopyOf(page); await 標高を返す(page); await page.route("**/optimal_bvmap-v1.pmtiles", (r) => 返す(r, 地図({ 中身: タイル.川と橋 }))); } });

// 番号・境目・「ここ」の、真ん中の場所と 6×6px の絵。縁は、下の地図と混ざるので撮らない。
//   続けて 2 回、場所も絵も同じになるまで撮り直す。動いている途中や、描きかけを比べない
const settledMarks = async (page) => {
  let last = null;
  for (let i = 0; i < 40; i++) {
    const centers = await page.evaluate(() => [".near-mark", ".near-dot", ".me"].map((s) => { const r = [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).find((r) => r.top > 150 && r.left > 5 && r.right < innerWidth - 5); return r && [r.left + r.width / 2, r.top + r.height / 2]; }));
    must(centers.every(Boolean), `見る印が映っていない: ${JSON.stringify(centers)}`);
    const shots = []; for (const [x, y] of centers) shots.push(await page.screenshot({ clip: { x: x - 3, y: y - 3, width: 6, height: 6 } }));
    if (last && String(last.centers) === String(centers) && shots.every((b, k) => b.equals(last.shots[k]))) return last;
    last = { centers, shots };
    await page.waitForTimeout(50);
  }
  throw new Error(`印の場所か絵が、落ち着かない: ${JSON.stringify(last.centers)}`);
};
const averageColor = (page, png) => page.evaluate(async (base64) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob()), p = new OffscreenCanvas(image.width, image.height).getContext("2d");
  p.drawImage(image, 0, 0);
  const d = p.getImageData(0, 0, image.width, image.height).data, sum = [0, 0, 0];
  for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i];
  return `rgb(${sum.map((v) => Math.round(v / (d.length / 4)))})`;
}, png.toString("base64"));

for (const 色 of ["light", "dark"]) 足す(`土地の高さの上でも、番号・境目・「ここ」の印の色が変わらない（${色}）`, "金沢", async (page) => {
  await page.emulateMedia({ colorScheme: 色 });
  await 答え待ち(page); await 境目を渡す(page, [-60, -20]); await 動かす(page, "帯広"); await 動かす(page, "金沢");
  await 近くへ(page); await 色が(page, "ok");
  await 待つ(page, () => document.querySelectorAll(".near-dot").length && document.querySelectorAll(".near-mark").length, "番号と境目が出る");
  const before = await settledMarks(page), 地 = () => page.screenshot({ clip: { x: 20, y: 300, width: 40, height: 40 } }), 前の地 = await 地();
  await page.addStyleTag({ content: ".near-height{visibility:hidden}" });
  await 待つ(page, () => !document.querySelector(".near-height").checkVisibility({ visibilityProperty: true }), "高さの色が消える");
  const after = await settledMarks(page);
  must(!前の地.equals(await 地()), "地図に色が付いていない（この検査が何も見ていない）");
  const changed = [];
  for (const [i, name] of ["番号", "境目", "ここ"].entries()) {
    if (before.shots[i].equals(after.shots[i])) continue;
    const [from, to] = [await averageColor(page, before.shots[i]), await averageColor(page, after.shots[i])];
    changed.push(`${name} 色 ${from} → ${to}・位置 ${before.centers[i]} → ${after.centers[i]}`);
  }
  must(!changed.length, `土地の高さの色を消すと、印の見え方が変わる: ${changed.join(" ／ ")}`);
  return "番号・境目・ここ";
}, { setup: (page) => 標高を返す(page) });

// 端末の字の大きさを替えて見る（rem の境も一緒に動く。html の fontSize では動かない）
for (const [幅, 高, 倍, 出る] of [[390, 844, 1, true], [320, 568, 1, true], [667, 375, 1, true], [390, 664, 2, true], [390, 844, 2, true], [320, 568, 2, false], [360, 640, 2, false]])
  CASES.push({ name: `「近く」の画面: 土地の高さの説明は、画面の中で、出典にも印にも答えの段にも重ならない（${幅}×${高}・字 ${倍 * 100}%）`, path: "/about", origin: NEXT_BASE, viewport: { width: 390, height: 664 }, check: async () => {
    const { chromium } = await import("playwright");
    const b = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${16 * 倍}`] });
    try {
      const page = await b.newPage({ viewport: { width: 幅, height: 高 }, serviceWorkers: "block" });
      // 外は、標高と、どこでも同じ地形だけを返す
      await page.route((u) => u.origin !== NEXT_BASE, (r) => r.abort());
      await page.route("**/*.geojson", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: 許す, body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { code: "10701" }, geometry: { type: "Polygon", coordinates: [[[120, 20], [150, 20], [150, 50], [120, 50], [120, 20]]] } }] }) }));
      await page.route("**/api/**", (r) => r.fulfill({ status: 204, body: "" }));
      await 標高を返す(page);
      await page.goto(`${NEXT_BASE}/?ll=${所.金沢}`, { waitUntil: "domcontentloaded" });
      await 答え待ち(page); await 境目を渡す(page, [-60, -20]); await 動かす(page, "帯広"); await 動かす(page, "金沢");
      await 近くへ(page); await 色が(page, "ok");
      await 待つ(page, () => /^いちばん近い(土地の境目|災害の碑)は/.test(document.getElementById("gloss").textContent), "境目の答えが出る");
      await 待つ(page, () => document.getElementById("nearNote").textContent.startsWith("点線は、散歩道の順番です"), "点線の断りが出る");
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => { const 箱 = (s) => document.querySelector(s).getBoundingClientRect(), 当 = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const k = 箱("#heightKey"), n = 箱("#nearNote"), 字 = parseFloat(getComputedStyle(document.getElementById("nearNote")).fontSize);
        return { 色: document.querySelector(".near-height").checkVisibility(), 説明: document.getElementById("heightKey").checkVisibility(), 中: k.left >= 0 && k.right <= innerWidth && k.top >= 箱("#bar").bottom,
          重: [".attrib", ".me", ".me-label", "#card"].filter((s) => 当(k, 箱(s))), はみ: [...document.querySelectorAll("#heightKey *")].some((e) => e.getBoundingClientRect().right > k.right + 1),
          断り: Math.min(箱("#card").bottom, 箱("#modes").top) - n.top >= 字, 横: document.documentElement.scrollWidth > innerWidth }; });
      must(r.色 === r.説明, `色と説明の片方だけが出ている: ${JSON.stringify(r)}`);
      must((await 高さを見る(page)).出典 === (出る ? "加工" : "ふつう"), "色の有る無しと、出典の字が合わない");
      must(r.色 === 出る, `出す・出さないが違う: ${JSON.stringify(r)}`);
      must(!出る || (r.中 && !r.重.length && !r.はみ), `説明が画面の外か、ほかに重なる: ${JSON.stringify(r)}`);
      must(r.断り && !r.横, `点線の断りが読めないか、横にあふれる: ${JSON.stringify(r)}`);
      return 出る ? "色と説明が出る" : "置けないので、色も出さない";
    } finally { await b.close(); }
  } });

// ---- 部品は、最初の答えのあとに読む（near-late.js） ----
{
  const 部品 = (u) => /\/(bounds|monument|near|walk|nearby-words|near-mode|near-list|near-marks|near-height)\.(js|css)$/.test(u.pathname);
  const 止める = async (page) => { page.止める = true; page.待ち = [];
    await page.route(部品, (r) => (page.止める ? void page.待ち.push(r) : r.fallback())); };
  const 放す = async (page, する = (r) => r.fallback()) => { page.止める = false; for (const r of page.待ち.splice(0)) await する(r); };
  const 番号が出る = (page) => 待つ(page, () => document.getElementById("app").dataset.mode === "near" && [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility())
    && getComputedStyle(document.querySelector(":not(.edge-mark) > .near-marks")).position === "absolute", "番号が、部品の見た目で出る");

  足す("部品が届かなくても、最初の答えが出る。届く前に押しても、押したことが残る", "富岡", async (page, reqs) => {
    await 答え待ち(page);
    const 答え = await 見る(page);
    await 近くへ(page);
    const r = await 見る(page);
    must(page.待ち.length === 12, `部品を止められていない（この検査が何も見ていない）: ${page.待ち.length}`);
    must(r.見 === "near" && r.頭 === "この場所を調べています" && !/ありません/.test(r.一行), `押したことが消えたか、待つあいだの字が違う: ${JSON.stringify(r)}`);
    await passTime(page, 2600, (url) => 部品(new URL(url)));   // 席を外すかを決めるのは 2 秒後
    must((await 席(page)).includes("near"), "部品を待つあいだに、「近く」の席を外した");
    // 待つ上限（8 秒）を過ぎるまでは待ち、過ぎたら読めなかったと言う。そのあとで届いても、組む
    await moveTo(page, "豊洲");
    must((await 見る(page)).頭 === "この場所を調べています", `部品を待つのを、早くやめた: ${(await 見る(page)).頭}`);
    await page.clock.runFor(5400);
    must((await 見る(page)).頭 === "災害の碑を、うまく読み込めませんでした", `待つ上限を過ぎても、読めなかったと言わない: ${(await 見る(page)).頭}`);
    await 動かす(page, "富岡");
    must(!自分の(reqs).some((p) => p === 束 || p === 道), "部品が届く前に、束か散歩道を頼んでいる");
    await 放す(page); await 番号が出る(page);
    must((await 見る(page)).頭 === 答え.頭, `届いたあと、目印の場所の答えが違う: ${JSON.stringify(await 見る(page))}`);
    must(自分の(reqs).filter((p) => p === 束).length === 1, "束を 1 回だけ読んでいない");
    return 答え.頭;
  }, { setup: async (page) => { await watchTime(page); await 止める(page); } });

  足す("部品は、最初の答えより先に頼まない", null, async (page, reqs) => {
    for (let i = 0; i < 50 && !page.待ち.length; i++) await page.waitForTimeout(100);
    must(page.待ち.length, "地形を止められていない（この検査が何も見ていない）");
    await page.waitForTimeout(800);
    const 頼んだ = () => reqs.filter((u) => 部品(new URL(u)));
    must(!頼んだ().length, `答えが出る前に、部品を頼んでいる: ${頼んだ()}`);
    page.止める = false; for (const r of page.待ち.splice(0)) await r.abort().catch(() => {});
    for (let i = 0; i < 100 && 頼んだ().length < 12; i++) await page.waitForTimeout(100);
    must(頼んだ().length === 12, `答えを読めなかった場所で、部品を頼んでいない: ${頼んだ().length}`);
    return "答えのあとに 12";
  }, { setup: async (page) => { page.止める = true; page.待ち = [];
    await page.route("**/*.geojson", (r) => (page.止める ? void page.待ち.push(r) : r.abort())); } });

  // 止めるのは、ほかの部品（walk.js）が使う物。どの部品が欠けても 1 回で直ることは、test/unit/late-parts-retry.test.mjs が見る
  足す("部品を読めないとき、席を残して「読み込めませんでした」と言い、押せば読み直す", "富岡", async (page) => {
    await 答え待ち(page); await 近くへ(page);
    await 待つ(page, () => /災害の碑を、うまく読み込めませんでした$/.test(document.getElementById("gloss").textContent), "読めなかったと言う");
    await passTime(page, 2600);
    must((await 席(page)).includes("near"), "部品を読めないのに、「近く」の席を外した");
    await page.locator("#tall").click();
    const 口 = page.locator("#nearList button"), r = await 見る(page), 枠 = await 口.boundingBox();
    must(!/ありません/.test(r.一行 + r.頭) && await 口.innerText() === "もう一度調べる" && 枠.width >= 44 && 枠.height >= 44, `読めなかったときの形が違う: ${JSON.stringify([r, 枠])}`);
    page.断る = false; await 口.click();
    await 番号が出る(page);
    await 待つ(page, () => document.querySelector("#nearList .near-list__items") && !document.querySelector("#nearList .near__again"), "読み直すと、一覧が出る");
    return r.頭;
  }, { setup: async (page) => { await watchTime(page); page.断る = true; await page.route((u) => u.pathname === "/domain/bounds.js", (r) => (page.断る ? r.abort() : r.fallback())); } });

  足す("「近く」で終わったタブを開き直すと、部品が遅れても「近く」のまま始まる", "富岡", async (page) => {
    await 答え待ち(page); await 近くへ(page); await 番号が出る(page);
    await 止める(page); await page.reload({ waitUntil: "domcontentloaded" }); await 待つ(page, () => document.getElementById("app").dataset.mode === "near", "「近く」で始まる");
    for (let i = 0; i < 100 && page.待ち.length < 12; i++) await page.waitForTimeout(100);
    const r = await 見る(page);
    must(page.待ち.length === 12 && r.見 === "near" && r.頭 === "この場所を調べています", `待つあいだの形が違う: ${page.待ち.length} ${JSON.stringify(r)}`);
    await 放す(page); await 番号が出る(page);
    return (await 見る(page)).頭;
  });
}

足す("番号の横に名が出ているあいだだけ、地図の側の同じ名が消える", "富岡", async (page) => {
  await 答え待ち(page); await 近くへ(page);
  await 待つ(page, () => [...document.querySelectorAll(".near-mark")].some((e) => e.checkVisibility() && e.textContent.includes("深川不動尊")), "深川不動尊の番号が出る");
  await page.waitForTimeout(400);
  // 番号の左どなり。地図の側の名は、番号を真ん中にして書かれる
  const 濃さ = (所) => page.evaluate(([x, y]) => {
    const c = document.querySelector('[data-layer="base-text"] canvas'), k = c.width / c.clientWidth;
    const d = c.getContext("2d").getImageData((x - 40) * k, (y - 6) * k, 24 * k, 12 * k).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++;
    return n;
  }, 所);
  const 所 = await page.evaluate(() => { const e = [...document.querySelectorAll(".near-mark")].find((e) => e.textContent.includes("深川不動尊")); return [parseFloat(e.style.left), parseFloat(e.style.top)]; });
  const 近 = await 濃さ(所);
  await page.locator('#modes [data-mode="map"]').click(); await page.waitForTimeout(400);
  const 地 = await 濃さ(所);
  must(地 > 50, `「地図」で、同じ所に名が書かれていない（この検査が何も見ていない）: ${地}`);
  must(近 === 0, `番号の横に名が在るのに、地図の側にも同じ名が残っている: ${近}`);
  return `地図の側の字 ${地} → ${近}`;
});
