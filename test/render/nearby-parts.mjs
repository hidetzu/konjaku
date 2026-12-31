// 実描画 — 「近く」と、写真の年代に入る公式の記録。部品だけを、地図も外の通信も無しで開く。
//
// 碑と記録は配っているデータを、いまの計算で引く。境目は地理院のタイルが要るので、
//   verify.js の border が返す形をここで渡す。
import { NEXT_BASE } from "./lib.mjs";

const must = (c, m) => { if (!c) throw new Error(m); };
const 道 = "/__nearby-parts";
const JS = ["geo", "static-json", "monument", "answer", "near", "era-record", "nearby-words",
  "components/near-list/near-list", "components/era-record/era-record"];
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./theme.css">
<link rel="stylesheet" href="./components/near-list/near-list.css"><link rel="stylesheet" href="./components/era-record/era-record.css">
<style>body{margin:0;padding:12px;background:var(--surface);font-family:sans-serif}</style>
<div id="near"></div><div id="record"></div>
${JS.map((f) => `<script src="./${f}.js"></script>`).join("")}
<script>
  const 境目 = { ok: true, state: "ok", value: "水部", from: "旧水部", m: 50, 方角: 3, 点: [139.8, 35.6716], evidence: { tiles: 9, absent: 0, unread: 0 } };
  const 押した = [];
  const 列 = createNearList(near, { onSelect: (id) => { 押した.push(id); 近く出す(最後, id); }, onRetry: () => 押した.push("retry") });
  const 欄 = createEraRecord(record, { onRetry: () => 押した.push("retry") });
  let 最後;
  // 境目が「遠い」の返事には、本物と同じく、読んだ広さ（500m より先まで）を持たせる。無いと「分からない」になる
  const 近く出す = (r, id) => { if (r.border?.why === "遠い") r.border.evidence.readableMeters = 600; 最後 = r; 列.update(KonjakuNearbyWords.近く(KonjakuNear.見分ける(r)), id); };
  const 深川 = async () => KonjakuNear.碑を引く(await KonjakuMonument.束を読む(KonjakuStatic.取る), 139.7996, 35.6719);
  const 記録出す = async (lon, lat, label, got) => 欄.update(KonjakuNearbyWords.記録(KonjakuEraRecord.選ぶ(
    got === undefined ? await KonjakuStatic.取る("./data/area-record.json") : got, lon, lat, { label })));
