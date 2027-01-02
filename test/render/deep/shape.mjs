// 実描画 — 読み物（/deep）の形。年代のボタン、小さい地図、畳むもの・畳まないもの。
//
// 外の資料は、すべてここで返す（国土地理院にも J-SHIS にも行かない）。
import { NEXT_BASE, must } from "../lib.mjs";
import { metersPerPixel, tileNumber } from "../../map-math.mjs";
import { replyOutside } from "../saved/read-wide.mjs";
import { ALL_READ, LANDFORM, createPlace } from "../fake/land.mjs";
import { withFakeLand } from "../fake/open.mjs";
import { createForward, sameAsEnd, sameOnceShown } from "../lib-page.mjs";
import { waitUntil } from "../wait-until.mjs";
import { watchDrawn } from "../watch-drawn.mjs";

const here = { lat: 35.6717, lon: 139.7965 };   // 半径 5km に碑が 3 つあり、どれも小さい地図に入る
const openUp = { "access-control-allow-origin": "*" };

export const CASES = [];
const addCase = (name, check, { width = 390, height = 844, setup } = {}) => CASES.push({
  name: `読み物の形: ${name}`, path: `/deep?ll=${here.lat},${here.lon}`, origin: NEXT_BASE, viewport: { width, height },
  async setup(page) { await replyOutside(page); await setup?.(page); },
  check,
});
// 作り物の土地で見る形。外の返事を 1 つずつ書かず、土地に何が在るかだけを書く。read（と、渡す値 given）は、終わりにも途中にも使う読み方
const HERE = `${here.lat},${here.lon}`;
const addFakeCase = (name, read, check, { width = 390, height = 844, land, monuments = [], setup, given } = {}) => CASES.push(withFakeLand(
  { places: [createPlace("読み物の土地", HERE, { ...ALL_READ, ...land })], monuments },
  { name: `読み物の形: ${name}`, path: "/about", origin: NEXT_BASE, viewport: { width, height }, setup,
    async check(page, _requests, replies) {
      const drawn = await watchDrawn(page, read, given);
      await page.goto(`${NEXT_BASE}/deep?ll=${HERE}`, { waitUntil: "domcontentloaded" });
      await actual(page); await replies.waitForEnd();
      return check(page, drawn, replies);
    } }));
const actual = (page) => page.waitForFunction(() => document.querySelector("#photoNow .frame__win")
  && !document.getElementById("nearFrom").hidden && !document.getElementById("readSec").hidden, null, { timeout: 20000 });

const readEras = () => {
  const e = document.getElementById("photoEras"), last = e?.lastElementChild;
  if (!last) return { isBlank: true };   // 返事が届くまでは、並びが無い
  return { overflow: e.scrollWidth - e.clientWidth, smallOnes: [...e.children].filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).length,
    x: document.documentElement.scrollWidth - innerWidth, last: last.innerText, hasLastButton: last.matches("button"),
    year: document.querySelector("#photoThen .frame__y").textContent, selected: [...document.querySelectorAll('.photo__era[aria-pressed="true"] .photo__year')].map((b) => b.textContent).join(),
    image: [...document.querySelectorAll('#photoThen [data-layer="photo"] img')].some((i) => i.naturalWidth > 0) };
};
for (const width of [390, 320])
  addFakeCase(`幅 ${width} で、年代の並びが送らずに全部見え、選んだ年代だけを読む`, readEras, async (page, drawn, replies) => {
    const verify = (...years) => (r) => {
      must(r.overflow <= 0 && !r.smallOnes && r.x <= 0, `はみ出すか、44 を割る: ${JSON.stringify(r)}`);
      must(r.last === "現在" && !r.hasLastButton, `端が、押せない「現在」でない: ${JSON.stringify(r)}`);
      must(r.year === r.selected && years.includes(r.year), `選んだ年代と枠の年が合わない: ${JSON.stringify(r)}`);
    };
    verify("1936–42")(await page.evaluate(readEras)); await drawn.check("年代の並び", sameOnceShown(verify("1936–42")));
    const countRead = () => ({ all: replies.countPictures("photos"), chosen: replies.countPictures("photos", "1961") }), before = countRead();
    await page.locator("#photoEras").getByText("1961–69").click(); await replies.waitForEnd();
    await drawn.wait("選んだ年代と絵", (after) => after.year === "1961–69" && after.image, { isAllowed: sameAsEnd(verify("1936–42", "1961–69")) });
    const after = countRead(), chosen = after.chosen - before.chosen;
    must(chosen && after.all - before.all === chosen, `選んでいない年代の絵まで読んでいる: ${JSON.stringify({ before, after })}`);
    return `選ぶと ${chosen} 枚だけ読む`;
  }, { width });

