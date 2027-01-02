// 実描画 — 街の立体の部品。部品だけを、外の通信も画面も無しで開く。描けたことは、絵の画素の色で見る。
//   色は、描く仕組みで少し違う。同じ色かでなく、赤いか、青いか、灰色かで見分ける。
import { NEXT_BASE, must } from "./lib.mjs";
import { waitUntil } from "./wait-until.mjs";

const path = "/__town-view";
// 真ん中に、幅 60m・高さ 60m の建物。地面は、西が赤、東が青で、北の 1/4 は透明
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/town-view/town-view.css">
<style>body{margin:0;height:3000px}konjaku-town-view{width:600px;height:400px}</style><konjaku-town-view label="読み上げの 1 文"></konjaku-town-view>
<script type="module">
  import { START_EYE, defineTownView, moveEye, projectPlace, toEyeMatrix } from "./components/town-view/town-view.js";
  const host = document.querySelector("konjaku-town-view"), ground = new OffscreenCanvas(256, 256), paint = ground.getContext("2d");
  for (const [color, left] of [["red", 0], ["blue", 128]]) { paint.fillStyle = color; paint.fillRect(left, 64, 128, 192); }
  const ring = [[-30, -30], [30, -30], [30, 30], [-30, 30]].map(([x, z]) => ({ x, z }));
  const view = window.view = { fails: 0, town: { buildings: [{ height: 60, rings: [ring] }], ground, area: { left: -200, top: -200, width: 400, height: 400 }, pins: [{ x: 0, y: 60, z: 0, label: "ここ" }] },
    places: { roof: { x: 10, y: 60, z: 10 }, west: { x: -120, y: 0, z: 60 }, east: { x: 120, y: 0, z: 60 }, north: { x: 60, y: 0, z: -170 } },
    // 描いた直後の絵から、change の分だけ動かした向きで、その場所の映る所の色を読む
    read(change = {}) {
      const canvas = host.querySelector("canvas");
      if (!canvas) return null;
      host.turn(0);
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"), matrix = toEyeMatrix(moveEye(START_EYE, change), canvas.width / canvas.height);
      copy.drawImage(canvas, 0, 0);
      const nameAt = (left, top) => { const [red, green, blue] = copy.getImageData(Math.floor(left * canvas.width), Math.floor(top * canvas.height), 1, 1).data; return red > green * 2 && red > blue * 2 ? "赤" : blue > green * 2 && blue > red * 2 ? "青" : Math.max(red, green, blue) - Math.min(red, green, blue) < 40 ? (green > 120 ? "明るい灰" : "暗い灰") : [red, green, blue].join(); };
      return { ...Object.fromEntries(Object.entries(view.places).map(([name, place]) => { const at = projectPlace(matrix, place); return [name, nameAt(at.left, at.top)]; })), sky: nameAt(.02, .02) };
    } };
  host.addEventListener("fail", () => { view.fails++; });
  defineTownView(); document.body.dataset.ready = "";
