// 実描画 — 読み物（/deep）の形。年代のボタン、小さい地図、畳むもの・畳まないもの。
//
// 外の資料は、すべてここで返す（国土地理院にも J-SHIS にも行かない）。
import { NEXT_BASE, must } from "./lib.mjs";
import { METERS_PER_DEGREE, metersPerPixel } from "../map-math.mjs";
import { 外を返す } from "./read-wide.mjs";

const ここ = { lat: 35.6717, lon: 139.7965 };   // 半径 5km に碑が 3 つあり、どれも小さい地図に入る
const 開ける = { "access-control-allow-origin": "*" };
const 写真か = /\/xyz\/(ort[^/]*|gazo\d*|seamlessphoto)\//;

export const CASES = [];
const 足す = (name, check, { width = 390, height = 844, setup } = {}) => CASES.push({
  name: `読み物の形: ${name}`, path: `/deep?ll=${ここ.lat},${ここ.lon}`, origin: NEXT_BASE, viewport: { width, height },
  async setup(page) { await 外を返す(page); await setup?.(page); },
  check,
});
const 出た = (page) => page.waitForFunction(() => document.querySelector("#photoThen .frame__win")
  && !document.getElementById("nearFrom").hidden && !document.getElementById("readSec").hidden, null, { timeout: 20000 });

for (const width of [390, 320])
  足す(`幅 ${width} で、年代の並びに続きがあると分かり、端の「現在」まで選べる`, async (page) => {
    await 出た(page);
    const 並び = page.locator("#photoEras"), 今 = page.locator(".photo__era").last();
    const r = await 並び.evaluate((e) => ({ 溢れ: e.scrollWidth - e.clientWidth, 薄い: getComputedStyle(e).maskImage !== "none",
      小さい: [...e.children].filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).length,
      横: document.documentElement.scrollWidth - innerWidth }));
    must(r.溢れ > 0 && r.薄い, `続きがあると分からない: ${JSON.stringify(r)}`);
    must(!r.小さい && r.横 <= 0, `44 を割るか、横にあふれている: ${JSON.stringify(r)}`);
    must(await 今.innerText() === "現在", "端が「現在」でない");
    const 頼んだ = [];
    page.on("request", (q) => { const m = 写真か.exec(q.url()); if (m) 頼んだ.push(m[1]); });
    // 指で端まで送る。端では、薄くならない所に全部が入る
    await 並び.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    const 端 = await 並び.evaluate((e) => e.getBoundingClientRect().right - e.lastElementChild.getBoundingClientRect().right);
    must(端 >= 32 - 1, `端の「現在」が薄いまま: 右の空き ${端}px`);
    await 今.click(); await page.waitForTimeout(500);
    const 後 = await page.evaluate(() => ({ 年: document.querySelector("#photoThen .frame__y").textContent,
      選んだ: [...document.querySelectorAll('.photo__era[aria-pressed="true"]')].map((b) => b.textContent).join(),
      絵: [...document.querySelectorAll("#photoThen img")].some((i) => i.naturalWidth > 0) }));
    must(後.年 === "現在" && 後.選んだ === "現在" && 後.絵, `選んだ年代と絵が合わない: ${JSON.stringify(後)}`);
    must(頼んだ.length && 頼んだ.every((x) => x === "seamlessphoto"), `選んでいない年代の絵まで読んでいる: ${[...new Set(頼んだ)]}`);
    return `現在を選ぶと ${頼んだ.length} 枚だけ読む`;
  }, { width });