addFakeCase("広い幅では、右がいつも「現在」で、選べる年代が 1 つならボタンを出さない", () => ({
  frame: [...document.querySelectorAll(".frame")].filter((e) => e.checkVisibility() && e.children.length).map((f) => f.querySelector(".frame__y").textContent),
  buttons: [...document.querySelectorAll(".photo__era")].filter((e) => e.checkVisibility()).length,
}), async (page, drawn) => {
  const verifyFrames = (r) => must(r.frame.length === 2 && r.frame[1] === "現在" && r.frame[0] !== "現在", `並びが違う: ${r.frame}`);
  const verifyButtons = (r) => must(r.buttons === 0, `押しても何も変わらないボタンが ${r.buttons} 個ある`);
  // 返事が届くまでは、枠が無い。ボタンは、いつも無い
  const isYet = (now) => !now.frame.length && !now.buttons;
  const r = await drawn.wait("並べた枠", (now) => now.frame.length === 2, { isAllowed: sameOnceShown((now) => { verifyButtons(now); verifyFrames(now); }, isYet) });
  verifyFrames(r); verifyButtons(r);
  return r.frame.join(" と ");
}, { width: 1280, land: { landCover: "absent", photos: { 1974: "ok", rest: "absent" } } });

// 地理院タイルの利用の条件: 出典の字と、一覧へのリンク。絵を敷いた枠の、どれにも要る。
for (const [width, scale, colorScheme] of [[390, 1, "light"], [390, 1, "dark"], [320, 2, "light"], [1280, 1, "light"]])
  addCase(`どの絵の出典からも、地理院タイル一覧を新しい窓で開ける（幅 ${width}${scale > 1 ? "・字 200%" : ""}${colorScheme === "dark" ? "・暗い画面" : ""}）`, async (page) => {
    await actual(page);
    const wins = page.locator(".frame__win:has(img, konjaku-map), .near__map:has(konjaku-map)").filter({ visible: true });
    for (const win of await wins.all()) { await win.scrollIntoViewIfNeeded(); await win.locator(".frame__citeText").waitFor({ state: "attached" }); }   // 地図は、見えてから描く
    const frames = await page.evaluate(() => [...document.querySelectorAll(".frame__win, .near__map")]
      .filter((e) => e.checkVisibility() && e.querySelector("img, konjaku-map")).map((frame) => {
        frame.scrollIntoView({ block: "center", behavior: "instant" });
        const link = frame.querySelector("a.frame__cite"), label = link?.querySelector(".frame__citeText");
        if (!label) return { hasLink: false };
        const box = frame.getBoundingClientRect(), tap = link.getBoundingClientRect(), text = label.getBoundingClientRect();
        const isHit = (x, y) => link.contains(document.elementFromPoint(x, y));
        return { hasLink: true, text: label.textContent, href: link.href, target: link.target, rel: link.rel,
          isTapSize: tap.width >= 44 && tap.height >= 44,
          isInside: text.left >= box.left && text.right <= box.right && text.bottom <= box.bottom && tap.top >= box.top,
          isPressable: isHit(text.x + text.width / 2, text.y + text.height / 2) && isHit(tap.x + tap.width / 2, tap.y + 2),
          color: getComputedStyle(label).color, back: getComputedStyle(label).backgroundColor };
      }));
    must(frames.length === 3, `絵を敷いた枠の数が違う（この検査が何も見ていない）: ${frames.length}`);
    for (const f of frames) must(f.hasLink && f.text === "出典 国土地理院" && f.href === "https://maps.gsi.go.jp/development/ichiran.html"
      && f.target === "_blank" && f.rel === "noopener" && f.isTapSize && f.isInside && f.isPressable && f.color !== f.back,
      `出典の一覧へ行けない: ${JSON.stringify(f)}`);
    return `${frames.length} 枚とも`;
  }, { width, setup: async (page) => {
    await page.emulateMedia({ colorScheme });
    if (scale > 1) await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  } });

