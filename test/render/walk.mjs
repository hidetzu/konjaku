// 実描画 — 「近く」の地図の印（散歩道の番号と点線、碑、境目）だけ。地図もネットも無しで開く。
//
// 画面へはまだつないでいない。だから、部品を置いただけの試しのページを、ここで作って開く。
//   碑は配っているデータを、いまの計算で引く。境目は地理院のタイルが要るので、border の返りの形を渡す。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must, askLand } from "./lib.mjs";
import { shiftPlace, tilePosition } from "../map-math.mjs";

const pageNumber = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>「近く」の印</title>
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/near-marks/near-marks.css">
<link rel="stylesheet" href="./components/near-list/near-list.css">
<style>body{margin:0;background:var(--bg);font-family:sans-serif} #m{position:relative;height:420px;overflow:hidden;background:#dfe3dc}
#n,#w{padding:12px;background:var(--surface)}</style>
<div id="m"></div><div id="n"></div><div id="w"></div>
${["domain/point/point", "domain/point/displacement", "domain/point/bounds", "text/words", "domain/land/land-cover-classes", "domain/point/geo", "infra/static-json", "domain/land/landform", "domain/answer",
  "infra/land/gsi-landform", "infra/land/gsi-land-cover", "domain/land/select-headline", "application/land/answer-point", "text/land-names", "infra/outside-reader", "infra/verify", "infra/land", "text/answer", "infra/nearby/monuments", "infra/nearby/walks", "application/nearby/find-nearby", "map/near-mode", "text/nearby-words",
    "components/near-list/near-list", "components/near-marks/near-marks"]
    .map((n) => `<script type="module" src="./${n}.js"></script>`).join("")}
<script type="module">
  // 地図の代わり。z16 の画素で、選んだ場所を器の真ん中に置く
  const tilePosition = ${tilePosition}, stripComments = (lat, lon) => tilePosition(lon, lat, 16 + 8);
  const M = document.getElementById("m"), text = KonjakuNearbyWords;
  window.T = { pressItem: [], map: 0, boundary: undefined };
  M.addEventListener("click", (e) => { if (!e.target.closest(".near-mark")) T.map++; });
  const mark = createNearMarks(M, { label: text.walkText.landmarks, onSelect: (s) => { T.pressItem.push(s); return T.select(s.lat, s.lon); } });
  const listView = createNearList(document.getElementById("n")), 道の字 = createNearList(document.getElementById("w"), { onRetry: () => T.pressItem.push("retry") });
  const F = KonjakuFindNearby, { readOutside } = Konjaku, nearby = F.createNearby();
  nearby.register(F.createMonumentSource(KonjakuMonument.createMonuments({ readOutside }).readAll)); nearby.register(F.createWalkSource(KonjakuWalk.createWalks({ readOutside }).readAll));
  nearby.register(F.createBorderSource(() => T.boundary ?? new Promise(() => {})));
  // 碑と散歩道の両方が届いてからの知らせ
  const findAt = (point) => new Promise((done) => { const off = nearby.subscribe((found) => { if (found.point === point && found.states.monuments !== "pending" && found.states.walk !== "pending") { done(found); queueMicrotask(() => off()); } }); nearby.moveTo(point); });
  T.select = async (lat, lon) => {
    const [cx, cy] = stripComments(lat, lon);
    T.px = (point) => { const [x, y] = stripComments(point.lat, point.lon); return [M.clientWidth / 2 + x - cx, 210 + y - cy]; };
    const nearItem = await findAt({ lon, lat }), walk = nearItem.answers.walk.value;
    T.r = { state: nearItem.states.walk === "none" ? "absent" : nearItem.states.walk, n: walk?.currentNumber ?? null };
    // 「ここ」の点と札（top-later.css の .me と .me-label）。番号を選んでいるあいだ、札は上へ逃げる
    const x = M.clientWidth / 2, top = T.r.n == null ? 34 : 46;
    T.here = [x, 210]; T.label = [{ left: x - 9, right: x + 9, top: 201, bottom: 219 }, { left: x - 16, right: x + 16, top: 210 - top, bottom: 230 - top }];
    T.stateOf = KonjakuNearbyView.placeMarks(walk, nearItem.items, T.px, T.here, T.label);
    mark.update(T.stateOf); listView.update(text.nearby(nearItem)); 道の字.update(text.walk(nearItem));
  };
  T.numbering = (path, n) => { const s = T.data.walks[path].stops[n - 1]; return T.select(s.lat, s.lon); };
  T.hideAway = () => mark.update(null);
  // 見えている印の箱（器の左上から）
  T.box = () => { const o = M.getBoundingClientRect(), boxOf = (e) => { const q = e.getBoundingClientRect(); return [q.left - o.left, q.top - o.top, q.right - o.left, q.bottom - o.top]; };
    const b = [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility());
    return { number: b.map((e) => [e.innerText, boxOf(e.children[0])]), name: b.filter((e) => getComputedStyle(e.children[1]).opacity !== "0").map((e) => [e.innerText, boxOf(e.children[1])]),
      small: [...document.querySelectorAll(".near-dot")].map((e) => [e.dataset.id, boxOf(e)]) }; };
  KonjakuStatic.fetchFile("./data/walk.json").then((r) => { T.data = r.data ?? { state: r.state }; });   // 目印の場所を引くため
