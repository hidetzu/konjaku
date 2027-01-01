// 実描画 — お知らせ。部品だけを、外の通信も画面も無しで開く。マウス、焦点、押しの通り方、幅のように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__notice";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/notice/notice.css">
<style>body{margin:0;font-family:sans-serif}#ground{position:fixed;inset:0}#stack{position:fixed;left:8px;right:8px;top:100px;display:flex;flex-direction:column;align-items:center;pointer-events:none}#save{position:fixed;bottom:0}</style>
<div id="ground"></div><div id="stack"><konjaku-notice class="notice" id="notice" hidden></konjaku-notice></div><button id="save" type="button">保存</button>
<script type="module">
  import { defineNotice } from "./components/notice/notice.js";
  const byId = (id) => document.getElementById(id), told = [], notice = byId("notice");
  defineNotice();
  // 画面が持つ、つなぎ方の見本
  notice.addEventListener("press", ({ detail }) => { told.push("押した " + detail.key); notice.drop(detail.key); });
  notice.addEventListener("focuslost", () => { told.push("焦点が消えた"); byId("save").focus(); });
  document.addEventListener("pointerover", ({ target }) => notice.notePointerOver(target));
  document.addEventListener("visibilitychange", () => notice.notePageHidden(document.hidden));
  byId("ground").addEventListener("click", () => told.push("下の地図"));
  globalThis.probe = { told, notice };
</script></html>`;

export const CASES = [];
const addCase = (name, check) => CASES.push({
  name: `お知らせの部品: ${name}`, path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) { await page.waitForFunction(() => globalThis.probe); return check(page); },
});
const push = (page, ...notices) => page.evaluate((notices) => notices.forEach((notice) => globalThis.probe.notice.push(notice)), notices);
const takeTold = (page) => page.evaluate(() => globalThis.probe.told.splice(0).join());
const isShown = (page) => page.locator("#notice").isVisible();
const waitForText = (page, text) => page.waitForFunction((text) => { const el = document.getElementById("notice"); return (el.hidden ? "" : el.innerText.trim()) === text; }, text, { timeout: 5000 })
  .catch(() => { throw new Error(`「${text}」にならない`); });
const SHORT = 400, undo = { key: "save", text: "外しました", action: { label: "元に戻す" }, duration: SHORT };

addCase("マウスを載せているあいだは、中身が替わっても閉じず、離すと閉じる", async (page) => {
  await push(page, { ...undo, duration: 5000 });
  const box = await page.locator("#notice").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await push(page, { ...undo, text: "戻せませんでした" }); await page.waitForTimeout(SHORT * 3);
  must(await isShown(page), "載せているのに閉じた");
  await page.mouse.move(5, 5);
  await waitForText(page, "");
  return `${SHORT}ms の物が、${SHORT * 3}ms のあいだ残る`;
});

addCase("焦点が在るあいだは閉じない。押して消えると、焦点は画面が決めた所へ移り、次が出て時間で閉じる", async (page) => {
  await push(page, { ...undo, duration: 5000 }, { key: "here", text: "取れません", duration: SHORT });
  await page.focus("#notice button"); await push(page, undo); await page.waitForTimeout(SHORT * 3);
  must(await isShown(page) && await takeTold(page) === "", "焦点が在るのに、閉じたか、何かを知らせた");
  await page.keyboard.press("Enter");
  must(await page.evaluate(() => document.activeElement.id) === "save", "焦点が、どこにも無くなった");
  must(await takeTold(page) === "押した save,焦点が消えた", "押したことと、焦点が消えたことを、1 回ずつ知らせない");
  await waitForText(page, "取れません"); await waitForText(page, "");
  must(await page.evaluate(() => document.activeElement.id) === "save", "閉じただけで、焦点が動いた");
  return "ボタン → 保存";
});

addCase("字だけなら押しは下へ通り、押せる物が在れば受ける。字を大きくしても、はみ出さず、押す所は 44px を割らない", async (page) => {
  const LONG = "現在地を取得できませんでした。地図から選んだ場所を表示しています", seen = [];
  for (const [width, text] of [[320, 100], [320, 200], [1024, 200]]) for (const action of [undefined, { label: "保存した場所を見る →", href: "#x" }, { label: "元に戻す" }]) {
    const label = `幅 ${width}・字 ${text}%・${action?.label ?? "字だけ"}`;
    await page.setViewportSize({ width, height: 640 });
    await page.evaluate((text) => { document.documentElement.style.fontSize = `${text}%`; globalThis.probe.notice.clear(); }, text);
    await push(page, { key: "save", text: LONG, action, duration: 60000 }); await takeTold(page);
    const r = await page.evaluate(() => {
      const el = document.getElementById("notice"), box = el.getBoundingClientRect(), control = el.querySelector(".notice__action")?.getBoundingClientRect();
      return { left: box.left, right: box.right, height: box.height, spill: el.scrollWidth - el.clientWidth, control: control && { left: control.left, right: control.right, width: control.width, height: control.height } };
    });
    must(r.left >= 8 && r.right <= width - 8 && r.spill <= 0 && (!r.control || (r.control.left >= r.left && r.control.right <= r.right)), `${label}: はみ出した: ${JSON.stringify(r)}`);
    must(!action || (r.control.height >= 44 && r.control.width >= 44), `${label}: 押す所が 44px より小さい: ${JSON.stringify(r.control)}`);
    const spot = await page.locator("#notice span").boundingBox();
    await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
    const told = await takeTold(page);
    must(told.includes("下の地図") === !action, `${label}: 字を押したときの受け手が違う: ${told}`);
    await page.mouse.move(5, 5);
    seen.push(`${label} ${r.height.toFixed()}px`);
  }
  return seen.join(" ／ ");
});
