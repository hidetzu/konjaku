// 実描画 — 地図の部品。部品だけを、外の通信も画面も無しで開く。指、焦点のように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must, photoPng } from "./lib.mjs";
import { waitUntil } from "./wait-until.mjs";

const path = "/__konjaku-map", photo = photoPng();
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>部品</title>
<style>body{margin:0;height:4000px}konjaku-map{display:block;position:relative;margin-top:200px;height:300px}</style>
<button id="before" type="button">前</button><konjaku-map readonly></konjaku-map><button id="after" type="button">後</button>
<script type="module">
  import { defineMap } from "./map/konjaku-map.js";
  defineMap();
  const map = document.querySelector("konjaku-map");
  map.addEventListener("photo-arrive", ({ detail }) => { globalThis.arrived = detail; });
  map.moveTo({ lon: 139.7967, lat: 35.6553 }); map.show({ photo: { key: "a", zoom: 16, urlAt: (...place) => "/__tile/" + place.join("/") } });
</script></html>`;

const open = (isBroken) => async (page) => {
  await page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML }));
  await page.route("**/__tile/**", (r) => (isBroken(r.request().url()) ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ contentType: "image/png", body: photo })));
};
const arrive = (page) => page.waitForFunction(() => { const { loaded, failed, total } = globalThis.arrived ?? {}; return total && loaded + failed === total && globalThis.arrived; }).then((arrived) => arrived.jsonValue());

export const CASES = [{
  name: "地図の部品: readonly の地図の上から指で送っても、ページが送られ、地図は動かない。Tab で止まるのは、出典だけ", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const placed = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll("konjaku-map img")].map((img) => [img.src, img.style.cssText])));
    const before = await placed(), input = await page.context().newCDPSession(page), x = 195;
    const send = (type, y) => input.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await send("touchStart", 450); for (let y = 430; y >= 250; y -= 20) await send("touchMove", y); await send("touchEnd");
    const scrolled = await waitUntil(() => page.evaluate(() => scrollY), (y) => y > 100, { label: "ページの送り" });
    await page.mouse.click(x, 200); await page.mouse.move(x, 200); await page.mouse.down(); await page.mouse.move(x - 90, 240, { steps: 4 }); await page.mouse.up();
    const stops = []; await page.focus("#before");
    for (let i = 0; i < 2; i++) { await page.keyboard.press("Tab"); stops.push(await page.evaluate(() => document.activeElement.id || document.activeElement.textContent)); }
    must(stops.join() === "出典 国土地理院,after", `Tab で止まる所が、出典のリンクだけでない: ${stops}`);
    await page.keyboard.press("ArrowRight");
    must(await placed() === before, "指、マウス、矢印キーで、地図が動いた");
    return `${Math.round(scrolled)}px 送れた`;
  },
}, {
  name: "地図の部品: 読めなかった 1 枚は、枠も出さない。ほかの枚は見える", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open((url) => url.includes("/16/58216/")),   // 場所の乗っている列の、西どなり
  async check(page) {
    const { failed, total, center } = await arrive(page);
    const seen = await page.evaluate(() => [...document.querySelectorAll("konjaku-map img")].map((img) => [img.naturalWidth > 0, img.checkVisibility()]));
    must(failed > 0 && failed < total && center === "loaded", `読めない枚が、まわりだけでない（この検査が何も見ていない）: ${failed} / ${total}・${center}`);
    must(seen.length === total && seen.every(([isRead, isVisible]) => isRead === isVisible), `読めなかった枚が見えるか、読めた枚が見えない: ${JSON.stringify(seen)}`);
    return `${total} 枚のうち、読めない ${failed} 枚だけを隠す`;
  },
}, {
  name: "地図の部品: 出典に焦点が在るまま次の絵が届いても、出典は同じ物のまま", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    await page.evaluate(() => { globalThis.credit = document.querySelector("konjaku-map a"); globalThis.credit.focus();
      document.querySelector("konjaku-map").show({ photo: { key: "b", zoom: 16, urlAt: (...place) => "/__tile/b/" + place.join("/") } }); });
    await page.waitForFunction(() => globalThis.arrived.key === "b" && globalThis.arrived.loaded === globalThis.arrived.total);
    const now = await page.evaluate(() => ({ isSame: document.querySelector("konjaku-map a") === globalThis.credit, isFocused: document.activeElement === globalThis.credit }));
    must(now.isSame && now.isFocused, `出典を作り直したか、焦点が外れた: ${JSON.stringify(now)}`);
    return "同じ <a>・焦点も残る";
  },
}, {
  name: "地図の部品: 水を出したまま下地の描き方が替わっても、水は面のすぐ上のまま", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: open(() => false),
  async check(page) {
    await arrive(page);
    const orders = await page.evaluate(() => {
      const map = document.querySelector("konjaku-map"), box = () => document.createElement("div");
      const painter = () => ({ surface: box(), text: box(), water: box(), credit: { sentence: "", isProcessed: false }, render() {}, colorScheme() {}, getStatus: () => "ok", dispose() {}, setWaterVisible() {} });
      const read = () => [...map.querySelectorAll(".layer")].map((layer) => layer.dataset.layer).join();
      map.setWater(true);
      return [1, 2].map(() => { map.show({ base: { zoom: 16, painters: [painter] } }); return read(); });
    });
    must(orders.every((order) => order === "base,base-water,photo,base-text"), `層の順が違う（前 → 替えたあと）: ${orders.join(" → ")}`);
    return orders[1];
  },
}];
