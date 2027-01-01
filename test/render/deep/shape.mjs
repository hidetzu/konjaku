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
const isPhoto = /\/xyz\/(fake-photo-\d+|seamlessphoto)\//;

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
const actual = (page) => page.waitForFunction(() => document.querySelector("#photoThen .frame__win")
  && !document.getElementById("nearFrom").hidden && !document.getElementById("readSec").hidden, null, { timeout: 20000 });

const readEras = () => {
  const e = document.getElementById("photoEras"), last = e?.lastElementChild;
  if (!last) return { isBlank: true };   // 返事が届くまでは、ボタンが無い
  return { overflow: e.scrollWidth - e.clientWidth, faint: getComputedStyle(e).maskImage !== "none",
    smallOnes: [...e.children].filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).length,
    x: document.documentElement.scrollWidth - innerWidth, last: last.innerText, space: e.getBoundingClientRect().right - last.getBoundingClientRect().right,
    year: document.querySelector("#photoThen .frame__y").textContent,
    selected: [...document.querySelectorAll('.photo__era[aria-pressed="true"]')].map((b) => b.textContent).join(),
    image: [...document.querySelectorAll("#photoThen img")].some((i) => i.naturalWidth > 0) };
};
const verifyEras = (r) => {
  must(r.overflow > 0 && r.faint, `続きがあると分からない: ${JSON.stringify(r)}`);
  must(!r.smallOnes && r.x <= 0, `44 を割るか、横にあふれている: ${JSON.stringify(r)}`);
  must(r.last === "現在", "端が「現在」でない");
};
const verifyEnd = ({ space }) => must(space >= 32 - 1, `端の「現在」が薄いまま: 右の空き ${space}px`);
for (const width of [390, 320])
  addFakeCase(`幅 ${width} で、年代の並びに続きがあると分かり、端の「現在」まで選べる`, readEras, async (page, drawn, replies) => {
    const items = page.locator("#photoEras"), now = page.locator(".photo__era").last();
    verifyEras(await page.evaluate(readEras));
    // 絵は、届くまで無くてよい。選んだ年代と枠の年は、いつも同じ
    const verifyDrawn = (seen, isRightYear) => { verifyEras(seen); must(seen.year === seen.selected && isRightYear(seen.year), `選んだ年代と枠の年が合わない: ${JSON.stringify(seen)}`); };
    await drawn.check("年代の並び", sameOnceShown((seen) => verifyDrawn(seen, (year) => year === "明治期")));
    const requested = [];
    page.on("request", (q) => { const m = isPhoto.exec(q.url()); if (m) requested.push(m[1]); });
    // 指で端まで送る。端では、薄くならない所に全部が入る
    await items.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    verifyEnd(await page.evaluate(readEras));
    await now.click(); await replies.waitForEnd();
    const goYear = createForward();
    await drawn.wait("選んだ年代と絵", (after) => after.year === "現在" && after.selected === "現在" && after.image, { isAllowed: sameAsEnd((seen) => { verifyDrawn(seen, (year) => year === "明治期" || year === "現在"); goYear(seen.year === "現在" ? 1 : 0, seen.year); verifyEnd(seen); }) });
    must(requested.length && requested.every((x) => x === "seamlessphoto"), `選んでいない年代の絵まで読んでいる: ${[...new Set(requested)]}`);
    return `現在を選ぶと ${requested.length} 枚だけ読む`;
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

addCase("絵が届かないときも、いつの絵かは残り、出典は外れる", async (page) => {
  await actual(page); await page.waitForTimeout(500);
  await page.locator(".photo__era").last().click();
  await page.waitForFunction(() => document.querySelector("#photoThen .frame__miss"));
  const r = await page.locator("#photoThen .frame__win").evaluate((e) => ({ year: e.querySelector(".frame__y")?.textContent, credit: !!e.querySelector(".frame__cite") }));
  must(r.year === "現在" && !r.credit, `年か出典が違う: ${JSON.stringify(r)}`);
  return r.year;
}, { setup: (page) => page.route(/\/xyz\/seamlessphoto\//, (r) => r.abort()) });

// 地理院タイルの利用の条件: 出典の字と、一覧へのリンク。絵を敷いた枠の、どれにも要る。
for (const [width, scale, colorScheme] of [[390, 1, "light"], [390, 1, "dark"], [320, 2, "light"], [1280, 1, "light"]])
  addCase(`どの絵の出典からも、地理院タイル一覧を新しい窓で開ける（幅 ${width}${scale > 1 ? "・字 200%" : ""}${colorScheme === "dark" ? "・暗い画面" : ""}）`, async (page) => {
    await actual(page);
    const frames = await page.evaluate(() => [...document.querySelectorAll(".frame__win, .near__map")]
      .filter((e) => e.checkVisibility() && e.querySelector("img")).map((frame) => {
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
    must(frames.length === (width === 1280 ? 3 : 2), `絵を敷いた枠の数が違う（この検査が何も見ていない）: ${frames.length}`);
    for (const f of frames) must(f.hasLink && f.text === "出典 国土地理院" && f.href === "https://maps.gsi.go.jp/development/ichiran.html"
      && f.target === "_blank" && f.rel === "noopener" && f.isTapSize && f.isInside && f.isPressable && f.color !== f.back,
      `出典の一覧へ行けない: ${JSON.stringify(f)}`);
    return `${frames.length} 枚とも`;
  }, { width, setup: async (page) => {
    await page.emulateMedia({ colorScheme });
    if (scale > 1) await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  } });

// 年代を続けて押したとき、前の年代の返事が、いまの枠を書き替えない。枠は 1 つを使い回している。
for (const width of [390, 1280]) for (const reply of ["失敗", "成功"]) {
  let release = () => {};
  const inspectFrame = () => {
    const f = document.getElementById("photoThen"), w = f?.querySelector(".frame__win");
    if (!w) return { isBlank: true };
    return { year: f.querySelector(".frame__y").textContent, pressed: document.querySelector('.photo__era[aria-pressed="true"]')?.textContent, frame: f.className, image: [...f.querySelectorAll("img")].filter((i) => i.naturalWidth).length,
      point: getComputedStyle(w, "::after").content !== "none", note: !!f.querySelector(".frame__miss") };
  };
  addFakeCase(`幅 ${width} で、前に選んだ年代の写真の${reply}が遅れて届いても、いまの写真の見え方が変わらない`, inspectFrame, async (page, drawn) => {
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
    await drawn.check("押す前の枠", sameOnceShown(verifyYear("明治期")));
    await press("1974–78");
    // 前の年代の絵。画面の聞き手より後に付けるので、これが鳴ったときは、画面はもう動き終わっている
    await page.evaluate(() => { const late = document.querySelector("#photoThen img[data-point]"); window.lateReply = null;
      for (const end of ["load", "error"]) late.addEventListener(end, () => { window.lateReply = end; }); });
    await drawn.check("前の年代を押したあと", sameAsEnd(verifyYear("明治期", "1974–78")));
    await press("1961–69");
    const isRight = (now) => now.year === "1961–69" && now.point && !now.note && /frame--none/.test(now.frame) === (reply === "成功") && !now.image === (reply === "成功");
    const before = await waitUntil(inspect, isRight, { label: "選んだ年代の枠" });
    await drawn.check("年代を続けて押したあと", sameAsEnd(verifyYear("1974–78", "1961–69")));
    must(await page.evaluate(() => window.lateReply) === null, "前の年代の返事が、もう届いている（この検査が何も見ていない）");
    release();
    const arrived = await waitUntil(() => page.evaluate(() => window.lateReply), (reply) => reply !== null, { label: "前の年代の返事" });
    must(arrived === (reply === "失敗" ? "error" : "load"), `前の年代の返事が、書いたとおりに届いていない（この検査が何も見ていない）: ${arrived}`);
    const after = await inspect();
    const verifySame = (now) => must(JSON.stringify(before) === JSON.stringify(now), `遅れて届いた返事で、いまの枠が変わった: ${JSON.stringify(before)} → ${JSON.stringify(now)}`);
    verifySame(after);
    await drawn.check("遅れて届いたあと", sameAsEnd(verifySame));
    return `${after.year}・点あり`;
  }, { width, setup: async (page) => {
    // 写真が在るかは、もう分かっている。絵だけを止めて、放す
    const released = new Promise((done) => { release = done; });
    await page.route(/\/xyz\/fake-photo-1974\//, async (r) => { await released; return (reply === "失敗" ? r.abort() : r.fallback()).catch(() => {}); });
    // 前の写真の「届いた」で、まだ届いていない写真を、届いたことにしない。こちらは最後まで放さない
    if (reply === "成功") await page.route(/\/xyz\/fake-photo-1961\//, () => {});
  } });
}

addCase("土地の境目を読めないとき、黙らず、畳まずに言う", async (page) => {
  await actual(page);
  const r = await page.evaluate(() => { const e = document.getElementById("borderNote");
    return { text: e.textContent, isVisible: e.checkVisibility(), convention: KonjakuAnswer.BORDER.failed, items: document.getElementById("nearItems").innerText }; });
  must(r.isVisible && r.text === r.convention && /うまく読み込めませんでした$/.test(r.text), `読めなかったことを言っていない: ${JSON.stringify(r)}`);
  must(!/との境目/.test(r.items), `読めないのに、境目を並べている: ${r.items}`);
  return r.text;
}, { setup: (page) => {   // 答えの出る足元の 1 枚だけを読めて、まわりの 8 枚は読めない
  const [x, y] = tileNumber(here.lon, here.lat, 16);
  return page.route(/\/experimental_landformclassification1\/16\//, (r) => (r.request().url().includes(`/16/${x}/${y}.geojson`) ? r.fallback() : r.abort()));
} });

for (const [name, respondWith, text] of [["を読めない", (r) => r.abort(), "標高は、うまく読み込めませんでした"],
  ["の記録が無い", (r) => r.fulfill({ status: 404, headers: openUp, body: "" }), "この場所の標高は、記録されていません"]])
  addCase(`標高${name}とき、黙らず、畳まずに言う`, async (page) => {
    await actual(page);
    await page.waitForFunction(() => document.querySelector("#why .elev"), null, { timeout: 10000 })
      .catch(() => { throw new Error("標高のことを、何も言っていない"); });
    const r = await page.evaluate(() => { const e = document.querySelector("#why .elev");
      return { text: e.textContent.trim(), isVisible: e.checkVisibility(), insideFold: !!e.closest("details"), button: [...document.querySelectorAll("#why summary")].map((s) => s.textContent).join() }; });
    must(r.text === text && r.isVisible && !r.insideFold, `標高の言い方か、置き場所が違う: ${JSON.stringify(r)}`);
    must(!/標高/.test(r.button), `値が無いのに、標高を畳んだ見出しが在る: ${r.button}`);
    return r.text;
  }, { setup: (page) => page.route(/\/xyz\/dem[^/]*\//, respondWith) });

// 境目が近いとき。選んだ場所の点も、番号の字も、隠れない。碑も 3 つ、同じ小さい地図に入る
const MONUMENTS = [[35.672053, 139.797941], [35.672006, 139.799377], [35.671586, 139.792201]].map(([lat, lon], i) => (
  { id: `碑 ${i + 1}`, point: { lat, lon }, name: `作り物の碑 ${i + 1}`, disasterKind: "地震", disasterName: "作り物の地震", builtYear: 1930 }));
const readNumbers = (northPx) => {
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
    offset: Math.hypot(original[0] - x, original[1] - (y - northPx / 480 * map.clientWidth)),
    // 画面の外に在るあいだは、いちばん上かを読めない。setup で、出たらすぐ画面へ入れている
    isOnScreen: w.top >= 0 && w.bottom <= innerHeight, top: document.elementFromPoint(x, y) === point, name: document.querySelector("#nearItems .near__name").textContent };
};
for (const [m, width, fontScale] of [[40, 320, 1], [9, 320, 1], [9, 320, 2], [9, 1280, 1]])
  addFakeCase(`境目が ${m}m と近くても、点と番号がどちらも見える（幅 ${width}${fontScale > 1 ? "・字 200%" : ""}）`, readNumbers, async (page, drawn) => {
    const verifyNumbers = (r) => {
      must(/との境目$/.test(r.name), `いちばん近いのが境目でない（この検査が何も見ていない）: ${r.name}`);
      must(r.overlapping.length === 1 + MONUMENTS.length, `境目と碑 3 つの番号がそろっていない（この検査が何も見ていない）: ${r.overlapping.length}`);
      must(r.overlapping.every((n) => n >= 0) && r.top, `番号と点が重なる: ${r.overlapping.map((n) => n.toFixed(1))}`);
      must(r.textOverlap >= -4,   // 白い縁（2px ずつ）どうしが触れるまでは、字は隠れない
         `ずらした番号が、ほかの番号に重なる: ${r.textOverlap}`);
      must(!r.outside && r.offset <= 1.5, `番号が地図の外か、線の元が境目の場所でない: ${JSON.stringify(r)}`);
    };
    const r = await drawn.wait("点と番号", (now) => now.isOnScreen && now.top, { isAllowed: sameOnceShown((now) => verifyNumbers({ ...now, top: now.top || !now.isOnScreen })) });
    verifyNumbers(r);
    return `すき間 ${Math.min(...r.overlapping).toFixed(1)}px`;
  }, { width, height: 700, given: m / metersPerPixel(here.lat, 16), monuments: MONUMENTS, land: { northSide: { from: m, landform: LANDFORM.terrace } }, setup: async (page) => {
    // 小さい地図を、描かれる前に画面へ入れる。上の節があとから伸びても、入れ直す
    await page.addInitScript(() => new MutationObserver(() => document.querySelector(".near__here")?.parentElement.scrollIntoView({ block: "center", behavior: "instant" })).observe(document, { childList: true, subtree: true }));
    if (fontScale > 1) await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  } });

addCase("小さい地図の番号が、碑の場所に重なり、断りは畳まない", async (page) => {
  await actual(page);
  const r = await page.evaluate(async ({ lat, lon }) => {
    const { monuments: { value: items } } = await KonjakuFindNearby.createFindNearbyMonuments({ readMonuments: KonjakuMonument.createMonuments({ readOutside: Konjaku.readOutside }).readAll })({ lon, lat });
    const map = document.getElementById("nearMap"), w = map.getBoundingClientRect();
    const inside = (e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const image = map.querySelector("img"), oneTile = image.getBoundingClientRect().width;
    const point = inside(map.querySelector(".near__here"));
    const T = (o, a) => { const t = Konjaku.tileOf({ lon: o, lat: a }, 16); return [t.x + t.px / 256, t.y + t.py / 256]; };
    const here = T(lon, lat), rowList = [...document.querySelectorAll("#nearItems .near__item")];
    return { offset: items.map((it) => {
      const li = rowList.find((e) => e.querySelector(".near__name").textContent === it.subject.name), number = li?.querySelector(".near__no")?.textContent;
      const mark = [...map.querySelectorAll(".near__no")].find((e) => e.textContent === number);
      if (!mark) return 999;
      const p = T(it.point.lon, it.point.lat), q = inside(mark);
      return Math.max(Math.abs(q[0] - point[0] - (p[0] - here[0]) * oneTile), Math.abs(q[1] - point[1] - (p[1] - here[1]) * oneTile));
    }), outside: [...map.querySelectorAll(".near__no, .near__here")].filter((e) => { const [x, y] = inside(e); return x < w.left || x > w.right || y < w.top || y > w.bottom; }).length,
    note: document.getElementById("monLead").checkVisibility() && document.getElementById("monLead").textContent,
    far: !document.getElementById("farFold").hidden, credit: map.querySelector(".frame__cite")?.textContent };
  }, here);
  must(r.offset.length === 3 && r.offset.every((n) => n <= 2), `番号が碑の場所からずれている: ${r.offset}`);
  must(!r.outside && !r.far, `地図の外に印がある: ${JSON.stringify(r)}`);
  must(/被災したとは限りません/.test(r.note), `断りが見えない: ${r.note}`);
  must(/国土地理院/.test(r.credit), "地図の出典が無い");
  return `碑 ${r.offset.length} つ・いちばん大きいずれ ${Math.max(...r.offset).toFixed(1)}px`;
}, { width: 320, height: 640 });

for (const [name, state, emerges] of [["読めない", 503, false], ["読めない（住所が変わって 404 の）", 404, false], ["読めた", 200, true]])
  addCase(`地盤と揺れを${name}とき、値の断りと出典は${emerges ? "出す" : "出さない"}`, async (page) => {
    await page.waitForFunction(() => document.querySelectorAll("#ground .why__item").length > 0);
    const r = await page.evaluate(() => ({ note: document.getElementById("groundNote").checkVisibility(), credit: document.getElementById("groundFrom").checkVisibility(),
      text: document.getElementById("ground").innerText, failed: KonjakuAnswer.GROUND.failed.forecast }));
    must(r.note === emerges && r.credit === emerges, `断りか出典の出方が違う: ${JSON.stringify(r)}`);
    must(r.text.includes(r.failed) === !emerges, `読めなかったかどうかが違う: ${r.text}`);
    return emerges ? "値と断り" : "読めなかったとだけ言う";
  }, { setup: (page) => page.route((u) => /j-shis/.test(u.hostname), (r) => r.fulfill({ status: state, headers: openUp, contentType: "application/json",
    body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: null, properties: /sstrct/.test(r.request().url())
      ? { JNAME: "埋立地", ARV: "2.05", AVS: "180.3" } : { T30_I45_PS: "0.9", T30_I50_PS: "0.5", T30_I55_PS: "0.2", T30_I60_PS: "0.05" } }] }) })) });

// 写真の見出し。在ると分かったものだけを言う。明治期の地図と、昔の写真を、別々に落として組み合わせる。
//   [写真, 応答, 言う年代の数, 「残っていません」と言う, 読めなかったと言う]
{
  const isAbsent = (r) => r.fulfill({ status: 404, headers: openUp, body: "" }), drop = (r) => r.abort();
  const isEra = /\/xyz\/(ort[^/]*|gazo\d*)\//, pair = ["ort_USA10", "gazo1"];
  for (const [light, meiji] of [["読めた", null], ["無い", isAbsent], ["読めない", drop]])
    for (const [photoItem, response, count, assertStrongly, failedCount] of [
      ["全部在る", () => null, 7, false, false],
      ["2 年代だけ読めない", (id) => pair.includes(id) && drop, 5, false, true],
      ["2 年代だけ無い", (id) => pair.includes(id) && isAbsent, 5, false, false],
      ["2 年代は読めず、ほかは無い", (id) => pair.includes(id) ? drop : isAbsent, 0, false, true],
      ["全部無い", () => isAbsent, 0, true, false],
      ["全部読めない", () => drop, 0, false, true],
    ]) addCase(`写真の見出し（明治期の地図は${light}・写真は${photoItem}）`, async (page) => {
      await actual(page);
      const r = await page.evaluate(() => ({ text: document.getElementById("timeLead").textContent, reasonText: document.getElementById("timeMiss").textContent,
        selectable: [...document.querySelectorAll(".photo__era")].map((b) => b.textContent), meijiText: KonjakuAnswer.MEIJI_NONE }));
      must(r.text.includes("明治期の地図と、") === (!meiji && count > 0), `明治期の地図のことが違う: ${r.text}`);
      must((/(\d+) 年代の空中写真が残っています/.exec(r.text)?.[1] ?? "0") === String(count), `年代の数が違う: ${r.text}`);
      must(/昔の空中写真が残っていません/.test(r.text) === assertStrongly, `「残っていません」の言い方が違う: ${r.text}`);
      must(/うまく読み込めませんでした$/.test(r.text) === failedCount, `読めなかったことの言い方が違う: ${r.text}`);
      must(r.reasonText === (meiji ? `明治期: ${r.meijiText[meiji === isAbsent ? "absent" : "unreachable"]}` : ""), `明治期の絵が無いわけが違う: ${r.reasonText}`);
      // 選べる年代は、言った数と同じ（明治期と現在を足す）。現在だけなら、ボタンは無い
      const tileCount = count + 1 + (meiji ? 0 : 1);
      must(r.selectable.length === (tileCount > 1 ? tileCount : 0), `選べる年代が、言った数と合わない: ${r.selectable}`);
      return `「${r.text}」${r.reasonText && ` ／ 「${r.reasonText}」`}`;
    }, { setup: async (page) => {
      if (meiji) await page.route(/\/xyz\/swale\//, meiji);
      await page.route(isEra, (r) => { const f = response(isEra.exec(r.request().url())[1]); return f ? f(r) : r.fallback(); });
    } });
}