// 年代を続けて押したとき、前の年代の返事が、いまの枠を書き替えない。枠は 1 つを使い回している。
//   遅れて届いたのが成功でも、外した地図の返事は同じ道で捨てる（計算の検査が見る）。ここは、外すと本当に返事が止まることを見る
{
  let release = () => {};
  const inspectFrame = () => {
    const f = document.getElementById("photoThen"), w = f?.querySelector(".frame__win");
    if (!w) return { isBlank: true };
    return { year: f.querySelector(".frame__y").textContent, pressed: document.querySelector('.photo__era[aria-pressed="true"] .photo__year')?.textContent, frame: f.className, image: [...f.querySelectorAll("img")].filter((i) => i.naturalWidth).length,
      point: !!w.querySelector(".me")?.checkVisibility(), note: !!f.querySelector(".frame__miss") };
  };
  addFakeCase("幅 390 で、前に選んだ年代の写真の失敗が遅れて届いても、いまの写真の見え方が変わらない", inspectFrame, async (page, drawn) => {
    const press = (text) => page.locator(".photo__era", { hasText: text }).click(), inspect = () => page.evaluate(inspectFrame);
    // 枠の年は、押した年代と同じで、押した順にだけ替わる。どの間も、点が在り、読めなかったとは言わない。
    //   絵が無い間は、絵の無い枠。絵が届いてから枠が替わるまでは、数コマ空いてよい（画面は、届いた知らせを受けてから替える）
    const isWaiting = (now) => /frame--none/.test(now.frame);
    const verifyYear = (...years) => {
      const goYear = createForward();
      return (now) => {
        must(years.includes(now.year) && now.year === now.pressed && now.point && !now.note && !/frame--unread/.test(now.frame) && (isWaiting(now) || now.image), `枠の年か、枠の組か、点か、字が違う: ${JSON.stringify(now)}`);
        must(now.year !== "1974–78" || (isWaiting(now) && !now.image), `止めてある絵が、届いた形で出た: ${JSON.stringify(now)}`);
        goYear(years.indexOf(now.year), now.year);
      };
    };
    await drawn.check("押す前の枠", sameOnceShown(verifyYear("1936–42")));
    await press("1974–78");
    // 前の年代の絵。画面の聞き手より後に付けるので、これが鳴ったときは、画面はもう動き終わっている
    await page.evaluate((point) => { const late = document.querySelector(`#photoThen img[src*="/16/${point}."]`); window.lateReply = null;
      for (const end of ["load", "error"]) late.addEventListener(end, () => { window.lateReply = end; }); }, tileNumber(here.lon, here.lat, 16).join("/"));
    await drawn.check("前の年代を押したあと", sameAsEnd(verifyYear("1936–42", "1974–78")));
    await press("1961–69");
    const isRight = (now) => now.year === "1961–69" && now.point && !now.note && !isWaiting(now) && now.image;
    const before = await waitUntil(inspect, isRight, { label: "選んだ年代の枠" });
    await drawn.check("年代を続けて押したあと", sameAsEnd(verifyYear("1974–78", "1961–69")));
    must(await page.evaluate(() => window.lateReply) === null, "前の年代の返事が、もう届いている（この検査が何も見ていない）");
    release();
    const arrived = await waitUntil(() => page.evaluate(() => window.lateReply), (reply) => reply !== null, { label: "前の年代の返事" });
    must(arrived === "error", `前の年代の返事が、書いたとおりに届いていない（この検査が何も見ていない）: ${arrived}`);
    const after = await inspect();
    const verifySame = (now) => must(JSON.stringify(before) === JSON.stringify(now), `遅れて届いた返事で、いまの枠が変わった: ${JSON.stringify(before)} → ${JSON.stringify(now)}`);
    verifySame(after);
    await drawn.check("遅れて届いたあと", sameAsEnd(verifySame));
    return `${after.year}・点あり`;
  }, { setup: (_page, replies) => {
    // 写真が在るかは、もう分かっている。絵だけを止めて、放す
    replies.failPicture("photos", "1974");
    release = replies.holdPicture("photos", "1974").release;
  } });
}

