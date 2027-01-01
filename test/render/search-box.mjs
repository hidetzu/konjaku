// 実描画 — 検索欄。部品だけを、外の通信も画面も無しで開く。変換、焦点、幅のように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__search-box";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/search-box/search-box.css">
<style>body{margin:0;padding:100px 0 1600px;font-family:sans-serif}#row{position:relative;display:flex;gap:8px;margin:0 8px}#row form{flex:1}#beside{width:44px;height:44px;padding:0}</style>
<div id="row">
  <konjaku-search-box><form class="search-box" id="searchForm" role="search">
    <input class="search-box__input" type="search" aria-label="探す">
    <div class="search-box__drop"><p class="search-box__message" role="status"></p><ul class="search-box__list" aria-label="候補" hidden></ul></div>
  </form></konjaku-search-box>
  <button id="beside" type="button">隣</button>
</div>
<script type="module">
  import { defineSearchBox } from "./components/search-box/search-box.js";
  defineSearchBox();
  const told = [], box = document.querySelector("konjaku-search-box");
  for (const type of ["ask", "choose", "edit"]) box.addEventListener(type, ({ detail }) => told.push([type, ...Object.values(detail ?? {})].join(" ")));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") told.push("外へ Esc"); });
  const LONG = "鹿児島県熊毛郡屋久島町宮之浦字とても長い名前の続く所アパート第二号棟";
  const candidates = Array.from({ length: 20 }, (_, i) => ({ key: "k" + i, label: i % 3 ? "東京都江東区豊洲" + i : LONG }));
  Object.assign(globalThis, { told, box, candidates });