</script></html>`;
const setup = (page) => page.route(NEXT_BASE + path, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }));
const open = async (page) => { await page.waitForSelector("body[data-ready]", { state: "attached" }); };
const show = (page) => page.evaluate(() => { const host = document.querySelector("konjaku-town-view"); host.show(window.view.town); });
const mustSee = async (page, what, expected, change = {}) => {
  const seen = await page.evaluate((change) => window.view.read(change), change);
  for (const [name, color] of Object.entries(expected)) must(seen?.[name] === color, `${what}: ${name} が ${color} でない: ${JSON.stringify(seen)}`);
};
const LIGHT = { roof: "明るい灰", west: "赤", east: "青", north: "明るい灰", sky: "明るい灰" };

export const CASES = [{
  name: "街の立体の部品: 建物と地面を描き、地面の透明な所は描かない。地面の替え、明暗、付け直し、消すに追いてくる", path, origin: NEXT_BASE, viewport: { width: 800, height: 600 }, setup,
  async check(page) {
    await open(page); await page.emulateMedia({ colorScheme: "light" }); await show(page);
    await mustSee(page, "初め", LIGHT);
    must(await page.getByRole("img", { name: "読み上げの 1 文" }).count() === 1, "読み上げの 1 文が、絵の名になっていない");
    const pin = await page.getByText("ここ").boundingBox(); must(pin && Math.abs(pin.x + pin.width / 2 - 300) < 2 && pin.y + pin.height < 200, `札が、建物の上に無い: ${JSON.stringify(pin)}`);
    await page.emulateMedia({ colorScheme: "dark" }); await page.evaluate(() => document.querySelector("konjaku-town-view").recolor());
    await mustSee(page, "暗い画面", { roof: "暗い灰", west: "赤", sky: "暗い灰" });
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => { const host = document.querySelector("konjaku-town-view"); host.remove(); document.body.append(host); });
    await mustSee(page, "付け直した", LIGHT);
    await page.evaluate(() => document.querySelector("konjaku-town-view").setGround(null));
    await mustSee(page, "地面をしまった", { roof: "明るい灰", west: "明るい灰", east: "明るい灰" });
    must(await page.evaluate(() => { const host = document.querySelector("konjaku-town-view"); host.clear(); return host.childElementCount === 0 && window.view.fails === 0; }), "消したのに残っているか、描けないと知らせた");
    return "5 通り";
  },
}, {
  name: "街の立体の部品: 引くと回る。ホイールは、絵を押したあとだけ近づき、押す前はページを送る。矢印と＋−でも動く", path, origin: NEXT_BASE, viewport: { width: 800, height: 600 }, setup,
  async check(page) {
    await open(page); await page.emulateMedia({ colorScheme: "light" }); await show(page);
    await page.mouse.move(300, 200); await page.mouse.wheel(0, 100); await page.waitForFunction(() => scrollY > 0, null, { timeout: 5000 });
    await mustSee(page, "押す前のホイール", LIGHT);
    await page.evaluate(() => scrollTo(0, 0));
    await page.mouse.move(500, 200); await page.mouse.down(); await page.mouse.move(350, 200, { steps: 3 }); await page.mouse.up(); await page.mouse.move(100, 200);
    await mustSee(page, "左へ 150px 引いた", { roof: "明るい灰", west: "赤", east: "青" }, { turn: Math.PI / 4 });
    await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await mustSee(page, "矢印で戻した", LIGHT);
    await page.mouse.wheel(0, -250); await page.waitForFunction(() => document.querySelector(".town-view__pin").getBoundingClientRect().top < 110, null, { timeout: 5000 }).catch(() => { throw new Error("押したあとのホイールで、近づかない"); });
    const before = await page.getByText("ここ").boundingBox();
    await page.evaluate(() => { addEventListener("wheel", ({ ctrlKey, defaultPrevented }) => { window.view.wheel = { ctrlKey, defaultPrevented }; }); });
    await page.keyboard.down("Control"); await page.mouse.wheel(0, -100); await page.waitForFunction(() => window.view.wheel, null, { timeout: 5000 }); await page.keyboard.up("Control");
    const wheel = await page.evaluate(() => window.view.wheel), after = await page.getByText("ここ").boundingBox(); must(wheel.ctrlKey && !wheel.defaultPrevented && after.y === before.y, `Ctrl とホイールのページの拡大を、止めるか、横取りした: ${JSON.stringify([wheel, before, after])}`);
    must(await page.evaluate(() => scrollY) === 0, "押したあとも、ページが動いた");
    await mustSee(page, "近づいた", { roof: "明るい灰", sky: "明るい灰" }, { zoom: Math.SQRT2 });
    await page.keyboard.press("-"); await page.evaluate(() => document.querySelector("konjaku-town-view").reset()); await mustSee(page, "初めに戻した", LIGHT);
    await page.evaluate(() => { const host = document.querySelector("konjaku-town-view"); host.addEventListener("gotpointercapture", ({ pointerId }) => { host.releasePointerCapture(pointerId); }, { once: true }); });
    await page.mouse.move(300, 200); await page.mouse.down(); await page.mouse.move(300, 201); await page.mouse.move(300, 500); await page.mouse.up(); await page.mouse.move(550, 200); await page.mouse.move(50, 200);
    await mustSee(page, "引く途中で、追うのをやめさせられた", LIGHT);
    return "8 通り";
  },
}, {
  name: "街の立体の部品: 絵の上で 2 本の指を広げると、ページが拡大し、絵は残る", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 }, setup,
  async check(page) {
    const context = await page.context().browser().newContext({ viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true, colorScheme: "light", serviceWorkers: "block" }), phone = await context.newPage();
    await setup(phone); await phone.goto(NEXT_BASE + path); await open(phone);
    await phone.evaluate(() => { document.querySelector("konjaku-town-view").style.width = "390px"; }); await show(phone); await mustSee(phone, "初め", { west: "赤", sky: "明るい灰" });
    const input = await context.newCDPSession(phone), send = (type, ...xs) => input.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x, id) => ({ x, y: 200, id })) });
    await send("touchStart", 180); await send("touchStart", 180, 210);
    for (let i = 1; i <= 8; i++) await send("touchMove", 180 - i * 12, 210 + i * 12);
    await send("touchEnd");
    const scale = await waitUntil(() => phone.evaluate(() => visualViewport.scale), (value) => value > 1.5, { label: "ページの拡大" });
    await mustSee(phone, "広げたあと", { west: "赤", sky: "明るい灰" });
    await context.close();
    return `${scale.toFixed(1)} 倍`;
  },
}, {
  name: "街の立体の部品: 描けない端末と、途中で描けなくなったときは、1 度だけ知らせ、絵を残さない", path, origin: NEXT_BASE, viewport: { width: 800, height: 600 },
  async setup(page) {
    await setup(page);
    await page.addInitScript(() => { const canvas = Object.getPrototypeOf(document.createElement("canvas")), original = canvas.getContext; canvas.getContext = function (kind, ...rest) { return window.hasNoPicture && kind === "webgl2" ? null : original.call(this, kind, ...rest); }; });
  },
  async check(page) {
    await open(page);
    const seen = () => page.evaluate(() => [window.view.fails, document.querySelector("konjaku-town-view").childElementCount]);
    await page.evaluate(() => { window.hasNoPicture = true; }); await show(page); await page.setViewportSize({ width: 700, height: 600 });
    must((await seen()).join() === "1,0", `描けない端末: ${await seen()}`);
    await page.evaluate(() => { window.hasNoPicture = false; }); await show(page); await mustSee(page, "渡し直した", { west: "赤" });
    await page.evaluate(() => document.querySelector("konjaku-town-view canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
    await page.waitForFunction(() => window.view.fails === 2, null, { timeout: 5000 });
    must((await seen()).join() === "2,0", `途中で描けなくなった: ${await seen()}`);
    return "2 通り";
  },
}];