addCase("土地の境目を読めないとき、黙らず、畳まずに言う", async (page) => {
  await actual(page);
  const r = await page.evaluate(() => { const e = document.getElementById("borderNote");
    return { text: e.textContent, isVisible: e.checkVisibility(), convention: KonjakuAnswer.BORDER.failed, items: document.getElementById("borderLine").innerText }; });
  must(r.isVisible && r.text === r.convention && /うまく読み込めませんでした$/.test(r.text), `読めなかったことを言っていない: ${JSON.stringify(r)}`);
  must(!/境目/.test(r.items), `読めないのに、境目を並べている: ${r.items}`);
  return r.text;
}, { setup: (page) => {   // 答えの出る足元の 1 枚だけを読めて、まわりの 8 枚は読めない
  const [x, y] = tileNumber(here.lon, here.lat, 16);
  return page.route(/\/experimental_landformclassification1\/16\//, (r) => (r.request().url().includes(`/16/${x}/${y}.geojson`) ? r.fallback() : r.abort()));
} });

const readElevation = () => { const e = document.getElementById("heightNote");
  return { text: e?.textContent.trim() || null, isVisible: !!e?.checkVisibility(), insideFold: !!e?.closest("details"), hasGraph: ["heightFigure", "heightTurn"].some((id) => document.getElementById(id)?.checkVisibility()) }; };
for (const [name, elevation, text] of [["を読めない", { error: "noConnection" }, "標高を、うまく読み込めませんでした"], ["の記録が無い", "absent", "この場所の標高は、記録されていません"]])
  addFakeCase(`標高${name}とき、黙らず、畳まずに言う`, readElevation, async (page, drawn) => {
    const verify = (r) => {
      must(r.text === text && r.isVisible && !r.insideFold, `標高の言い方か、置き場所が違う: ${JSON.stringify(r)}`);
      must(!r.hasGraph, "値が無いのに、グラフか、向きの切り替えが在る");
    };
    const r = await page.evaluate(readElevation);
    verify(r); await drawn.check("標高の字", sameOnceShown(verify, ({ text: now }) => now === null));
    return r.text;
  }, { land: { elevation } });

const readLine = () => {
  const boxOf = (selector) => document.querySelector(selector)?.getBoundingClientRect(), map = boxOf("#heightMap"), line = boxOf("#heightMap .height__line"), { scrollWidth, clientWidth } = document.documentElement;
  return { note: document.getElementById("heightNote")?.textContent, noteWidth: boxOf("#heightNote")?.width, graph: boxOf("#heightGraph svg")?.height ?? 0, isInside: !!line && line.width > map.width * .8 && line.left >= map.left && line.right <= map.right, overflow: scrollWidth - clientWidth };
};
for (const width of [390, 1280]) addFakeCase(`ここを通る線の高さをグラフで出し、「ここ」は 1 点の値だと言う（幅 ${width}）`, readLine, async (page) => {
  const r = await page.evaluate(readLine);
  must(/東西の線/.test(r.note) && /「ここ」は 2.4m。この 1 点だけの値です/.test(r.note), `「ここ」の値か、どの線かを言っていない: ${r.note}`);
  must(r.noteWidth < 700, `読む行が広すぎる（${r.noteWidth}px）`);
  must(r.graph > 100 && r.isInside && r.overflow <= 0, `グラフが低いか、地図の線がはみ出ている: ${JSON.stringify(r)}`);
  return r.note;
}, { width });

// 節へ動く 3 行。名の下に文を折るので、字を大きくしても、横にはみ出さず、縦に伸びすぎない
const readJump = () => {
  const { scrollWidth, clientWidth } = document.documentElement, rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return { overflow: scrollWidth - clientWidth, rows: [...document.querySelectorAll("#jump a")].map((row) => ({ text: row.textContent, height: row.offsetHeight / rem, outside: row.scrollWidth - row.clientWidth })) };
};
addFakeCase("節へ動く 3 行が、字 200% でも、はみ出さずに読める（幅 320）", readJump, async (page) => {
  const r = await page.evaluate(readJump);
  must(r.rows.length === 3 && r.overflow <= 0, `横にはみ出している: ${JSON.stringify(r)}`);
  for (const row of r.rows) must(row.outside <= 0 && row.height < 6, `行からはみ出すか、縦に伸びすぎている: ${JSON.stringify(row)}`);
  return r.rows.map(({ height }) => height.toFixed(1)).join(" / ");
}, { width: 320, setup: (page) => page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; })) });