</script></html>`;

export const CASES = [];
const add = (name, check, more = {}) => CASES.push({ name: `「近く」の地図の印: ${name}`, path: "/walk-parts",
  origin: NEXT_BASE, viewport: { width: 390, height: 844 }, ...more,
  async setup(page) {
    await page.route("**/walk-parts", (r) => r.fulfill({ contentType: "text/html", body: pageNumber }));
    await more.setup?.(page);
  },
  async check(page, reqs) {
    await page.waitForFunction(() => window.T?.data, null, { timeout: 10000 });
    const r = await check(page, reqs);
    const outside = reqs.filter((u) => !u.startsWith(NEXT_BASE) && !more.atHand?.has(u));
    must(!outside.length, `部品だけなのに、外へ出た: ${outside[0]}`);
    return r;
  } });
// 境目の点は、選んだ場所から東へ・南へずらした m で渡す
const provideBorder = (page, lat, lon, east, south) => { const [toLon, toLat] = shiftPlace(lon, lat, east, -south);
  return page.evaluate(([here, point, east, south]) => {
    T.boundary = { state: "ok", reason: null, value: { from: { key: "formerWater" }, to: { key: "waterBody" },
      displacement: { distance: Math.hypot(east, south), direction: KonjakuDisplacement.directionBetween(here, point) }, point } };
  }, [{ lon, lat }, { lon: toLon, lat: toLat }, east, south]);
};
const hitItem = (a, b) => a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
const TOMIOKA = [35.672062, 139.799647];

for (const [name, w, colorScheme] of [["390 明", 390, "light"], ["390 暗", 390, "dark"], ["320 明", 320, "light"]])
  add(`番号・点線・碑・境目が出て、断りと出典が在り、押す所は 44×44 を割らない（${name}）`, async (page) => {
    await provideBorder(page, ...TOMIOKA, 40, 90);
    await page.evaluate(() => T.numbering(0, 7));
    const r = await page.evaluate(() => ({ ...T.box(),
      button: [...document.querySelectorAll("button")].filter((b) => b.checkVisibility()).map((b) => { const q = b.getBoundingClientRect(); return [b.innerText, q.width, q.height]; }),
      x: document.documentElement.scrollWidth - innerWidth,
      line: document.querySelector(".near-marks__dots").getAttribute("points").split(" ").length,
      note: document.getElementById("w").innerText, listView: document.getElementById("n").innerText }));
    must(r.number.length >= 2 && r.line === 8, `番号か点線が出ていない: ${JSON.stringify([r.number, r.line])}`);
    must(r.small.map((x) => x[0]).includes("border") && r.small.length >= 2, `碑か境目の印が無い: ${JSON.stringify(r.small)}`);
    must(r.button.length === r.number.length && r.button.every(([, a, b]) => a >= 44 && b >= 44), `44×44 を割っているか、番号のほかに押せるものがある: ${JSON.stringify(r.button)}`);
    must(r.x <= 0, `横へ ${r.x}px はみ出した`);
    must(r.note.startsWith("点線は、歩く道を示すものではありません。") && /国土地理院最適化ベクトルタイル.*直して作成/.test(r.note), `点線の断りか、目印の出典が見えない: ${r.note}`);
    const notLimited = await page.evaluate(() => KonjakuAnswer.MONUMENT_NOTE);
    must(notLimited && r.listView.includes(notLimited) && /自然災害伝承碑/.test(r.listView), "碑の断りか出典が無い");
    must(!/次は|散歩道|閉じる/.test(await page.locator("body").innerText()), "置かないと決めた字が在る");
    return `番号 ${r.number.length}、碑と境目 ${r.small.length}`;
  }, { viewport: { width: w, height: 844 }, colorScheme });

add("番号を押すと、その目印の名前と場所が渡り、そこが選んだ場所になる", async (page) => {
  await page.evaluate(() => T.numbering(0, 7));
  const spot = (n) => page.evaluate((n) => { const s = T.data.walks[0].stops[n - 1], [x, y] = T.px(s);
    const r = document.getElementById("m").getBoundingClientRect(); return [r.left + x, r.top + y]; }, n);
  const [a, b] = [await spot(7), await spot(6)];
  await page.mouse.click((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);      // 点線の上
  // 層が受けても、押しは地図まで伝わってしまう。いちばん上に在るのが地図そのものかを見る
  must(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) === "m", "印の層が、地図の上で押しを受けている");
  must(await page.evaluate(() => T.map) === 1 && !(await page.evaluate(() => T.pressItem.length)), "点線が、地図への押しを取った");
  await page.mouse.click(...b);
  await page.waitForFunction(() => document.querySelector(".near-mark[aria-current]")?.innerText.startsWith("6"));
  const r = await page.evaluate(() => ({ pressItem: T.pressItem[0], original: T.data.walks[0].stops[5], count: document.querySelectorAll("[aria-current]").length,
    shape: [...document.querySelectorAll(".near-mark")].filter((e) => e.checkVisibility()).map((e) => getComputedStyle(e.children[0]).borderRadius) }));
  must(r.pressItem.n === 6 && r.pressItem.name === "深川不動尊" && r.pressItem.lat === r.original.lat && r.pressItem.lon === r.original.lon && r.count === 1, JSON.stringify(r));
  must(new Set(r.shape).size === 2, "選んだ番号が、色でしか分からない");
  return "点線の上は地図へ、印の上は印へ";
});

// 印の真ん中を「ここ」から見た方角と、本当の方角・一覧が言う方角とのずれ（度）。ずらした距離（px）も
const offset = (page) => page.evaluate(() => {
  const degrees = (x, y) => Math.atan2(x - T.here[0], T.here[1] - y) * 180 / Math.PI, difference = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  const eighth = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"], rowList = [...document.querySelectorAll(".near-list__item")];
  return T.box().small.map(([id, b]) => {
    const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], k = T.stateOf.nearby.find((e) => e.id === id), original = degrees(k.x, k.y);
    const say = id === "border" ? /^(.+?)へ /.exec(rowList.find((e) => e.querySelector(".near-list__mark--border"))?.querySelector(".near-list__far").textContent)?.[1] ?? null : null;
    return { id, px: Math.hypot(x - k.x, y - k.y), trueAnd: Math.hypot(k.x - T.here[0], k.y - T.here[1]) < 1 ? 0 : difference(degrees(x, y), original), say, withText: say ? difference(degrees(x, y), eighth.indexOf(say) * 45) : 0 };
  });
});

add("番号と重なる碑は、横へずらして見せ、本当の場所まで線を引く", async (page) => {
  await page.evaluate(() => T.numbering(0, 2));       // 回向院。碑が 14〜31m に 3 つ
  const r = await page.evaluate(() => ({ small: T.box().small.length, nearItem: T.stateOf.nearby.length, original: T.stateOf.nearby.map((x) => `M${x.x},${x.y}`),
    line: document.querySelector(".near-marks__lead").getAttribute("d"), listView: [...document.querySelectorAll(".near-list__name")].map((e) => e.textContent) }));
  const moved = (await offset(page)).filter((x) => x.px > 1);
  must(r.nearItem === 3 && r.small === 3 && moved.length === 3, `碑が隠れているか、番号と重なっていない: ${JSON.stringify([r, moved])}`);
  must(r.original.every((m) => r.line.includes(m)), `本当の場所から線が出ていない: ${r.line}`);
  must(r.listView.length === 3 && r.listView.includes("安政江戸地震圧死者供養塔"), `一覧に無い: ${r.listView}`);
  return `地図 ${r.small}、一覧 ${r.listView.length}`;
});

add("16 か所のどこでも、番号・名前・碑・境目・「ここ」の札が重ならず、方角が 45 度より狂わず、出さない碑は一覧に在る", async (page) => {
  let name = 0, small = 0, retracted = 0, shifted = 0, max = 0, drift = 0;
  for (const path of [0, 1]) for (let n = 1; n <= 8; n++) for (const [east, south] of [[20, 5], [-60, 10], [45, -30]]) {
    const [la, lo] = await page.evaluate(([path, n]) => { const s = T.data.walks[path].stops[n - 1]; return [s.lat, s.lon]; }, [path, n]);
    await provideBorder(page, la, lo, east, south);
    const r = await page.evaluate(async ([path, n]) => { await T.numbering(path, n);
      return { ...T.box(), label: T.label, nearItem: T.stateOf.nearby.map((x) => x.id), outside: T.stateOf.nearby.filter((p) => p.x < 0 || p.x > innerWidth || p.y < 0 || p.y > 420).length,
        rows: document.querySelectorAll(".near-list__row").length, width: innerWidth }; }, [path, n]);
    const whole = [...r.number.map(([t, b]) => ["番", t, b]), ...r.name.map(([t, b]) => ["名", t, b]), ...r.small.map(([t, b]) => ["小", t, b])];
    for (const a of whole) for (const b of whole) if (a !== b && !(a[1] === b[1])) must(!hitItem(a[2], b[2]), `${path}-${n}: ${a.slice(0, 2)} と ${b.slice(0, 2)} が重なる`);
    for (const [t, b] of r.small) for (const k of r.label) must(!hitItem(b, [k.left, k.top, k.right, k.bottom]), `${path}-${n}: ${t} が「ここ」の印か札に重なる`);
    must(r.name.every(([, b]) => b[0] >= 0 && b[2] <= r.width), `${path}-${n}: 名前が画面の外へ出た`);
    must(r.rows === r.nearItem.length, `${path}-${n}: 一覧に無い碑か境目がある`);
    for (const x of await offset(page)) {
      must(x.trueAnd <= 46 && x.withText <= 46 && x.px <= 49, `${path}-${n}: ${x.id} の印が、本当の方角から ${x.trueAnd.toFixed()} 度・${x.px.toFixed()}px ずれた`);
      if (x.px > 1) shifted++;
      max = Math.max(max, x.px); drift = Math.max(drift, x.trueAnd);
    }
    name += r.name.length; small += r.small.length; retracted += r.nearItem.length - r.small.length - r.outside;
  }
  must(name >= 40 && shifted > 20, `この検査が何も見ていない: ${[name, small, shifted]}`);
  must(retracted <= 0, `画面の中の碑か境目が、${retracted} 個隠れた`);
  return `48 通りで、名前 ${name}、碑と境目 ${small}（ずらした ${shifted}・最大 ${max.toFixed()}px・方角のずれ ${drift.toFixed()} 度まで）`;
}, { viewport: { width: 320, height: 844 } });

for (const [caseName, path, n] of [["番号を選んでいない", null, null], ["番号を選んでいる", 0, 6]])
  add(`すぐ近くの境目が、答えの字と同じ方角に見える（${caseName}とき、16 の向き）`, async (page) => {
    const actual = [];
    // 番号を選ばない所は、番号も碑も無い東陽。近くのものは、渡した境目 1 つだけ
    const [la, lo] = path === null ? [35.67355, 139.81303] : await page.evaluate(([d, n]) => { const s = T.data.walks[d].stops[n - 1]; return [s.lat, s.lon]; }, [path, n]);
    for (const m of [6, 10, 20, 35]) for (let k = 0; k < 16; k++) {
      const corner = k * Math.PI / 8;
      await provideBorder(page, la, lo, m * Math.sin(corner), -m * Math.cos(corner));
      await page.evaluate(([la, lo]) => T.select(la, lo), [la, lo]);
      const x = (await offset(page)).find((e) => e.id === "border");
      must(x, `${m}m・${k * 22.5} 度: 境目の印が隠れた`);
      must(x.say, "一覧の方角を読めていない（この検査が何も見ていない）");
      must(x.withText <= 46 && x.trueAnd <= 46, `${m}m・${k * 22.5} 度: 字は「${x.say}」なのに、印は ${x.withText.toFixed()} 度ずれて見える`);
      actual.push(x);
    }
    must(actual.some((x) => x.px > 20) && new Set(actual.map((x) => x.say)).size === 8, "ずれた印が無いか、8 つの方角を通っていない（この検査が何も見ていない）");
    return `${actual.length} 通り、ずれは字から ${Math.max(...actual.map((x) => x.withText)).toFixed()} 度・${Math.max(...actual.map((x) => x.px)).toFixed()}px まで`;
  }, { viewport: { width: 320, height: 844 } });

add("キーボードで番号順にたどれて、読み上げの名前と「いまここ」がある", async (page) => {
  await page.evaluate(() => T.numbering(0, 7));
  const name = await page.getByRole("list", { name: "散歩道の目印" }).getByRole("button").allInnerTexts();
  must(name.length >= 2 && name.every((t, i) => !i || +t.trim()[0] > +name[i - 1].trim()[0]), `並びが番号順でない: ${name}`);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector('.near-mark[aria-current="true"]')?.innerText.startsWith("6"));
  must(await page.evaluate(() => document.activeElement.innerText.startsWith("6")), "押したあと、居場所がなくなった");
  // 地図の外の番号は出さず、フォーカスで器が流れない
  const r = await page.evaluate(() => ({ outside: [...document.querySelectorAll(".near-mark")].filter((b) => !b.checkVisibility()).length, streamed: document.querySelector(".near-marks").scrollTop }));
  must(r.outside > 0 && r.streamed === 0, JSON.stringify(r));
  return name.join(" / ");
});

add("近くに目印が無ければ、番号も点線も断りも残さず、碑は残る。しまうと全部消える", async (page) => {
  await page.evaluate(() => T.numbering(0, 7));
  // 7 番の南東。500m 以内に目印は無く、碑は在る
  const inspect = () => page.evaluate(() => ({ number: T.box().number.length, point: document.querySelector(".near-marks__dots").getAttribute("points"),
    inOrder: document.querySelector(".near-marks__list").checkVisibility(), noteItem: document.getElementById("w").innerText, small: T.box().small.length, stateOf: T.r.state, monument: T.stateOf.nearby.length }));
  await page.evaluate(() => T.select(35.6655, 139.8035));
  const r = await inspect();
  must(r.stateOf === "absent" && !r.number && !r.point && !r.inOrder && r.noteItem === "" && r.monument > 0 && r.small > 0, JSON.stringify(r));
  await page.evaluate(async () => { await T.numbering(0, 7); T.hideAway(); });
  must(!await page.locator(".near-marks").isVisible(), "しまっても残っている");
  return `碑 ${r.small} だけが残る`;
});

add("データが読めないとき、近くでだけそう言い、碑は出したまま、調べ直しを頼める", async (page) => {
  await page.evaluate(() => T.select(35.672062, 139.799647));
  const textOf = () => page.evaluate(() => document.getElementById("w").innerText.trim());
  must((await textOf()).replace(/\s+/g, "｜") === "散歩道を、うまく読み込めませんでした｜もう一度調べる", `字が違う: ${await textOf()}`);
  must(await page.evaluate(() => T.box().small.length) > 0, "散歩道が読めないと、碑まで消える");
  await page.getByRole("button", { name: "もう一度調べる" }).click();
  must(await page.evaluate(() => T.pressItem.join()) === "retry", "調べ直しを頼めない");
  await page.evaluate(() => T.select(43.06, 141.35));
  must(await textOf() === "", "遠くの土地で、関係のない断りを出している");
  return "近くでだけ言う";
}, { setup: (page) => page.route("**/data/walk.json", (r) => r.fulfill({ status: 503, body: "" })) });

// 位置を直した 2 か所の、土地の答えを固定する。
//   どちらも池のすぐそばで、数 m ずれると「水部」に変わる（旧安田庭園は池まで 4m、兼六園は 12m）。
//   判定は、いまの部品（verify.js / land.js）をそのまま動かす。元のタイルは手元に控えたもので、外へは出ない。
const cache = JSON.parse(readFileSync(new URL("../fixtures/walk/_meta.json", import.meta.url), "utf8")).files;
add("位置を直した 2 か所は、水部ではなく、決めたときの答えのまま", async (page) => {
  const inspect = async (lat, lon) => {
    const { landform, landCover } = await askLand(page, { lon, lat });
    return [landform.value, landform.artificial ?? "", landCover.value ?? landCover.reason].join(" / ");
  };
  const direct = await page.evaluate(() => T.data.walks.flatMap((w) => w.stops).filter((s) => s.fix).map(({ name, lat, lon }) => ({ name, lat, lon }))), out = {};
  for (const s of direct) out[s.name] = await inspect(s.lat, s.lon);
  // 池の側へ少しずらすと、答えが変わること。変わらなければ、この検査は位置を見ていない
  const [a, b] = direct, r = { out, pond: [await inspect(a.lat - .0001, a.lon), await inspect(b.lat, b.lon - .0002)] };
  const decision = { "旧安田庭園": "旧水部 / 盛土地･埋立地 / noClass", "兼六園": "台地･段丘 /  / noClass" };
  must(JSON.stringify(r.out) === JSON.stringify(decision), `直した点の答えが変わった: ${JSON.stringify(r.out)}`);
  must(r.pond.every((v) => v.startsWith("水部")), `池へずらしても水部にならない（この検査が何も見ていない）: ${r.pond}`);
  return Object.entries(r.out).map((x) => x.join(" ")).join("、");
}, { atHand: new Set(Object.keys(cache)), setup: (page) => page.route((u) => !u.href.startsWith(NEXT_BASE), (r) => {
  const f = cache[r.request().url()];
  return f ? r.fulfill({ body: readFileSync(new URL(`../fixtures/walk/${f}`, import.meta.url)),
    contentType: f.endsWith("png") ? "image/png" : "application/json", headers: { "access-control-allow-origin": "*" } }) : r.abort();
}) });
