// 実描画 — 「近く」の地図の印（散歩道の番号と点線、碑、境目）だけ。地図もネットも無しで開く。
//
// 画面へはまだつないでいない。だから、部品を置いただけの試しのページを、ここで作って開く。
//   碑は配っているデータを、いまの計算で引く。境目は地理院のタイルが要るので、border の返りの形を渡す。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must } from "./lib.mjs";
import { shiftPlace, tilePosition } from "../map-math.mjs";

const 頁 = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>「近く」の印</title>
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="./theme.css"><link rel="stylesheet" href="./components/near-marks/near-marks.css">
<link rel="stylesheet" href="./components/near-list/near-list.css">
<style>body{margin:0;background:var(--bg);font-family:sans-serif} #m{position:relative;height:420px;overflow:hidden;background:#dfe3dc}
#n,#w{padding:12px;background:var(--surface)}</style>
<div id="m"></div><div id="n"></div><div id="w"></div>
${["domain/point", "domain/displacement", "domain/bounds", "words", "swale", "geo", "border", "static-json", "domain/land/landform-keys", "domain/land/display-keys", "domain/answer", "domain/land/landform-table",
  "source/land/gsi-landform", "application/land/answer-landform", "verify", "land", "answer", "monument", "near", "walk", "nearby-words",
    "components/near-list/near-list", "components/near-marks/near-marks"]
    .map((n) => `<script src="./${n}.js"></script>`).join("")}
<script>
  // 地図の代わり。z16 の画素で、選んだ場所を器の真ん中に置く
  const tilePosition = ${tilePosition}, 素 = (lat, lon) => tilePosition(lon, lat, 16 + 8);
  const M = document.getElementById("m"), 字 = KonjakuNearbyWords;
  window.T = { 押: [], 地図: 0, 境: undefined };
  M.addEventListener("click", (e) => { if (!e.target.closest(".near-mark")) T.地図++; });
  const 印 = createNearMarks(M, { label: 字.散歩道の字.目印たち, onSelect: (s) => { T.押.push(s); return T.選ぶ(s.lat, s.lon); } });
  const 一覧 = createNearList(document.getElementById("n")), 道の字 = createNearList(document.getElementById("w"), { onRetry: () => T.押.push("retry") });
  const 束 = KonjakuMonument.束を読む(KonjakuStatic.取る);
  T.選ぶ = async (lat, lon) => {
    const [cx, cy] = 素(lat, lon);
    T.px = (point) => { const [x, y] = 素(point.lat, point.lon); return [M.clientWidth / 2 + x - cx, 210 + y - cy]; };
    const 近 = KonjakuNear.見分ける({ monument: KonjakuNear.碑を引く(await 束, { lon, lat }), border: T.境 });
    T.r = KonjakuWalk.見分ける(T.data, { lon, lat });
    // 「ここ」の点と札（top-later.css の .me と .me-label）。番号を選んでいるあいだ、札は上へ逃げる
    const x = M.clientWidth / 2, 上 = T.r.n == null ? 34 : 46;
    T.ここ = [x, 210]; T.札 = [{ 左: x - 9, 右: x + 9, 上: 201, 下: 219 }, { 左: x - 16, 右: x + 16, 上: 210 - 上, 下: 230 - 上 }];
    T.状 = KonjakuWalk.印(T.r, KonjakuNear.並べる(近), T.px, T.ここ, T.札);
    印.update(T.状); 一覧.update(字.近く(近)); 道の字.update(字.散歩道(T.r));
  };
  T.番号 = (道, n) => { const s = T.data.walks[道].stops[n - 1]; return T.選ぶ(s.lat, s.lon); };
  T.しまう = () => 印.update(null);
  // 見えている印の箱（器の左上から）
  T.箱 = () => { const o = M.getBoundingClientRect(), 箱 = (e) => { const q = e.getBoundingClientRect(); return [q.left - o.left, q.top - o.top, q.right - o.left, q.bottom - o.top]; };
    const b = [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility());
    return { 番: b.map((e) => [e.innerText, 箱(e.children[0])]), 名: b.filter((e) => getComputedStyle(e.children[1]).opacity !== "0").map((e) => [e.innerText, 箱(e.children[1])]),
      小: [...document.querySelectorAll(".near-dot")].map((e) => [e.dataset.id, 箱(e)]) }; };
  KonjakuWalk.読む(KonjakuStatic.取る).then((d) => { T.data = d; });
