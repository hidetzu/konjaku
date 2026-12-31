// 実描画 — 選ぶ列。部品だけを、外の通信も画面も無しで開く。本物の幅でないと分からない物だけを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__choice";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/choice/choice.css">
<style>body{margin:0;font-family:sans-serif}body{padding:1200px 0}#box{padding:0 16px}</style>
<div id="box"><div class="choice" id="list" role="group" aria-label="年代"></div></div>
<script type="module">
  import { createChoice } from "./components/choice/choice.js";
  const years = [["1936", "–42"], ["1945", "–50"], ["1961", "–69"], ["1974", "–78"], ["1979", "–83"], ["1984", "–86"], ["1987", "–90"]].map(([label, subLabel]) => ({ key: label, label, subLabel }));
  const all = [{ key: "meiji", label: "明治期" }, ...years, { key: "now", label: "現在" }], told = [];
  const choice = createChoice(list, { onSelect: (key) => told.push(key) });
  const show = (keys, selected) => choice.render({ items: keys.map((key) => all.find((item) => item.key === key)), selected });
  const settle = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const read = () => {
    const frame = list.getBoundingClientRect(), left = frame.left + list.clientLeft, right = left + list.clientWidth;
    return { scrollLeft: list.scrollLeft, overflow: list.scrollWidth - list.clientWidth, room: box.clientWidth - 32 - frame.width, scrollY,
      items: [...list.children].filter((b) => b.checkVisibility()).map((b) => { const r = b.getBoundingClientRect();
        return { key: b.dataset.key, width: r.width, height: r.height, seen: Math.max(0, Math.min(r.right, right) - Math.max(r.left, left)) / r.width, center: (r.left + r.right - left - right) / 2, spill: b.scrollWidth - b.clientWidth }; }) };
  };
  Object.assign(globalThis, { keys: all.map((item) => item.key), told, show, settle, read });
</script></html>`;

export const CASES = [];
const addCase = (name, check) => CASES.push({
  name: `選ぶ列の部品: ${name}`, path, origin: NEXT_BASE, viewport: { width: 320, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) { await page.waitForFunction(() => globalThis.show); return check(page); },
});

addCase("入るなら全部、入らなければ端の 1 つが半分見える。字を大きくしても、字がはみ出さない", async (page) => {
  const seen = [];
  // 画面の幅、列の左右の余白、字の大きさ、数、広げてよい幅 → 見える数、1 つの幅
  for (const [width, pad, text, count, max, visible, item] of [
    [320, 5, 100, 7, 56, 7, 44], [320, 16, 100, 9, 56, 6.5, 44], [320, 16, 200, 9, 56, 2.5, 114.4], [390, 16, 100, 9, 56, 7.5, 47.47], [390, 16, 200, 3, 56, 3, 83.2], [1024, 16, 100, 8, 80, 8, 80],
  ]) {
    await page.setViewportSize({ width, height: 640 });
    const r = await page.evaluate(async ([pad, text, count, max]) => {
      document.documentElement.style.fontSize = `${text}%`; box.style.padding = `0 ${pad}px`; list.style.setProperty("--choice-item-max", `${max}px`);
      show(keys.slice(0, count), keys[0]); await settle(); return read();
    }, [pad, text, count, max]), label = `幅 ${width}・字 ${text}%・${count} 個`;
    const total = r.items.reduce((sum, one) => sum + one.seen, 0);
    must(r.items.length === count && Math.abs(total - visible) < 0.06, `${label}: 見える数が ${total.toFixed(2)}（${visible} のはず）`);
    must(r.items.every((one) => Math.abs(one.width - item) < 0.1 && one.height >= 44), `${label}: 1 つの大きさが違う: ${JSON.stringify(r.items[0])}`);
    must(r.items.every((one) => one.spill <= 0), `${label}: 字がボタンからはみ出す: ${JSON.stringify(r.items.filter((one) => one.spill > 0))}`);
    seen.push(`${label} → ${total.toFixed(1)}`);
  }
  return seen.join(" ／ ");
});

addCase("選んだ物を真ん中へ送る。ページは縦に動かさず、幅が替わるか、隠れていた列が出たら、合わせ直す", async (page) => {
  await page.evaluate(() => scrollTo(0, 900));
  const at = (key) => page.evaluate(async (key) => { await settle(); const r = read(); return { ...r, item: r.items.find((one) => one.key === key) }; }, key);
  await page.evaluate(() => show(keys, "1974"));
  const first = await at("1974");
  must(Math.abs(first.item.center) <= 1 && first.scrollLeft > 0 && first.scrollY === 900, `真ん中に無いか、ページが動いた: ${JSON.stringify(first)}`);
  await page.evaluate(() => { list.scrollLeft = 0; });
  must((await at("1974")).scrollLeft === 0, "利用者が送った所を、勝手に戻した");
  await page.setViewportSize({ width: 390, height: 640 });
  const wider = await at("1974");
  must(wider.item.width > first.item.width && Math.abs(wider.item.center) <= 1, `幅が替わったのに、合わせ直していない: ${JSON.stringify(wider.item)}`);
  await page.evaluate(() => { box.hidden = true; show(keys, "now"); });
  await page.evaluate(async () => { await settle(); box.hidden = false; });
  const last = await at("now");
  must(last.item.seen > 0.99 && last.scrollY === 900, `出てきた列で、選んだ物が見えない: ${JSON.stringify(last)}`);
  return `幅 ${first.item.width.toFixed(1)} → ${wider.item.width.toFixed(1)}`;
});

addCase("並びが替わっても、焦点は同じボタンに残り、そのまま押せる", async (page) => {
  await page.evaluate(() => show(["1945", "1974", "now"], "1974"));
  await page.locator('[data-key="1974"]').focus();
  const r = await page.evaluate(async () => { show(["meiji", "1936", "1974", "1979"], "1936"); await settle(); return { focused: document.activeElement.dataset.key, order: read().items.map((one) => one.key).join() }; });
  must(r.focused === "1974" && r.order === "meiji,1936,1974,1979", `焦点か並びが違う: ${JSON.stringify(r)}`);
  await page.keyboard.press("Enter");
  must(await page.evaluate(() => told.join()) === "1974", "焦点の在るボタンを押せない");
  return r.order;
});