// 境目が近いとき。選んだ場所の点も、番号の字も、隠れない。碑も 3 つ、同じ小さい地図に入る
const MONUMENTS = [[35.672053, 139.797941], [35.672006, 139.799377], [35.671586, 139.792201]].map(([lat, lon], i) => (
  { id: `碑 ${i + 1}`, point: { lat, lon }, name: `作り物の碑 ${i + 1}`, disasterKind: "地震", disasterName: "作り物の地震", builtYear: 1930 }));
const readNumbers = ({ northPx, mapPx }) => {
  const map = document.getElementById("nearMap"), point = map?.querySelector(".near__here");
  if (!point) return { isBlank: true };   // 返事が届くまでは、小さい地図が無い
  const w = map.getBoundingClientRect(), boxOf = (e) => e.getBoundingClientRect();
  const inside = (e) => { const b = boxOf(e); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = inside(point), numbers = [...map.querySelectorAll(".near__no")];
  const line = map.querySelector(".near__lead"), original = [w.left + map.clientLeft + parseFloat(line?.style.left) / 100 * map.clientWidth, w.top + map.clientTop + parseFloat(line?.style.top) / 100 * map.clientHeight];
  return { overlapping: numbers.map((e) => { const [a, b] = inside(e); return Math.hypot(a - x, b - y) - boxOf(e).width / 2 - boxOf(point).width / 2; }),
    outside: numbers.filter((e) => { const b = boxOf(e); return b.left < w.left || b.right > w.right || b.top < w.top || b.bottom > w.bottom; }).length,
    textOverlap: Math.min(...numbers.slice(0, map.querySelectorAll(".near__lead").length).flatMap((e) => numbers.filter((o) => o !== e).map((o) => { const [a, b] = inside(e), [c, d] = inside(o); return Math.hypot(a - c, b - d) - boxOf(e).width; }))),
    // 線の元は、境目の場所のまま（北へ m メートル）
    offset: Math.hypot(original[0] - x, original[1] - (y - northPx / mapPx * map.clientWidth)),
    // 画面の外に在るあいだは、いちばん上かを読めない。setup で、出たらすぐ画面へ入れている
    isOnScreen: w.top >= 0 && w.bottom <= innerHeight, top: document.elementFromPoint(x, y) === point, border: document.getElementById("borderLine").textContent };
};
const WIDE_PX = 1080, SMALL_PX = 480;   // 地図に映す広さ（縮尺の画素）
for (const [m, width, mapPx] of [[40, 1280, WIDE_PX], [9, 1280, WIDE_PX], [40, 390, SMALL_PX], [9, 390, SMALL_PX]])
  addFakeCase(`境目が ${m}m と近くても、点と番号がどちらも見える（幅 ${width}）`, readNumbers, async (page, drawn) => {
    const verifyNumbers = (r) => {
      must(/境目が/.test(r.border), `境目が無い（この検査が何も見ていない）: ${r.border}`);
      must(r.overlapping.length === 1 + MONUMENTS.length, `境目と碑 3 つの番号がそろっていない（この検査が何も見ていない）: ${r.overlapping.length}`);
      must(r.overlapping.every((n) => n >= 0) && r.top, `番号と点が重なる: ${r.overlapping.map((n) => n.toFixed(1))}`);
      must(r.textOverlap >= -4,   // 白い縁（2px ずつ）どうしが触れるまでは、字は隠れない
         `ずらした番号が、ほかの番号に重なる: ${r.textOverlap}`);
      must(!r.outside && r.offset <= 1.5, `番号が地図の外か、線の元が境目の場所でない: ${JSON.stringify(r)}`);
    };
    const r = await drawn.wait("点と番号", (now) => now.isOnScreen && now.top, { isAllowed: sameOnceShown((now) => verifyNumbers({ ...now, top: now.top || !now.isOnScreen })) });
    verifyNumbers(r);
    return `すき間 ${Math.min(...r.overlapping).toFixed(1)}px`;
  }, { width, height: 700, given: { northPx: m / metersPerPixel(here.lat, 16), mapPx }, monuments: MONUMENTS, land: { northSide: { from: m, landform: LANDFORM.terrace } }, setup: async (page) => {
    // 小さい地図を、描かれる前に画面へ入れる。上の節があとから伸びても、入れ直す
    await page.addInitScript(() => new MutationObserver(() => document.querySelector(".near__here")?.parentElement.scrollIntoView({ block: "center", behavior: "instant" })).observe(document, { childList: true, subtree: true }));
  } });

addFakeCase("スマホを横にしても、戻しても、番号の地図はつぶれず、番号が重ならない。幅が少し替わるだけなら、地図を作り直さない", () => null, async (page) => {
  const look = async (width, height, isSmall) => {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((ratio) => { const map = document.getElementById("nearMap"); return Math.abs(map.clientWidth / map.clientHeight - ratio) < .05; }, isSmall ? 4 / 3 : 12 / 5);
    const r = await page.evaluate(() => {
      const map = document.getElementById("nearMap"), boxes = [...map.querySelectorAll(".near__no")].map((e) => e.getBoundingClientRect()), w = map.getBoundingClientRect();
      return { count: boxes.length, overlap: Math.min(...boxes.flatMap((a, i) => boxes.slice(0, i).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.width))),
        outside: boxes.filter((b) => b.left < w.left || b.right > w.right || b.top < w.top || b.bottom > w.bottom).length, listed: document.querySelectorAll("#nearItems .near__no").length, maps: map.querySelectorAll("konjaku-map").length };
    });
    must(r.count === 1 + MONUMENTS.length && r.listed === MONUMENTS.length && r.maps === 1, `番号か地図の数が違う（幅 ${width}）: ${JSON.stringify(r)}`);
    must(r.overlap >= -4 && !r.outside, `番号が重なるか、地図の外に出た（幅 ${width}）: ${JSON.stringify(r)}`);
  };
  await look(390, 844, true);
  const first = await page.evaluateHandle(() => document.querySelector("#nearMap konjaku-map"));
  await look(360, 844, true);
  must(await first.evaluate((map) => map.isConnected), "形が同じなのに、地図を作り直した");
  await look(844, 390, false); await look(390, 844, true);
}, { width: 390, height: 844, monuments: MONUMENTS, land: { northSide: { from: 9, landform: LANDFORM.terrace } } });