</script></html>`;

export const CASES = [];
const addCase = (name, check, viewport = { width: 390, height: 640 }) => CASES.push({
  name: `検索欄の部品: ${name}`, path, origin: NEXT_BASE, viewport,
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) { await page.waitForFunction(() => globalThis.box); return check(page); },
});
const INPUT = ".search-box__input", ITEM = ".search-box__item";
const takeTold = (page) => page.evaluate(() => told.splice(0).join());
const isListShown = (page) => page.locator(".search-box__list").isVisible();

addCase("変換を確定する Enter では探さず、そのあとの Enter で 1 回だけ探す", async (page) => {
  const client = await page.context().newCDPSession(page);
  // 変換中のキーは、本物の入力と同じく、番号 229 で届く
  const convertKey = async (key) => { for (const type of ["rawKeyDown", "keyUp"]) await client.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: 229 }); };
  await page.evaluate(() => { globalThis.composing = []; searchForm.addEventListener("keydown", (event) => composing.push([event.key, event.isComposing, event.keyCode].join(" "))); });
  await page.focus(INPUT);
  await client.send("Input.imeSetComposition", { text: "とよす", selectionStart: 3, selectionEnd: 3 });
  must(await takeTold(page) === "edit", "打ったことを知らせない");
  await page.evaluate(() => box.render({ candidates }));   // 変換しているあいだに届いた候補
  for (const key of ["ArrowDown", "Enter"]) await convertKey(key);
  const keys = await page.evaluate(() => composing.splice(0).join());
  must(keys === "ArrowDown true 229,Enter true 229", `変換中のキーになっていない（この検査が何も見ていない）: ${keys}`);
  must(await takeTold(page) === "" && await isListShown(page) && !await page.locator(`${ITEM}[aria-selected=true]`).count(), "変換中のキーを受けた");
  await client.send("Input.insertText", { text: "豊洲" });
  must(await page.inputValue(INPUT) === "豊洲" && await takeTold(page) === "edit" && !await isListShown(page), "確定した字を、打ち直しと見ない");
  await page.keyboard.press("Enter");
  must(await takeTold(page) === "ask 豊洲", "確定のあとの Enter で、1 回だけ探さない");
  must(page.url() === NEXT_BASE + path, "ページが動いた");
  return "変換中の矢印と Enter を受けず、確定のあと 1 回";
});

addCase("Tab は、長い一覧が開いていても隣へ進む。Esc は字を残して閉じ、外へ渡さない。もう一度押すと、外へ渡る", async (page) => {
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.className);
  await page.fill(INPUT, "豊洲"); await page.evaluate(() => box.render({ candidates })); await takeTold(page);
  must(await page.locator(".search-box__list").evaluate((list) => list.scrollHeight > list.clientHeight), "一覧が送れる長さでない（この検査が何も見ていない）");
  await page.keyboard.press("Tab");
  must(await focused() === "beside" && await isListShown(page), `Tab で隣へ進まないか、閉じた: ${await focused()}`);
  await page.keyboard.press("Shift+Tab");
  must(await focused() === "search-box__input", `戻れない: ${await focused()}`);
  await page.keyboard.press("Escape");
  must(await takeTold(page) === "edit" && await page.inputValue(INPUT) === "豊洲" && !await isListShown(page), "Esc で、字を残して閉じない");
  must(await focused() === "search-box__input", "Esc で、焦点が欄から外れた");
  await page.keyboard.press("Escape");
  must((await takeTold(page)).includes("外へ Esc"), "閉じているのに、Esc を取り上げた");
  return "欄 → 隣 → 欄";
});

addCase("候補を押しているあいだは焦点が欄に残り、離すと、選んで欄から外れる", async (page) => {
  await page.fill(INPUT, "豊洲"); await page.evaluate(() => box.render({ candidates })); await takeTold(page);
  const isInputFocused = () => page.evaluate(() => document.activeElement.matches("input"));
  const spot = await page.locator(ITEM).nth(1).boundingBox();
  await page.mouse.move(spot.x + 20, spot.y + 20); await page.mouse.down();
  must(await isInputFocused(), "押しただけで、欄から焦点が外れた");
  await page.mouse.up();
  must(await takeTold(page) === "choose k1" && !await isInputFocused() && !await isListShown(page), "離しても、選んで閉じない");
  await page.evaluate(() => box.render({ text: "選んだ名" }));
  must(await page.inputValue(INPUT) === "選んだ名" && await takeTold(page) === "", "画面が入れた字を、打ち直しと見た");
  return "k1";
});

addCase("候補と 1 行は欄の 8px 下に、隣のボタンの下まで広がる。字を大きくしても切れず、選んだ候補が見え、ページは動かない", async (page) => {
  const seen = [];
  for (const [width, text] of [[320, 100], [320, 200], [390, 100], [390, 200], [1024, 100], [1024, 200]]) {
    const label = `幅 ${width}・字 ${text}%`;
    await page.setViewportSize({ width, height: 640 });
    const frame = await page.evaluate((text) => {
      document.documentElement.style.fontSize = `${text}%`; scrollTo(0, 50);
      box.render({ candidates, message: candidates[0].label });
      const rect = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height }; };
      const spill = (selector) => [...document.querySelectorAll(selector)].filter((e) => e.scrollWidth > e.clientWidth).length;
      return { row: rect("#row"), input: rect("input"), message: rect(".search-box__message"), list: rect(".search-box__list"), gap: parseFloat(getComputedStyle(document.documentElement).fontSize) / 2,
        low: Math.min(...[...document.querySelectorAll(".search-box__item")].map((e) => e.offsetHeight)), spill: spill(".search-box__item,.search-box__message,.search-box__list"), page: document.documentElement.scrollWidth - innerWidth };
    }, text);
    const isNear = (a, b) => Math.abs(a - b) < 1;
    must(isNear(frame.message.top - frame.row.bottom, frame.gap) && isNear(frame.list.top - frame.message.bottom, frame.gap), `${label}: 間が違う: ${JSON.stringify(frame)}`);
    must(["message", "list"].every((name) => isNear(frame[name].left, frame.row.left) && isNear(frame[name].right, frame.row.right)), `${label}: 幅が、欄と隣のボタンにそろわない: ${JSON.stringify(frame)}`);
    must(frame.input.height >= 44 && frame.low >= 44, `${label}: 押す所が 44px より低い: ${frame.low}`);
    must(frame.spill === 0 && frame.page <= 0, `${label}: 字かページが、横にはみ出す`);
    must(frame.list.height <= 640 * 0.52 + 3, `${label}: 一覧が高すぎる: ${frame.list.height}`);
    const alone = await page.evaluate(() => { box.render({ candidates }); return document.querySelector(".search-box__list").getBoundingClientRect().top - document.querySelector("#row").getBoundingClientRect().bottom; });
    must(isNear(alone, frame.gap), `${label}: 1 行が無いとき、候補が欄の下 ${alone}px に出た`);
    await page.locator(INPUT).evaluate((input) => input.focus({ preventScroll: true }));
    const before = await page.evaluate(() => scrollY);
    for (const [key, expected] of [["ArrowUp", "k19"], ["ArrowDown", "k0"]]) {
      await page.keyboard.press(key);
      const active = await page.evaluate(() => {
        const row = document.getElementById(document.querySelector("input").getAttribute("aria-activedescendant")), list = row.parentElement, r = row.getBoundingClientRect(), l = list.getBoundingClientRect();
        return { key: candidates[[...list.children].indexOf(row)].key, isInside: r.top >= l.top - 1 && r.bottom <= l.bottom + 1, scrollY };
      });
      must(active.key === expected && active.isInside && active.scrollY === before, `${label}: 選んだ候補が見えないか、ページが動いた: ${JSON.stringify(active)}`);
    }
    seen.push(`${label} → いちばん低い候補 ${frame.low}px`);
  }
  return seen.join(" ／ ");
});