足す("広い幅では、右がいつも「現在」で、選べる年代が 1 つならボタンを出さない", async (page) => {
  await 出た(page);
  const r = await page.evaluate(() => ({ 枠: [...document.querySelectorAll(".frame")].filter((e) => e.checkVisibility())
    .map((f) => f.querySelector(".frame__y").textContent), ボタン: [...document.querySelectorAll(".photo__era")].filter((e) => e.checkVisibility()).length }));
  must(r.枠.length === 2 && r.枠[1] === "現在" && r.枠[0] !== "現在", `並びが違う: ${r.枠}`);
  must(r.ボタン === 0, `押しても何も変わらないボタンが ${r.ボタン} 個ある`);
  return r.枠.join(" と ");
}, { width: 1280, setup: (page) => page.route(/\/xyz\/(swale|ort[^/]*|gazo[2-4])\//, (r) => r.fulfill({ status: 404, headers: 開ける, body: "" })) });

足す("絵が届かないときも、いつの絵かは残り、出典は外れる", async (page) => {
  await 出た(page); await page.waitForTimeout(500);
  await page.locator(".photo__era").last().click();
  await page.waitForFunction(() => document.querySelector("#photoThen .frame__miss"));
  const r = await page.locator("#photoThen .frame__win").evaluate((e) => ({ 年: e.querySelector(".frame__y")?.textContent, 出典: !!e.querySelector(".frame__cite") }));
  must(r.年 === "現在" && !r.出典, `年か出典が違う: ${JSON.stringify(r)}`);
  return r.年;
}, { setup: (page) => page.route(/\/xyz\/seamlessphoto\//, (r) => r.abort()) });

// 地理院タイルの利用の条件: 出典の字と、一覧へのリンク。絵を敷いた枠の、どれにも要る。
for (const [width, scale, colorScheme] of [[390, 1, "light"], [390, 1, "dark"], [320, 2, "light"], [1280, 1, "light"]])
  足す(`どの絵の出典からも、地理院タイル一覧を新しい窓で開ける（幅 ${width}${scale > 1 ? "・字 200%" : ""}${colorScheme === "dark" ? "・暗い画面" : ""}）`, async (page) => {
    await 出た(page);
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
for (const width of [390, 1280]) for (const 返事 of ["失敗", "成功"]) {
  const 待たせる = (ms) => new Promise((ok) => setTimeout(ok, ms));
  足す(`幅 ${width} で、前に選んだ年代の写真の${返事}が遅れて届いても、いまの写真の見え方が変わらない`, async (page) => {
    await 出た(page); await page.waitForTimeout(500);
    const 年 = (字) => page.locator(".photo__era", { hasText: 字 });
    let 届いた = 0;
    for (const e of ["requestfailed", "requestfinished"]) page.on(e, (q) => { if (/\/xyz\/gazo1\//.test(q.url())) 届いた++; });
    await 年("1974–78").click(); await page.waitForTimeout(150);
    await 年("1961–69").click(); await page.waitForTimeout(500);
    const 見る = () => page.evaluate(() => { const f = document.getElementById("photoThen"), w = f.querySelector(".frame__win");
      return { 年: f.querySelector(".frame__y").textContent, 枠: f.className, 絵: [...f.querySelectorAll("img")].filter((i) => i.naturalWidth).length,
        点: getComputedStyle(w, "::after").content !== "none", 断り: !!f.querySelector(".frame__miss") }; });
    const 前 = await 見る(), 先に = 届いた;
    must(!先に, "前の年代の返事が、もう届いている（この検査が何も見ていない）");
    await page.waitForTimeout(1800);
    const 後 = await 見る();
    must(届いた > 0, "前の年代の返事が届いていない（この検査が何も見ていない）");
    must(JSON.stringify(前) === JSON.stringify(後), `遅れて届いた返事で、いまの枠が変わった: ${JSON.stringify(前)} → ${JSON.stringify(後)}`);
    must(後.年 === "1961–69" && 後.点 && !後.断り && /frame--none/.test(後.枠) === (返事 === "成功"), `いまの枠が違う: ${JSON.stringify(後)}`);
    return `${後.年}・点あり`;
  }, { width, setup: async (page) => {
    // 写真を読めるかは fetch で確かめ、絵は <img> で読む。絵だけを遅らせる
    await page.route(/\/xyz\/gazo1\//, async (r) => { if (r.request().resourceType() !== "image") return r.fallback();
      await 待たせる(1500); return (返事 === "失敗" ? r.abort() : r.fallback()).catch(() => {}); });
    // 前の写真の「届いた」で、まだ届いていない写真を、届いたことにしない
    if (返事 === "成功") await page.route(/\/xyz\/ort_old10\//, async (r) => { if (r.request().resourceType() !== "image") return r.fallback();
      await 待たせる(6000); return r.abort().catch(() => {}); });
  } });
}

足す("土地の境目を読めないとき、黙らず、畳まずに言う", async (page) => {
  await 出た(page);
  const r = await page.evaluate(() => { const e = document.getElementById("borderNote");
    return { 字: e.textContent, 見える: e.checkVisibility(), 決まり: KonjakuAnswer.BORDER.読めない, 並び: document.getElementById("nearItems").innerText }; });
  must(r.見える && r.字 === r.決まり && /うまく読み込めませんでした$/.test(r.字), `読めなかったことを言っていない: ${JSON.stringify(r)}`);
  must(!/との境目/.test(r.並び), `読めないのに、境目を並べている: ${r.並び}`);
  return r.字;
}, { setup: (page) => page.addInitScript(() => { addEventListener("DOMContentLoaded", () => { Konjaku.border = async () => ({ ok: false, state: Konjaku.STATE.UNREACHABLE, value: null }); }); }) });

for (const [名, 返す, 字] of [["を読めない", (r) => r.abort(), "標高は、うまく読み込めませんでした"],
  ["の記録が無い", (r) => r.fulfill({ status: 404, headers: 開ける, body: "" }), "この場所の標高は、記録されていません"]])
  足す(`標高${名}とき、黙らず、畳まずに言う`, async (page) => {
    await 出た(page);
    await page.waitForFunction(() => document.querySelector("#why .elev"), null, { timeout: 10000 })
      .catch(() => { throw new Error("標高のことを、何も言っていない"); });
    const r = await page.evaluate(() => { const e = document.querySelector("#why .elev");
      return { 字: e.textContent.trim(), 見える: e.checkVisibility(), 畳んだ中: !!e.closest("details"), 口: [...document.querySelectorAll("#why summary")].map((s) => s.textContent).join() }; });
    must(r.字 === 字 && r.見える && !r.畳んだ中, `標高の言い方か、置き場所が違う: ${JSON.stringify(r)}`);
    must(!/標高/.test(r.口), `値が無いのに、標高を畳んだ見出しが在る: ${r.口}`);
    return r.字;
  }, { setup: (page) => page.route(/\/xyz\/dem[^/]*\//, 返す) });

// 境目が近いとき。選んだ場所の点も、番号の字も、隠れない。
for (const [m, width, 倍] of [[40, 320, 1], [9, 320, 1], [9, 320, 2], [9, 1280, 1]])
  足す(`境目が ${m}m と近くても、点と番号がどちらも見える（幅 ${width}${倍 > 1 ? "・字 200%" : ""}）`, async (page) => {
    await 出た(page);
    await page.locator("#nearMap").evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
    const r = await page.evaluate((northPx) => {
      const 地図 = document.getElementById("nearMap"), w = 地図.getBoundingClientRect(), 箱 = (e) => e.getBoundingClientRect();
      const 中 = (e) => { const b = 箱(e); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const 点 = 地図.querySelector(".near__here"), [x, y] = 中(点), 番 = [...地図.querySelectorAll(".near__no")];
      const 線 = 地図.querySelector(".near__lead"), 元 = [w.left + 地図.clientLeft + parseFloat(線?.style.left) / 100 * 地図.clientWidth, w.top + 地図.clientTop + parseFloat(線?.style.top) / 100 * 地図.clientHeight];
      return { 重なり: 番.map((e) => { const [a, b] = 中(e); return Math.hypot(a - x, b - y) - 箱(e).width / 2 - 箱(点).width / 2; }),
        外: 番.filter((e) => { const b = 箱(e); return b.left < w.left || b.right > w.right || b.top < w.top || b.bottom > w.bottom; }).length,
        字の重なり: Math.min(...番.slice(0, 地図.querySelectorAll(".near__lead").length).flatMap((e) => 番.filter((o) => o !== e).map((o) => { const [a, b] = 中(e), [c, d] = 中(o); return Math.hypot(a - c, b - d) - 箱(e).width; }))),
        // 線の元は、境目の場所のまま（北へ m メートル）
        ずれ: Math.hypot(元[0] - x, 元[1] - (y - northPx / 480 * 地図.clientWidth)),
        上: document.elementFromPoint(x, y) === 点, 名: document.querySelector("#nearItems .near__name").textContent };
    }, m / metersPerPixel(ここ.lat, 16));
    must(/との境目$/.test(r.名), `いちばん近いのが境目でない（この検査が何も見ていない）: ${r.名}`);
    must(r.重なり.every((n) => n >= 0) && r.上, `番号と点が重なる: ${r.重なり.map((n) => n.toFixed(1))}`);
    must(r.字の重なり >= -4,   // 白い縁（2px ずつ）どうしが触れるまでは、字は隠れない
       `ずらした番号が、ほかの番号に重なる: ${r.字の重なり}`);
    must(!r.外 && r.ずれ <= 1.5, `番号が地図の外か、線の元が境目の場所でない: ${JSON.stringify(r)}`);
    return `すき間 ${Math.min(...r.重なり).toFixed(1)}px`;
  }, { width, height: 700, setup: (page) => page.addInitScript(([m, northDegrees, 倍]) => { addEventListener("DOMContentLoaded", () => {
    if (倍 > 1) document.documentElement.style.fontSize = "200%";
    Konjaku.border = async ({ lon, lat }) => ({ ok: true, state: Konjaku.STATE.OK, value: "台地", from: "旧水部", m, 方角: "N", 点: { lon, lat: lat + northDegrees } });
  }); }, [m, m / METERS_PER_DEGREE, 倍]) });

足す("小さい地図の番号が、碑の場所に重なり、断りは畳まない", async (page) => {
  await 出た(page);
  const r = await page.evaluate(async ({ lat, lon }) => {
    const { items } = await KonjakuMonument.nearby({ lon, lat }, (p) => KonjakuStatic.取る(p).then((x) => x.data));
    const 地図 = document.getElementById("nearMap"), w = 地図.getBoundingClientRect();
    const 中 = (e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const 絵 = 地図.querySelector("img"), 一枚 = 絵.getBoundingClientRect().width;
    const 点 = 中(地図.querySelector(".near__here"));
    const T = (o, a) => { const t = Konjaku.tileOf({ lon: o, lat: a }, 16); return [t.x + t.px / 256, t.y + t.py / 256]; };
    const ここ = T(lon, lat), 行 = [...document.querySelectorAll("#nearItems .near__item")];
    return { ずれ: items.map((it) => {
      const li = 行.find((e) => e.querySelector(".near__name").textContent === it.name), 番 = li?.querySelector(".near__no")?.textContent;
      const 印 = [...地図.querySelectorAll(".near__no")].find((e) => e.textContent === 番);
      if (!印) return 999;
      const p = T(it.lon, it.lat), q = 中(印);
      return Math.max(Math.abs(q[0] - 点[0] - (p[0] - ここ[0]) * 一枚), Math.abs(q[1] - 点[1] - (p[1] - ここ[1]) * 一枚));
    }), 外: [...地図.querySelectorAll(".near__no, .near__here")].filter((e) => { const [x, y] = 中(e); return x < w.left || x > w.right || y < w.top || y > w.bottom; }).length,
    断り: document.getElementById("monLead").checkVisibility() && document.getElementById("monLead").textContent,
    遠い: !document.getElementById("farFold").hidden, 出典: 地図.querySelector(".frame__cite")?.textContent };
  }, ここ);
  must(r.ずれ.length === 3 && r.ずれ.every((n) => n <= 2), `番号が碑の場所からずれている: ${r.ずれ}`);
  must(!r.外 && !r.遠い, `地図の外に印がある: ${JSON.stringify(r)}`);
  must(/被災したとは限りません/.test(r.断り), `断りが見えない: ${r.断り}`);
  must(/国土地理院/.test(r.出典), "地図の出典が無い");
  return `碑 ${r.ずれ.length} つ・いちばん大きいずれ ${Math.max(...r.ずれ).toFixed(1)}px`;
}, { width: 320, height: 640 });

for (const [名, 状態, 出る] of [["読めない", 503, false], ["読めない（住所が変わって 404 の）", 404, false], ["読めた", 200, true]])
  足す(`地盤と揺れを${名}とき、値の断りと出典は${出る ? "出す" : "出さない"}`, async (page) => {
    await page.waitForFunction(() => document.querySelectorAll("#ground .why__item").length > 0);
    const r = await page.evaluate(() => ({ 断り: document.getElementById("groundNote").checkVisibility(), 出典: document.getElementById("groundFrom").checkVisibility(),
      字: document.getElementById("ground").innerText, 読めない: KonjakuAnswer.GROUND.読めない.見込み }));
    must(r.断り === 出る && r.出典 === 出る, `断りか出典の出方が違う: ${JSON.stringify(r)}`);
    must(r.字.includes(r.読めない) === !出る, `読めなかったかどうかが違う: ${r.字}`);
    return 出る ? "値と断り" : "読めなかったとだけ言う";
  }, { setup: (page) => page.route((u) => /j-shis/.test(u.hostname), (r) => r.fulfill({ status: 状態, headers: 開ける, contentType: "application/json",
    body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: null, properties: /sstrct/.test(r.request().url())
      ? { JNAME: "埋立地", ARV: "2.05", AVS: "180.3" } : { T30_I45_PS: "0.9", T30_I50_PS: "0.5", T30_I55_PS: "0.2", T30_I60_PS: "0.05" } }] }) })) });

// 写真の見出し。在ると分かったものだけを言う。明治期の地図と、昔の写真を、別々に落として組み合わせる。
//   [写真, 応答, 言う年代の数, 「残っていません」と言う, 読めなかったと言う]
{
  const 無い = (r) => r.fulfill({ status: 404, headers: 開ける, body: "" }), 落とす = (r) => r.abort();
  const 年代か = /\/xyz\/(ort[^/]*|gazo\d*)\//, 二つ = ["ort_USA10", "gazo1"];
  for (const [明, 明治期] of [["読めた", null], ["無い", 無い], ["読めない", 落とす]])
    for (const [写, 応答, 数, 言い切る, 読めず] of [
      ["全部在る", () => null, 7, false, false],
      ["2 年代だけ読めない", (id) => 二つ.includes(id) && 落とす, 5, false, true],
      ["2 年代だけ無い", (id) => 二つ.includes(id) && 無い, 5, false, false],
      ["2 年代は読めず、ほかは無い", (id) => 二つ.includes(id) ? 落とす : 無い, 0, false, true],
      ["全部無い", () => 無い, 0, true, false],
      ["全部読めない", () => 落とす, 0, false, true],
    ]) 足す(`写真の見出し（明治期の地図は${明}・写真は${写}）`, async (page) => {
      await 出た(page);
      const r = await page.evaluate(() => ({ 字: document.getElementById("timeLead").textContent, 訳: document.getElementById("timeMiss").textContent,
        選べる: [...document.querySelectorAll(".photo__era")].map((b) => b.textContent), 明治期の字: KonjakuAnswer.MEIJI_NONE }));
      must(r.字.includes("明治期の地図と、") === (!明治期 && 数 > 0), `明治期の地図のことが違う: ${r.字}`);
      must((/(\d+) 年代の空中写真が残っています/.exec(r.字)?.[1] ?? "0") === String(数), `年代の数が違う: ${r.字}`);
      must(/昔の空中写真が残っていません/.test(r.字) === 言い切る, `「残っていません」の言い方が違う: ${r.字}`);
      must(/うまく読み込めませんでした$/.test(r.字) === 読めず, `読めなかったことの言い方が違う: ${r.字}`);
      must(r.訳 === (明治期 ? `明治期: ${r.明治期の字[明治期 === 無い ? "absent" : "unreachable"]}` : ""), `明治期の絵が無いわけが違う: ${r.訳}`);
      // 選べる年代は、言った数と同じ（明治期と現在を足す）。現在だけなら、ボタンは無い
      const 枚 = 数 + 1 + (明治期 ? 0 : 1);
      must(r.選べる.length === (枚 > 1 ? 枚 : 0), `選べる年代が、言った数と合わない: ${r.選べる}`);
      return `「${r.字}」${r.訳 && ` ／ 「${r.訳}」`}`;
    }, { setup: async (page) => {
      if (明治期) await page.route(/\/xyz\/swale\//, 明治期);
      await page.route(年代か, (r) => { const f = 応答(年代か.exec(r.request().url())[1]); return f ? f(r) : r.fallback(); });
    } });
}
