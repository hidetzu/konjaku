// 実描画 — 散歩道の部品だけ。地図もネットも無しで開く。
//
// 画面へはまだつないでいない。だから、部品を 2 つ置いただけの試しのページを、ここで作って開く。
//   部品が外の宣言や外の CSS に頼っていれば、ここで落ちる。
import { readFileSync } from "node:fs";
import { NEXT_BASE, must } from "./lib.mjs";

const 頁 = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>散歩道の部品</title>
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="./theme.css"><link rel="stylesheet" href="./walk.css">
<style>body{margin:0;background:var(--bg)} #m{position:relative;height:420px;overflow:hidden}</style>
<div id="m"></div><div id="e"></div><div id="c"></div>
${["words", "swale", "border", "static-json", "verify", "land", "answer", "monument", "walk", "walk-view"]
    .map((n) => `<script src="./${n}.js"></script>`).join("")}
<script>
  // 地図の代わり。z16 の画素で、選んだ目印を器の真ん中に置く
  const px = (lat, lon) => { const n = 2 ** 16 * 256, r = lat * Math.PI / 180;
    return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n]; };
  window.T = { 選: 1, 真中: 1, 道: 0, 縮: 1, 押: [], 閉: 0, 地図: 0, 答え: null, ならでは: null };
  const M = document.getElementById("m");
  M.addEventListener("click", (e) => { if (!e.target.closest(".walk-mark")) T.地図++; });
  const 選ぶ = (n) => { T.押.push(n); T.選 = T.真中 = n; T.描く(); };
  const 印 = createWalkMarks(M, { onSelect: 選ぶ });
  const 板 = createWalkCard(document.getElementById("c"), { onSelect: 選ぶ, onClose: () => { T.閉++; 印.update(null); 板.update(null); } });
  T.入口 = createWalkEntry(document.getElementById("e"), { onOpen: (w, n) => T.押.push(w.name + n), onClose: () => T.押.push("閉じる") });
  T.描く = () => {
    const w = T.data.walks[T.道], s = w.stops[(T.選 ?? T.真中) - 1], [cx, cy] = px(s.lat, s.lon);
    T.px = (la, lo) => { const [x, y] = px(la, lo); return [M.clientWidth / 2 + (x - cx) * T.縮, 210 + (y - cy) * T.縮]; };
    印.update(KonjakuWalk.印(w, T.選, T.px));
    板.update(KonjakuWalk.中身(w, T.選, { note: T.data.note, 答え: T.答え, ならでは: T.ならでは }));
  };
  KonjakuWalk.読む(KonjakuStatic.取る).then((d) => { T.data = d; if (d.state === "ok") T.描く(); });