addCase("小さい地図の番号が、碑の場所に重なり、断りは畳まない", async (page) => {
  await actual(page);
  const r = await page.evaluate(async ({ lat, lon }) => {
    const { monuments: { value: items } } = await KonjakuFindNearby.createFindNearbyMonuments({ readMonuments: KonjakuMonument.createMonuments({ readOutside: Konjaku.readOutside }).readAll })({ lon, lat });
    const map = document.getElementById("nearMap"), w = map.getBoundingClientRect();
    const inside = (e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const oneTile = map.clientWidth / 1080 * 256;
    const point = inside(map.querySelector(".near__here"));
    const T = (o, a) => { const t = Konjaku.tileOf({ lon: o, lat: a }, 16); return [t.x + t.px / 256, t.y + t.py / 256]; };
    const here = T(lon, lat), rowList = [...document.querySelectorAll("#nearItems .near__item")];
    return { offset: items.map((it) => {
      const li = rowList.find((e) => e.querySelector(".near__name").textContent.startsWith(it.subject.name)), number = li?.querySelector(".near__no")?.textContent;
      const mark = [...map.querySelectorAll(".near__no")].find((e) => e.textContent === number);
      if (!mark) return 999;
      const p = T(it.point.lon, it.point.lat), q = inside(mark);
      return Math.max(Math.abs(q[0] - point[0] - (p[0] - here[0]) * oneTile), Math.abs(q[1] - point[1] - (p[1] - here[1]) * oneTile));
    }), outside: [...map.querySelectorAll(".near__no, .near__here")].filter((e) => { const [x, y] = inside(e); return x < w.left || x > w.right || y < w.top || y > w.bottom; }).length,
    note: document.getElementById("monLead").checkVisibility() && document.getElementById("monLead").textContent,
    // ベクトルの下地は届かないので、画像の下地。1 枚ずつ、自分の場所に在るか
    misplaced: [...map.querySelectorAll('[data-layer="pale"] img')].map((img) => { const b = img.getBoundingClientRect(), scale = b.width / 256; return Math.max(Math.abs(b.x - w.x - map.clientLeft - parseFloat(img.style.left) * scale), Math.abs(b.y - w.y - map.clientTop - parseFloat(img.style.top) * scale)); }),
    credit: map.querySelector(".frame__cite")?.textContent };
  }, here);
  must(r.misplaced.length > 1 && r.misplaced.every((n) => n <= 2), `下地の画像が、自分の場所に無い: ${r.misplaced}`);
  must(r.offset.length === 3 && r.offset.every((n) => n <= 2), `番号が碑の場所からずれている: ${r.offset}`);
  must(!r.outside, `地図の外に印がある: ${JSON.stringify(r)}`);
  must(/被災したとは限りません/.test(r.note), `断りが見えない: ${r.note}`);
  must(/国土地理院/.test(r.credit), "地図の出典が無い");
  return `碑 ${r.offset.length} つ・いちばん大きいずれ ${Math.max(...r.offset).toFixed(1)}px`;
}, { width: 1280, height: 800 });

// 街の立体。青い画素の数で、水面が足元に描かれたかを見る。下地の水と、色は近くても、しまえば減る
const readTown = () => {
  const view = document.querySelector("konjaku-town-view"), canvas = view?.querySelector("canvas"), textOf = (id) => { const e = document.getElementById(id); return e.checkVisibility() ? e.innerText.trim() : ""; };
  let blue = 0;
  if (canvas) {
    view.turn(0);
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"); copy.drawImage(canvas, 0, 0);
    const { data } = copy.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] > data[i] * 2 && data[i + 2] > 100) blue++;
  }
  return { hasPicture: !!canvas, blue, hasMap: document.getElementById("nearMap").checkVisibility(), lead: textOf("nearLead"), jump: textOf("jumpNear"), frame: textOf("townFrame"), onPc: textOf("townOnPc"), notes: textOf("townNotes"), credit: textOf("townFrom"), retry: textOf("townRetry"), isFocused: !!view && document.activeElement === view };
};
addFakeCase("街の立体は、押してから読み、番号の地図と入れ替わる。水面を出し入れでき、読めなければもう一度、描けなくなれば番号の地図に戻る", () => null, async (page, _drawn, replies) => {
  const before = await page.evaluate(readTown), asked = () => replies.countAsked("town.readWithin");
  must(asked() === 0 && !before.hasPicture && before.hasMap && before.frame === "街を立体で見る", `押す前から読んだか、番号の地図が無い: ${JSON.stringify(before)}`);
  const isSame = (now) => now.hasMap && now.lead === before.lead && now.jump === before.jump;
  must(/^いちばん近い碑は/.test(before.lead) && /いちばん近い碑/.test(before.jump), `最初の 1 文が違う: ${JSON.stringify(before)}`);
  replies.failOnce("town.readWithin", "timeout");
  await page.getByRole("button", { name: "街を立体で見る" }).click(); await replies.waitForEnd();
  const failed = await page.evaluate(readTown);
  must(!failed.hasPicture && isSame(failed) && /街の建物を、うまく読み込めませんでした/.test(failed.frame), `読めなかったと言わない: ${JSON.stringify(failed)}`);
  await page.locator("#townOpen").click(); await replies.waitForEnd();
  const shown = await page.evaluate(readTown);
  must(asked() === 2 && shown.hasPicture && shown.isFocused && shown.frame === "ここ" && !shown.retry && shown.blue > 5000, `街か水面が出ていない: ${JSON.stringify(shown)}`);
  must(!shown.hasMap && shown.lead === "いまの街の足元に、明治期の水面" && shown.jump.includes(shown.lead), `地図か 1 文が、入れ替わっていない: ${JSON.stringify(shown)}`);
  must(/昔の建物ではありません/.test(shown.notes) && /偽物町の資料（偽物省）.*明治期の低湿地/.test(shown.credit), `断りか出典が無い: ${JSON.stringify(shown)}`);
  await page.getByRole("button", { name: "明治期の水面" }).click();
  const dry = await page.evaluate(readTown);
  must(dry.blue < shown.blue / 10, `しまった水面が残る: ${shown.blue} → ${dry.blue}`);
  await page.evaluate(() => document.querySelector("konjaku-town-view").dispatchEvent(new CustomEvent("fail"))); await replies.waitForEnd();
  const lost = await page.evaluate(readTown);
  must(!lost.hasPicture && isSame(lost) && /立体を出せません/.test(lost.frame) && !lost.notes && !lost.credit, `描けなくなったのに、番号の地図に戻らない: ${JSON.stringify(lost)}`);
  return `青い画素 ${shown.blue} → ${dry.blue}`;
}, { width: 1280, height: 800, land: { town: 30 }, monuments: MONUMENTS });
addFakeCase("狭い幅では、街の建物が在る所で、パソコンなら見られるとだけ言う。建物は読まない", () => null, async (page, _drawn, replies) => {
  const seen = await page.evaluate(readTown);
  must(replies.countAsked("town.findAt") === 1 && replies.countAsked("town.readWithin") === 0 && !seen.frame && seen.onPc === "パソコンなら、街を立体で見られます", `建物を読んだか、1 行が無い: ${JSON.stringify(seen)}`);
  return seen.onPc;
}, { land: { town: 30 } });