</script></html>`;

export const CASES = [];
const 足す = (name, check, more = {}) => CASES.push({ name: `「近く」の地図の印: ${name}`, path: "/walk-parts",
  origin: NEXT_BASE, viewport: { width: 390, height: 844 }, ...more,
  async setup(page) {
    await page.route("**/walk-parts", (r) => r.fulfill({ contentType: "text/html", body: 頁 }));
    await more.setup?.(page);
  },
  async check(page, reqs) {
    await page.waitForFunction(() => window.T?.data, null, { timeout: 10000 });
    const r = await check(page, reqs);
    const 外 = reqs.filter((u) => !u.startsWith(NEXT_BASE) && !more.手元?.has(u));
    must(!外.length, `部品だけなのに、外へ出た: ${外[0]}`);
    return r;
  } });
// 境目の点は、選んだ場所から東へ・南へずらした m で渡す
const 境目を渡す = (page, lat, lon, 東, 南) => { const [toLon, toLat] = shiftPlace(lon, lat, 東, -南);
  return page.evaluate(([ここ, 点, 東, 南]) => {
    T.境 = { ok: true, state: "ok", value: "水部", from: "旧水部", m: Math.hypot(東, 南), 方角: KonjakuDisplacement.directionBetween(ここ, 点),
      点, evidence: { tiles: 9, absent: 0, unread: 0 } };
  }, [{ lon, lat }, { lon: toLon, lat: toLat }, 東, 南]);
};
const 当 = (a, b) => a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
const 富岡 = [35.672062, 139.799647];

for (const [名, w, colorScheme] of [["390 明", 390, "light"], ["390 暗", 390, "dark"], ["320 明", 320, "light"]])
  足す(`番号・点線・碑・境目が出て、断りと出典が在り、押す所は 44×44 を割らない（${名}）`, async (page) => {
    await 境目を渡す(page, ...富岡, 40, 90);
    await page.evaluate(() => T.番号(0, 7));
    const r = await page.evaluate(() => ({ ...T.箱(),
      口: [...document.querySelectorAll("button")].filter((b) => b.checkVisibility()).map((b) => { const q = b.getBoundingClientRect(); return [b.innerText, q.width, q.height]; }),
      横: document.documentElement.scrollWidth - innerWidth,
      線: document.querySelector(".near-marks__dots").getAttribute("points").split(" ").length,
      断り: document.getElementById("w").innerText, 一覧: document.getElementById("n").innerText }));
    must(r.番.length >= 2 && r.線 === 8, `番号か点線が出ていない: ${JSON.stringify([r.番, r.線])}`);
    must(r.小.map((x) => x[0]).includes("border") && r.小.length >= 2, `碑か境目の印が無い: ${JSON.stringify(r.小)}`);
    must(r.口.length === r.番.length && r.口.every(([, a, b]) => a >= 44 && b >= 44), `44×44 を割っているか、番号のほかに押せるものがある: ${JSON.stringify(r.口)}`);
    must(r.横 <= 0, `横へ ${r.横}px はみ出した`);
    must(r.断り.startsWith("点線は、歩く道を示すものではありません。") && /国土地理院最適化ベクトルタイル.*直して作成/.test(r.断り), `点線の断りか、目印の出典が見えない: ${r.断り}`);
    const 限らない = await page.evaluate(() => KonjakuAnswer.MONUMENT_NOTE);
    must(限らない && r.一覧.includes(限らない) && /自然災害伝承碑/.test(r.一覧), "碑の断りか出典が無い");
    must(!/次は|散歩道|閉じる/.test(await page.locator("body").innerText()), "置かないと決めた字が在る");
    return `番号 ${r.番.length}、碑と境目 ${r.小.length}`;
  }, { viewport: { width: w, height: 844 }, colorScheme });

足す("番号を押すと、その目印の名前と場所が渡り、そこが選んだ場所になる", async (page) => {
  await page.evaluate(() => T.番号(0, 7));
  const 所 = (n) => page.evaluate((n) => { const s = T.data.walks[0].stops[n - 1], [x, y] = T.px(s);
    const r = document.getElementById("m").getBoundingClientRect(); return [r.left + x, r.top + y]; }, n);
  const [a, b] = [await 所(7), await 所(6)];
  await page.mouse.click((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);      // 点線の上
  // 層が受けても、押しは地図まで伝わってしまう。いちばん上に在るのが地図そのものかを見る
  must(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) === "m", "印の層が、地図の上で押しを受けている");
  must(await page.evaluate(() => T.地図) === 1 && !(await page.evaluate(() => T.押.length)), "点線が、地図への押しを取った");
  await page.mouse.click(...b);
  await page.waitForFunction(() => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6"));
  const r = await page.evaluate(() => ({ 押: T.押[0], 元: T.data.walks[0].stops[5], 数: document.querySelectorAll("[aria-current]").length,
    形: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map((e) => getComputedStyle(e.children[0]).borderRadius) }));
  must(r.押.n === 6 && r.押.名前 === "深川不動尊" && r.押.lat === r.元.lat && r.押.lon === r.元.lon && r.数 === 1, JSON.stringify(r));
  must(new Set(r.形).size === 2, "選んだ番号が、色でしか分からない");
  return "点線の上は地図へ、印の上は印へ";
});

// 印の真ん中を「ここ」から見た方角と、本当の方角・一覧が言う方角とのずれ（度）。ずらした距離（px）も
const ずれ = (page) => page.evaluate(() => {
  const 度 = (x, y) => Math.atan2(x - T.ここ[0], T.ここ[1] - y) * 180 / Math.PI, 差 = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  const 八 = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"], 行 = [...document.querySelectorAll(".near-list__item")];
  return T.箱().小.map(([id, b]) => {
    const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], k = T.状.近く.find((e) => e.id === id), 元 = 度(k.x, k.y);
    const 言う = id === "border" ? /^(.+?)へ /.exec(行.find((e) => e.querySelector(".near-list__mark--border"))?.querySelector(".near-list__far").textContent)?.[1] ?? null : null;
    return { id, px: Math.hypot(x - k.x, y - k.y), 本当と: Math.hypot(k.x - T.ここ[0], k.y - T.ここ[1]) < 1 ? 0 : 差(度(x, y), 元), 言う, 字と: 言う ? 差(度(x, y), 八.indexOf(言う) * 45) : 0 };
  });
});

足す("番号と重なる碑は、横へずらして見せ、本当の場所まで線を引く", async (page) => {
  await page.evaluate(() => T.番号(0, 2));       // 回向院。碑が 14〜31m に 3 つ
  const r = await page.evaluate(() => ({ 小: T.箱().小.length, 近: T.状.近く.length, 元: T.状.近く.map((x) => `M${x.x},${x.y}`),
    線: document.querySelector(".near-marks__lead").getAttribute("d"), 一覧: [...document.querySelectorAll(".near-list__name")].map((e) => e.textContent) }));
  const 動いた = (await ずれ(page)).filter((x) => x.px > 1);
  must(r.近 === 3 && r.小 === 3 && 動いた.length === 3, `碑が隠れているか、番号と重なっていない: ${JSON.stringify([r, 動いた])}`);
  must(r.元.every((m) => r.線.includes(m)), `本当の場所から線が出ていない: ${r.線}`);
  must(r.一覧.length === 3 && r.一覧.includes("安政江戸地震圧死者供養塔"), `一覧に無い: ${r.一覧}`);
  return `地図 ${r.小}、一覧 ${r.一覧.length}`;
});

足す("16 か所のどこでも、番号・名前・碑・境目・「ここ」の札が重ならず、方角が 45 度より狂わず、出さない碑は一覧に在る", async (page) => {
  let 名 = 0, 小 = 0, 引っ込めた = 0, ずらした = 0, 最大 = 0, 狂い = 0;
  for (const 道 of [0, 1]) for (let n = 1; n <= 8; n++) for (const [東, 南] of [[20, 5], [-60, 10], [45, -30]]) {
    const [la, lo] = await page.evaluate(([道, n]) => { const s = T.data.walks[道].stops[n - 1]; return [s.lat, s.lon]; }, [道, n]);
    await 境目を渡す(page, la, lo, 東, 南);
    const r = await page.evaluate(async ([道, n]) => { await T.番号(道, n);
      return { ...T.箱(), 札: T.札, 近: T.状.近く.map((x) => x.id), 外: T.状.近く.filter((p) => p.x < 0 || p.x > innerWidth || p.y < 0 || p.y > 420).length,
        行: document.querySelectorAll(".near-list__row").length, 幅: innerWidth }; }, [道, n]);
    const 全 = [...r.番.map(([t, b]) => ["番", t, b]), ...r.名.map(([t, b]) => ["名", t, b]), ...r.小.map(([t, b]) => ["小", t, b])];
    for (const a of 全) for (const b of 全) if (a !== b && !(a[1] === b[1])) must(!当(a[2], b[2]), `${道}-${n}: ${a.slice(0, 2)} と ${b.slice(0, 2)} が重なる`);
    for (const [t, b] of r.小) for (const k of r.札) must(!当(b, [k.左, k.上, k.右, k.下]), `${道}-${n}: ${t} が「ここ」の印か札に重なる`);
    must(r.名.every(([, b]) => b[0] >= 0 && b[2] <= r.幅), `${道}-${n}: 名前が画面の外へ出た`);
    must(r.行 === r.近.length, `${道}-${n}: 一覧に無い碑か境目がある`);
    for (const x of await ずれ(page)) {
      must(x.本当と <= 46 && x.字と <= 46 && x.px <= 49, `${道}-${n}: ${x.id} の印が、本当の方角から ${x.本当と.toFixed()} 度・${x.px.toFixed()}px ずれた`);
      if (x.px > 1) ずらした++;
      最大 = Math.max(最大, x.px); 狂い = Math.max(狂い, x.本当と);
    }
    名 += r.名.length; 小 += r.小.length; 引っ込めた += r.近.length - r.小.length - r.外;
  }
  must(名 >= 40 && ずらした > 20, `この検査が何も見ていない: ${[名, 小, ずらした]}`);
  must(引っ込めた <= 0, `画面の中の碑か境目が、${引っ込めた} 個隠れた`);
  return `48 通りで、名前 ${名}、碑と境目 ${小}（ずらした ${ずらした}・最大 ${最大.toFixed()}px・方角のずれ ${狂い.toFixed()} 度まで）`;
}, { viewport: { width: 320, height: 844 } });

for (const [何, 道, n] of [["番号を選んでいない", null, null], ["番号を選んでいる", 0, 6]])
  足す(`すぐ近くの境目が、答えの字と同じ方角に見える（${何}とき、16 の向き）`, async (page) => {
    const 出た = [];
    // 番号を選ばない所は、番号も碑も無い東陽。近くのものは、渡した境目 1 つだけ
    const [la, lo] = 道 === null ? [35.67355, 139.81303] : await page.evaluate(([d, n]) => { const s = T.data.walks[d].stops[n - 1]; return [s.lat, s.lon]; }, [道, n]);
    for (const m of [6, 10, 20, 35]) for (let k = 0; k < 16; k++) {
      const 角 = k * Math.PI / 8;
      await 境目を渡す(page, la, lo, m * Math.sin(角), -m * Math.cos(角));
      await page.evaluate(([la, lo]) => T.選ぶ(la, lo), [la, lo]);
      const x = (await ずれ(page)).find((e) => e.id === "border");
      must(x, `${m}m・${k * 22.5} 度: 境目の印が隠れた`);
      must(x.言う, "一覧の方角を読めていない（この検査が何も見ていない）");
      must(x.字と <= 46 && x.本当と <= 46, `${m}m・${k * 22.5} 度: 字は「${x.言う}」なのに、印は ${x.字と.toFixed()} 度ずれて見える`);
      出た.push(x);
    }
    must(出た.some((x) => x.px > 20) && new Set(出た.map((x) => x.言う)).size === 8, "ずれた印が無いか、8 つの方角を通っていない（この検査が何も見ていない）");
    return `${出た.length} 通り、ずれは字から ${Math.max(...出た.map((x) => x.字と)).toFixed()} 度・${Math.max(...出た.map((x) => x.px)).toFixed()}px まで`;
  }, { viewport: { width: 320, height: 844 } });

足す("キーボードで番号順にたどれて、読み上げの名前と「いまここ」がある", async (page) => {
  await page.evaluate(() => T.番号(0, 7));
  const 名 = await page.getByRole("list", { name: "散歩道の目印" }).getByRole("button").allInnerTexts();
  must(名.length >= 2 && 名.every((t, i) => !i || +t.trim()[0] > +名[i - 1].trim()[0]), `並びが番号順でない: ${名}`);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector('.near-mark[aria-current="true"]')?.innerText.startsWith("6"));
  must(await page.evaluate(() => document.activeElement.innerText.startsWith("6")), "押したあと、居場所がなくなった");
  // 地図の外の番号は出さず、フォーカスで器が流れない
  const r = await page.evaluate(() => ({ 外: [...document.querySelectorAll(".near-mark")].filter((b) => !b.checkVisibility()).length, 流: document.querySelector(".near-marks").scrollTop }));
  must(r.外 > 0 && r.流 === 0, JSON.stringify(r));
  return 名.join(" / ");
});

足す("近くに目印が無ければ、番号も点線も断りも残さず、碑は残る。しまうと全部消える", async (page) => {
  await page.evaluate(() => T.番号(0, 7));
  // 7 番の南東。500m 以内に目印は無く、碑は在る
  const 見る = () => page.evaluate(() => ({ 番: T.箱().番.length, 点: document.querySelector(".near-marks__dots").getAttribute("points"),
    並: document.querySelector(".near-marks__list").checkVisibility(), 断: document.getElementById("w").innerText, 小: T.箱().小.length, 状: T.r.state, 碑: T.状.近く.length }));
  await page.evaluate(() => T.選ぶ(35.6655, 139.8035));
  const r = await 見る();
  must(r.状 === "absent" && !r.番 && !r.点 && !r.並 && r.断 === "" && r.碑 > 0 && r.小 > 0, JSON.stringify(r));
  await page.evaluate(async () => { await T.番号(0, 7); T.しまう(); });
  must(!await page.locator(".near-marks").isVisible(), "しまっても残っている");
  return `碑 ${r.小} だけが残る`;
});

足す("データが読めないとき、近くでだけそう言い、碑は出したまま、調べ直しを頼める", async (page) => {
  await page.evaluate(() => T.選ぶ(35.672062, 139.799647));
  const 字 = () => page.evaluate(() => document.getElementById("w").innerText.trim());
  must((await 字()).replace(/\s+/g, "｜") === "散歩道を、うまく読み込めませんでした｜もう一度調べる", `字が違う: ${await 字()}`);
  must(await page.evaluate(() => T.箱().小.length) > 0, "散歩道が読めないと、碑まで消える");
  await page.getByRole("button", { name: "もう一度調べる" }).click();
  must(await page.evaluate(() => T.押.join()) === "retry", "調べ直しを頼めない");
  await page.evaluate(() => T.選ぶ(43.06, 141.35));
  must(await 字() === "", "遠くの土地で、関係のない断りを出している");
  return "近くでだけ言う";
}, { setup: (page) => page.route("**/data/walk.json", (r) => r.fulfill({ status: 503, body: "" })) });

// 位置を直した 2 か所の、土地の答えを固定する。
//   どちらも池のすぐそばで、数 m ずれると「水部」に変わる（旧安田庭園は池まで 4m、兼六園は 12m）。
//   判定は、いまの部品（verify.js / land.js）をそのまま動かす。元のタイルは手元に控えたもので、外へは出ない。
const 控え = JSON.parse(readFileSync(new URL("../fixtures/walk/_meta.json", import.meta.url), "utf8")).files;
足す("位置を直した 2 か所は、水部ではなく、決めたときの答えのまま", async (page) => {
  const r = await page.evaluate(async () => {
    const 見る = async (lat, lon) => {
      const t = await KonjakuLand.terrain({ lon, lat }), m = await KonjakuLand.meijiAnswer({ lon, lat });
      return [t.value, t.artificial ?? "", m.value ?? m.reason].join(" / ");
    };
    const 直 = T.data.walks.flatMap((w) => w.stops).filter((s) => s.fix), out = {};
    for (const s of 直) out[s.name] = await 見る(s.lat, s.lon);
    // 池の側へ少しずらすと、答えが変わること。変わらなければ、この検査は位置を見ていない
    const [a, b] = 直;
    return { out, 池: [await 見る(a.lat - .0001, a.lon), await 見る(b.lat, b.lon - .0002)] };
  });
  const 決め = { 旧安田庭園: "旧水部 / 盛土地･埋立地 / noClass", 兼六園: "台地･段丘 /  / noClass" };
  must(JSON.stringify(r.out) === JSON.stringify(決め), `直した点の答えが変わった: ${JSON.stringify(r.out)}`);
  must(r.池.every((v) => v.startsWith("水部")), `池へずらしても水部にならない（この検査が何も見ていない）: ${r.池}`);
  return Object.entries(r.out).map((x) => x.join(" ")).join("、");
}, { 手元: new Set(Object.keys(控え)), setup: (page) => page.route((u) => !u.href.startsWith(NEXT_BASE), (r) => {
  const f = 控え[r.request().url()];
  return f ? r.fulfill({ body: readFileSync(new URL(`../fixtures/walk/${f}`, import.meta.url)),
    contentType: f.endsWith("png") ? "image/png" : "application/json", headers: { "access-control-allow-origin": "*" } }) : r.abort();
}) });