</script></html>`;

export const CASES = [];
const 足す = (name, check, more = {}) => CASES.push({ name: `散歩道の部品: ${name}`, path: "/walk-parts",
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
const 押した = (page) => page.evaluate(() => T.押);

for (const [名, w, colorScheme] of [["390 明", 390, "light"], ["390 暗", 390, "dark"], ["320 明", 320, "light"]])
  足す(`印も口も 44×44 を割らず、はじめの分だけ見えて、押すと残りが出る（${名}）`, async (page) => {
    await page.evaluate(async () => { T.選 = T.真中 = 2;
      T.答え = KonjakuAnswer.lines({ terrain: "旧水部", meiji: { kind: "none", reason: "noClass" } });
      T.ならでは = await KonjakuWalk.ならでは(T.data.walks[0].stops[1], { 取る: KonjakuStatic.取る }); T.描く(); });
    const r = await page.evaluate(() => ({
      口: [...document.querySelectorAll("button, summary")].filter((b) => b.checkVisibility()).map((b) => {
        const q = b.getBoundingClientRect(); return [b.textContent, q.width, q.height]; }),
      横: document.documentElement.scrollWidth - innerWidth,
      出典: document.querySelector(".walk-card__cite").checkVisibility()
        ? document.querySelector(".walk-card__cite").textContent : "",
      字: document.querySelector(".walk-card").innerText }));
    const 小 = r.口.filter(([, a, b]) => a < 44 || b < 44);
    must(r.口.length >= 5 && !小.length, `44×44 を割っている: ${JSON.stringify(小.length ? 小 : r.口)}`);
    must(r.横 <= 0, `横へ ${r.横}px はみ出した`);
    must(/国土地理院最適化ベクトルタイル/.test(r.出典) && /直して作成/.test(r.出典), `出典が出ていない: ${r.出典}`);
    must(/点線は順番です/.test(r.字) && /次は 新大橋　約 650m →/.test(r.字), `決めた字が無い: ${r.字}`);
    must(/安政江戸地震圧死者供養塔/.test(r.字) && /碑があるからといって、ここが被災したとは限りません。/.test(r.字), `碑の行か、碑の断りが、はじめから見えていない: ${r.字}`);
    must(!/自然災害伝承碑|この場所の区分はありません/.test(r.字), `「もう少し読む」の分が、はじめから出ている: ${r.字}`);
    const 高 = () => page.evaluate(() => Math.round(document.querySelector(".walk-card").getBoundingClientRect().height));
    const 前 = await 高();
    must(前 <= (w === 320 ? 355 : 300), `はじめの板が高い: ${前}px`);
    await page.locator(".walk-card summary").press("Enter");
    const 続き = await page.locator(".walk-card").innerText();
    must(/自然災害伝承碑/.test(続き) && /この場所の区分はありません/.test(続き), `開いても、残りの断りか出典が無い: ${続き}`);
    must(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "開くと横へはみ出す");
    await page.locator(".walk-card__next").click();
    must(!await page.evaluate(() => document.querySelector(".walk-card__more").open), "次の目印へ移っても、続きが開いたまま");
    return `口 ${r.口.length} 個、はじめの板 ${前}px`;
  }, { viewport: { width: w, height: 844 }, colorScheme });

足す("番号の印だけが押しを受け、ほかは下の地図へ通す", async (page) => {
  await page.evaluate(() => { T.選 = T.真中 = 7; T.描く(); });
  const 所 = (n) => page.evaluate((n) => { const s = T.data.walks[0].stops[n - 1], [x, y] = T.px(s.lat, s.lon);
    const r = document.getElementById("m").getBoundingClientRect(); return [r.left + x, r.top + y]; }, n);
  const [a, b] = [await 所(7), await 所(6)];
  await page.mouse.click((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);      // 点線の上
  must(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) === "m", "点線の層が、地図の上で押しを受けている");
  must(await page.evaluate(() => T.地図) === 1 && !(await 押した(page)).length, "点線が、地図への押しを取った");
  await page.mouse.click(...b);
  must((await 押した(page)).join() === "6", `6 番の印を押せない: ${await 押した(page)}`);
  return "点線の上は地図へ、印の上は印へ";
});

足す("印が重なる縮尺でも、押した所に近い番号を選ぶ", async (page) => {
  await page.evaluate(() => { T.選 = T.真中 = 1; T.縮 = .12; T.描く(); });
  const r = await page.evaluate(() => { const w = T.data.walks[0].stops, m = document.getElementById("m").getBoundingClientRect();
    return [6, 7].map((n) => { const [x, y] = T.px(w[n - 1].lat, w[n - 1].lon); return [m.left + x, m.top + y]; }); });
  const 間 = Math.hypot(r[0][0] - r[1][0], r[0][1] - r[1][1]);
  must(間 < 44, `重なっていない（この検査が何も見ていない）: ${間}`);
  await page.mouse.click(...r[0]);
  await page.evaluate(() => { T.選 = T.真中 = 1; T.描く(); });
  await page.mouse.click(...r[1]);
  must((await 押した(page)).join() === "6,7", `近いほうを選ばない: ${await 押した(page)}`);
  return `${間.toFixed(0)}px の間でも 6 と 7 を押し分ける`;
});

足す("引いた縮尺でも、名前の字が、ほかの字や番号に重ならない", async (page) => {
  let 見えた = 0;
  for (const 道 of [0, 1]) for (const 選 of [1, 2, 3, 4, 5, 6, 7, 8, null]) {
    const r = await page.evaluate(([道, 選]) => { T.道 = 道; T.選 = 選; T.真中 = 選 ?? 4; T.縮 = .25; T.描く();
      const 箱 = (e) => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; };
      const 印 = [...document.querySelectorAll(".walk-mark")].filter((b) => b.checkVisibility());
      const 名 = 印.filter((b) => getComputedStyle(b.children[1]).opacity !== "0");
      const 当 = (a, b) => a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
      const 重 = [];
      for (const a of 名) for (const b of 印) if (a !== b) {
        if (当(箱(a.children[1]), 箱(b.children[0]))) 重.push(`${a.innerText} の字と番号 ${b.innerText}`);
        if (名.includes(b) && 当(箱(a.children[1]), 箱(b.children[1]))) 重.push(`${a.innerText} と ${b.innerText} の字`);
      }
      return { 重, 名: 名.length,
        外: 名.some((b) => 箱(b.children[1])[0] < 0 || 箱(b.children[1])[2] > innerWidth) };
    }, [道, 選]);
    must(!r.重.length && !r.外, `道 ${道}・番号 ${選}: ${JSON.stringify(r)}`);
    見えた += r.名;
  }
  must(見えた >= 18 * 3, `名前がほとんど出ていない: のべ ${見えた}`);
  return `18 通りで、名前は のべ ${見えた}`;
}, { viewport: { width: 320, height: 844 } });

足す("キーボードだけで番号順にたどれて、読み上げの名前と「いまここ」がある", async (page) => {
  await page.evaluate(() => { T.縮 = .1; T.描く(); });
  const 名 = await page.getByRole("list", { name: "深川の散歩道の目印" }).getByRole("button").allInnerTexts();
  must(名.length === 8 && 名.every((t, i) => t.trim().startsWith(String(i + 1))), `並びが番号順でない: ${名}`);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  must((await 押した(page)).join() === "3", `Tab 3 回と Enter で 3 番にならない: ${await 押した(page)}`);
  must((await page.locator('.walk-mark[aria-current="step"]').innerText()).startsWith("3"), "いまの番号が、色のほかで分からない");
  // 板の「次は」だけで終わりまで。押したあとも、同じ口に居る
  await page.evaluate(() => { T.縮 = 1; T.選 = T.真中 = 1; T.押 = []; T.描く(); });
  await page.locator(".walk-card__next").focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press("Enter");
  must((await 押した(page)).join() === "2,3,4,5,6,7,8,1", `「次は」でたどれない: ${await 押した(page)}`);
  // 1 番へ戻ると「前」は消える。そこに居た人の居場所をなくさない
  await page.locator(".walk-card__next").press("Enter");
  await page.locator(".walk-card__prev").press("Enter");
  must(await page.evaluate(() => document.activeElement.className) === "walk-card__next", "「前」が消えて、居場所がなくなった");
  must(await page.locator('.walk-card__name[aria-live="polite"]').count() === 1, "名前が読み上げられない");
  return "印の並び、次は、前";
});

足す("地図の外の印は出さず、フォーカスで器が流れない", async (page) => {
  await page.evaluate(() => { T.選 = T.真中 = 4; T.描く(); });      // 前にも後ろにも目印がある
  const r = await page.evaluate(() => ({ 見: [...document.querySelectorAll(".walk-mark")].filter((b) => b.checkVisibility()).length,
    流: document.querySelector(".walk-marks").scrollTop }));
  must(r.見 === 1 && r.流 === 0, `外の印が出ている: ${JSON.stringify(r)}`);
  return `見えている ${r.見} / 8`;
});

足す("番号の選びだけ外すと、道は残り、板はしまい、また番号を押せる", async (page) => {
  await page.evaluate(() => { T.選 = null; T.真中 = 4; T.縮 = .25; T.描く();
    T.入口.update(KonjakuWalk.入口(T.data, 35.7, 139.8, { 開いた道: T.data.walks[0], 選択: null })); });
  const r = await page.evaluate(() => ({ 選: document.querySelectorAll(".walk-mark[aria-current]").length,
    印: [...document.querySelectorAll(".walk-mark")].filter((b) => b.checkVisibility()).length,
    線: document.querySelector(".walk-marks__dots").getAttribute("points").split(" ").length,
    板: document.querySelector(".walk-card").checkVisibility() }));
  must(!r.選 && r.印 >= 5 && r.線 === 8 && !r.板, JSON.stringify(r));
  await page.getByRole("button", { name: "散歩道を閉じる" }).click();
  await page.getByRole("button", { name: "2 回向院" }).click();
  must((await 押した(page)).join() === "閉じる,2" && await page.locator(".walk-card").isVisible(), `押したもの: ${await 押した(page)}`);
  return `番号 ${r.印} 個が残る`;
});

足す("帯の上の 1 行は、近くの道を開き、44px を割らず、出すものが無ければ消える", async (page) => {
  const 出す = (la, lo) => page.evaluate(([la, lo]) => T.入口.update(KonjakuWalk.入口(T.data, la, lo)), [la, lo]);
  await 出す(35.6718, 139.7996);
  const 口 = page.getByRole("button", { name: "深川の散歩道", exact: true }), b = await 口.boundingBox();
  must(b.height >= 44 && b.width >= 44 && b.x + b.width <= 320, JSON.stringify(b));
  await 口.click();
  must((await 押した(page)).join() === "深川7", `いちばん近い番号で開かない: ${await 押した(page)}`);
  await 出す(35.6553, 139.7967);
  must(!await page.locator(".walk-entry").evaluateAll((e) => e.some((x) => x.checkVisibility())), "近くに道が無いのに、何か出ている");
  return `${b.width.toFixed(0)}×${b.height}`;
}, { viewport: { width: 320, height: 844 } });

足す("閉じると、印も中身もしまう", async (page) => {
  await page.getByRole("button", { name: "散歩道を閉じる" }).click();
  must(await page.evaluate(() => T.閉) === 1 && !await page.locator(".walk-marks").isVisible()
    && !await page.locator(".walk-card").isVisible(), "閉じても残っている");
  return "どちらも消えた";
});

足す("データが読めないとき、「無い」と言わず、読めなかったと返す", async (page) => {
  const r = await page.evaluate(() => ({ s: T.data.state, 字: KonjakuWalk.字.読めない,
    見: document.querySelector(".walk-card").checkVisibility() }));
  must(r.s === "unreachable" && !r.見 && /^散歩道を、うまく読み込めませんでした$/.test(r.字), JSON.stringify(r));
  const 行 = (la, lo) => page.evaluate(([la, lo]) => { T.入口.update(KonjakuWalk.入口(T.data, la, lo));
    return document.getElementById("e").innerText.trim(); }, [la, lo]);
  must(await 行(35.6718, 139.7996) === r.字 && await 行(43.06, 141.35) === "", "近くで言わないか、遠くで言っている");
  return r.字;
}, { setup: (page) => page.route("**/data/walk.json", (r) => r.fulfill({ status: 503, body: "" })) });

// 位置を直した 2 か所の、土地の答えを固定する。
//   どちらも池のすぐそばで、数 m ずれると「水部」に変わる（旧安田庭園は池まで 4m、兼六園は 12m）。
//   判定は、いまの部品（verify.js / land.js）をそのまま動かす。元のタイルは手元に控えたもので、外へは出ない。
const 控え = JSON.parse(readFileSync(new URL("../fixtures/walk/_meta.json", import.meta.url), "utf8")).files;
足す("位置を直した 2 か所は、水部ではなく、決めたときの答えのまま", async (page) => {
  const r = await page.evaluate(async () => {
    const 見る = async (lat, lon) => {
      const t = await KonjakuLand.terrain(lon, lat), m = await KonjakuLand.meijiAnswer(lon, lat);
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