for (const [name, state, emerges] of [["読めない", 503, false], ["読めない（住所が変わって 404 の）", 404, false], ["読めた", 200, true]])
  addCase(`地盤と揺れを${name}とき、値の断りと出典は${emerges ? "出す" : "出さない"}`, async (page) => {
    await page.waitForFunction(() => document.querySelectorAll("#ground .why__item").length > 0);
    const r = await page.evaluate(() => ({ note: document.getElementById("groundNote").checkVisibility(), credit: document.getElementById("groundFrom").checkVisibility(),
      text: document.getElementById("ground").innerText, failed: "揺れの見込みのデータを、うまく読み込めませんでした" }));
    must(r.note === emerges && r.credit === emerges, `断りか出典の出方が違う: ${JSON.stringify(r)}`);
    must(r.text.includes(r.failed) === !emerges, `読めなかったかどうかが違う: ${r.text}`);
    return emerges ? "値と断り" : "読めなかったとだけ言う";
  }, { setup: (page) => page.route((u) => /j-shis/.test(u.hostname), (r) => r.fulfill({ status: state, headers: openUp, contentType: "application/json",
    body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: null, properties: /sstrct/.test(r.request().url())
      ? { JNAME: "埋立地", ARV: "2.05", AVS: "180.3" } : { T30_I45_PS: "0.9", T30_I50_PS: "0.5", T30_I55_PS: "0.2", T30_I60_PS: "0.05" } }] }) })) });

