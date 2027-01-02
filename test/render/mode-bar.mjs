// 実描画 — ボタンの並び。部品だけを、外の通信も画面も無しで開く。つかまえた指が外へ届くかのように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__mode-bar";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>部品</title>
<style>body{margin:0;padding-top:200px}button{width:90px;height:60px;padding:0;border:0}</style>
<konjaku-mode-bar role="group" aria-label="選ぶ"><button type="button" data-mode="a" aria-pressed="true">あ</button><button type="button" data-mode="b" aria-pressed="false">い</button><button type="button" data-mode="c" aria-pressed="false">う</button></konjaku-mode-bar>
<script type="module">
  import { defineModeBar } from "./components/mode-bar/mode-bar.js";
  defineModeBar();
  const told = [], bar = document.querySelector("konjaku-mode-bar");
  for (const type of ["press", "lose"]) bar.addEventListener(type, ({ detail }) => told.push([type, ...Object.values(detail)].join(" ")));
  Object.assign(globalThis, { told, bar });
</script></html>`;

export const CASES = [{
  name: "ボタンの並びの部品: 押したまま外へ出て離すと、押したことにならず、次の押しは 1 回だけ届く", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) {
    await page.waitForFunction(() => globalThis.bar);
    const takeTold = () => page.evaluate(() => told.splice(0).join());
    const spot = await page.locator("[data-mode=b]").boundingBox(), x = spot.x + 45, y = spot.y + 30;
    const press = async (...way) => { await page.mouse.move(x, y); await page.mouse.down(); for (const [toX, toY] of way) await page.mouse.move(toX, toY); await page.mouse.up(); return takeTold(); };
    const places = { "並びの上": [x, y - 150], "隣のボタン": [x + 90, y], "並びの下": [x, y + 200] };
    for (const [name, to] of Object.entries(places)) {
      const outside = await press(to);
      must(outside === "", `${name}で離したのに、押したことになった: ${outside}`);
      const next = await press();
      must(next === "press b false", `${name}で離したあと、次の押しが 1 回だけ届かない: ${next}`);
    }
    const back = await press([x, y - 150], [x + 10, y]);
    must(back === "press b false", `外へ出て戻ってから離しても、押せない: ${back}`);
    await page.focus("[data-mode=c]"); await page.keyboard.press("Enter"); await page.keyboard.press("Space");
    const keys = await takeTold();
    must(keys === "press c false,press c false", `Enter と Space で、1 回ずつ押せない: ${keys}`);
    // 触れている間は外さないので、外で離したことが届いたときだけ、無いボタンが外れる
    await page.evaluate(() => bar.reset());
    await page.mouse.move(x, y); await page.mouse.down();
    await page.evaluate(() => bar.setStates({ a: "shown", b: "shown", c: "gone" }));
    must(await page.locator("[data-mode=c]").isVisible(), "触れているのに、無いボタンを外した");
    await page.mouse.move(x, y + 200); await page.mouse.up();
    must(!await page.locator("[data-mode=c]").isVisible() && await takeTold() === "", "外で離したことが、部品に届かない");
    // 焦点の在るボタンを隠すと、ブラウザは焦点をどこにも置かない。隠す前に、残る先頭へ移す
    await page.evaluate(() => bar.reset()); await page.focus("[data-mode=c]");
    await page.evaluate(() => bar.setStates({ a: "shown", b: "shown", c: "gone" }));
    const focused = await page.evaluate(() => document.activeElement.dataset.mode);
    must(!await page.locator("[data-mode=c]").isVisible() && focused === "a", `焦点の在ったボタンが外れたあと、焦点が先頭に無い: ${focused}`);
    return `${Object.keys(places).join("・")}で離して 0 回`;
  },
}];