</script></html>`;

export const CASES = [];
const 足す = (name, check, more = {}) => CASES.push({
  name: `「近く」と記録の部品: ${name}`, path: 道, origin: NEXT_BASE, viewport: { width: 390, height: 844 }, ...more,
  async setup(page) {
    await page.route(NEXT_BASE + 道, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }));
    await more.setup?.(page);
  },
  async check(page, reqs) {
    const 字 = await check(page);
    const 外 = reqs.filter((u) => /^https?:/.test(u) && !u.startsWith(NEXT_BASE));
    must(!外.length, `部品が外へ出ている: ${外[0]}`);
    return 字;
  },
});
const 両方 = (page) => page.evaluate(async () => {
  近く出す({ monument: await 深川(), border: 境目 }, "border");
  await 記録出す(139.7967, 35.6553, "1945–50");
});

足す("碑と境目を近い順に出し、断りが記録より先に読まれる", async (page) => {
  await 両方(page);
  const r = await page.evaluate(() => ({
    名: [...near.querySelectorAll(".near-list__name")].map((e) => e.textContent),
    近: near.innerText, 記: record.innerText,
    断り: document.getElementById(record.firstChild.getAttribute("aria-describedby"))?.textContent,
    題: document.getElementById(record.firstChild.getAttribute("aria-labelledby"))?.textContent,
  }));
  must(r.名.join() === "復興記念碑,旧水部と水部の境目です,地蔵菩薩大慈大悲碑,波除碑", `並びが違う: ${r.名}`);
  must(r.近.startsWith("碑があっても、この場所が被災したとは限りません。"), `一覧の前の字が違う: ${r.近.slice(0, 60)}`);
  must(r.近.indexOf("500m以内の碑を、近い順に 3 つまで") > r.近.indexOf("波除碑"), "探した範囲を、一覧の下で言っていない");
  must(r.記.startsWith("この地点の記録ではありません"), `断りが先頭に無い: ${r.記.slice(0, 40)}`);
  must(r.断り?.startsWith("この地点の記録ではありません") && r.題 === "1945–50 年ごろの、東京港一帯の公式の記録", "欄の名前か説明が結ばれていない");
  must(r.記.includes("豊洲石炭ふ頭の一部が完成し、操業開始"), "年代の記録が出ていない");
  return `${r.名.length} 行・記録は断りから`;
});

足す("キーボードで選べ、選んだことが色のほかでも分かり、読み直しても居場所を失わない", async (page) => {
  await 両方(page);
  await page.evaluate(() => 近く出す(最後, null));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const r = await page.evaluate(() => {
    const 選 = near.querySelector('[aria-pressed="true"]'), 他 = near.querySelector('[aria-pressed="false"]');
    return { 押した, 居る: document.activeElement === 選, 数: near.querySelectorAll('[aria-pressed="true"]').length,
      枠: [getComputedStyle(選).borderTopWidth, getComputedStyle(他).borderTopWidth],
      輪郭: getComputedStyle(document.activeElement).outlineStyle };
  });
  must(r.押した.join() === "border" && r.数 === 1, `選んだものが違う: ${JSON.stringify(r)}`);
  must(r.居る, "描き直したあと、選んだ行にフォーカスが無い");
  must(r.枠[0] !== r.枠[1], "選んだ行が色でしか分からない");
  must(r.輪郭 !== "none", "フォーカスの輪郭が無い");
  return `Enter で ${r.押した}・枠 ${r.枠.join(" / ")}`;
});

足す("読めないときは「無い」と言わず、押せば調べ直しを頼む", async (page) => {
  await page.evaluate(async () => {
    近く出す({ monument: null, border: null });
    await 記録出す(139.7967, 35.6553, "1945–50", { state: "unreachable" });
  });
  const 字 = await page.evaluate(() => near.innerText + record.innerText);
  must(!字.includes("ありません"), `読めないのに「無い」と言う: ${字}`);
  must(字.includes("災害の碑を、うまく読み込めませんでした") && 字.includes("土地の境目を、うまく読み込めませんでした") && 字.split("うまく読み込めませんでした").length === 4, `読めなかったと言わない: ${字}`);
  for (const b of await page.getByRole("button", { name: "もう一度調べる" }).all()) await b.click();
  must(await page.evaluate(() => 押した.join()) === "retry,retry", "調べ直しを頼めない");
  // 押した口が消えても、フォーカスは器の中に残る
  const 残る = await page.evaluate(() => {
    near.querySelector("button").focus(); 近く出す({});
    return near.contains(document.activeElement);
  });
  must(残る, "調べ直しを押したあと、フォーカスが外へ飛ぶ");
  return "2 つとも、分かっていないと言う";
});

足す("碑が無く、境目が分からないときは、碑の 1 文と出典だけになり、前の場所の字も「無い」も出さない", async (page) => {
  await 両方(page);
  const r = await page.evaluate(() => {
    const before = near.innerText, answer = { monument: { state: "ok", items: [] }, border: { ok: false, state: "absent", why: "足元が無い", evidence: { tiles: 0, absent: 9, unread: 0 } } };
    近く出す(answer);
    return { before, headline: KonjakuNearbyWords.合わせる(KonjakuNear.見分ける(answer), { state: "absent" })?.頭, list: near.innerText.trim(), buttons: near.querySelectorAll("button").length };
  });
  must(r.before.includes("復興記念碑"), "前の場所の字が出ていない（この検査が何も見ていない）");
  must(r.headline === "500m以内に、この資料の碑はありません", `答えの段の字が違う: ${r.headline}`);
  must(r.list === "出典 国土地理院「自然災害伝承碑」" && !r.buttons, `一覧に、出典のほかのものが在る: ${JSON.stringify(r)}`);
  return `${r.headline}・${r.list}`;
});

足す("出すものが無いときは、前の場所の字を残さない", async (page) => {
  await 両方(page);
  const 前 = await page.evaluate(() => record.childElementCount);
  const 後 = await page.evaluate(async () => { await 記録出す(136.6625, 36.5641, "1945–50"); return record.childNodes.length; });
  must(前 === 1 && 後 === 0, `前 ${前}・範囲の外 ${後}`);
  // 記録が無い年代と、碑も境目も無い場所。どちらも器を空にする。
  const 残り = await page.evaluate(async () => {
    await 記録出す(139.7967, 35.6553, "1945–50"); const 在 = record.childElementCount;
    await 記録出す(139.7967, 35.6553, "1979–83"); const 前 = near.childElementCount;
    近く出す({ monument: { state: "ok", items: [] }, border: { ok: false, state: "absent", why: "遠い", evidence: { tiles: 9, absent: 0, unread: 0 } } });
    return { 在, 記録: record.childNodes.length, 前, 近く: near.childNodes.length };
  });
  must(残り.在 === 1 && 残り.記録 === 0 && 残り.前 === 1 && 残り.近く === 0, JSON.stringify(残り));
  return "範囲の外・記録が無い年代・碑も境目も無い場所";
});

足す("出典の字を HTML として読まない", async (page) => {
  const n = await page.evaluate(async () => {
    const 悪 = '<img src=x onerror="window.__pwned=1">';
    const m = await 深川();
    m.items[0].name = m.items[0].disasterName = 悪;
    近く出す({ monument: m, border: { ...境目, value: 悪 } });
    const got = await KonjakuStatic.取る("./data/area-record.json");
    got.data.areas[0].records[4].text = got.data.areas[0].label = 悪;
    await 記録出す(139.7967, 35.6553, "1945–50", got);
    return { 絵: document.querySelectorAll("img").length, 字: document.body.innerText.split("<img").length - 1 };
  });
  must(n.絵 === 0 && n.字 >= 4, `HTML として読まれている: ${JSON.stringify(n)}`);
  return `字のまま ${n.字} か所`;
});

// 幅 320 と、字 200%（根の字 16 → 32px）。段は rem なので、根を変えると全部が追いてくる。
for (const [名, width, 根] of [["幅 320", 320, 16], ["幅 320・字 200%", 320, 32], ["幅 390・字 200%", 390, 32]])
  足す(`${名}で切れず、押せるものが 44×44 を割らない`, async (page) => {
    await page.evaluate((n) => { document.documentElement.style.fontSize = `${n}px`; }, 根);
    const 測る = () => page.evaluate(() => {
      const 全 = [...document.querySelectorAll("#near *, #record *")];
      return {
        横: document.documentElement.scrollWidth - innerWidth,
        切れ: 全.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.className),
        外: 全.filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.className),
        小: [...document.querySelectorAll("button, a")].map((e) => e.getBoundingClientRect())
          .filter((b) => b.width < 44 || b.height < 44).map((b) => `${b.width}×${b.height}`),
        押せる: document.querySelectorAll("button, a").length,
      };
    });
    await 両方(page);
    const a = await 測る();
    await page.evaluate(async () => { 近く出す({ monument: null, border: null }); await 記録出す(139.7967, 35.6553, "1945–50", null); });
    const b = await 測る();
    for (const r of [a, b]) must(r.横 <= 0 && !r.切れ.length && !r.外.length && !r.小.length, JSON.stringify(r));
    must(a.押せる === 5 && b.押せる === 2, `押せるものの数が違う: ${a.押せる} / ${b.押せる}`);
    return `押せるもの ${a.押せる} + ${b.押せる} とも 44×44 以上`;
  }, { viewport: { width, height: 700 } });