// 昔の節の、最初の 1 文と断り。在ると分かったものだけを言う。明治期の地図と、昔の写真を、別々に落として組み合わせる。
//   字の組み合わせは、字の検査が全部見る。ここは、落ちたわけと数が、画面まで届くことだけを見る。土地は作り物
{
  const UNREAD = { error: "timeout" };
  // [明治期の地図, 土地に書く値, 写真, 土地に書く値, 言う年代の数, 読めなかったと言う]
  for (const [light, landCover, photoItem, photos, count, failedCount] of [
    ["読めた", ALL_READ.landCover, "2 年代だけ読めない", { 1945: UNREAD, 1974: UNREAD, rest: "ok" }, 5, true],
    ["無い", "absent", "2 年代だけ無い", { 1945: "absent", 1974: "absent", rest: "ok" }, 5, false],
    ["読めない", UNREAD, "全部在る", "ok", 7, false],
    ["無い", "absent", "全部無い", "absent", 0, false],
  ]) CASES.push(withFakeLand({ places: [createPlace("読み物の土地", HERE, { ...ALL_READ, landCover, photos })] }, {
    name: `読み物の形: 昔の節の字（明治期の地図は${light}・写真は${photoItem}）`, path: `/deep?ll=${HERE}`, origin: NEXT_BASE, viewport: { width: 390, height: 844 },
    async check(page, _requests, replies) {
      await actual(page); await replies.waitForEnd();
      const r = await page.evaluate(() => ({ ...Object.fromEntries(["timeLead", "timeMiss", "photoMiss"].map((id) => [id, document.getElementById(id).textContent])),
        selectable: [...document.querySelectorAll("button.photo__era")].length }));
      must(r.timeLead === (light === "読めた" ? "水面だった所の、明治期から今まで" : count ? "空中写真で見る、昔から今まで" : ""), `最初の 1 文が違う: ${r.timeLead}`);
      must(r.photoMiss === (failedCount ? "ほかの 2 年代は、うまく読み込めませんでした" : count ? "" : "この場所には、昔の空中写真が残っていません"), `無いことか、読めなかったことの言い方が違う: ${r.photoMiss}`);
      must(r.timeMiss === { "読めた": "", "無い": "このあたりは、明治期の地図の範囲の外です", "読めない": "明治期の地図を、うまく読み込めませんでした" }[light], `明治期の絵が無いわけが違う: ${r.timeMiss}`);
      must(r.selectable === count + (light === "読めた" ? 1 : 0), `選べる年代が、在る数と合わない: ${r.selectable}`);
      return JSON.stringify(r);
    } }));
}
