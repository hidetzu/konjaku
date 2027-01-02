// 実描画 — 残すボタン。部品だけを、外の通信も画面も無しで開く。お知らせの部品と組んだときの、押し・焦点・並びを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__save-button";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/button/button.css"><link rel="stylesheet" href="./components/save-button/save-button.css">
<style>body{margin:0;font-family:sans-serif}#row{display:flex}#row > button,#row > konjaku-save-button > button{flex:1}#far{margin-top:2000px}</style>
<div id="row"><konjaku-save-button id="host"><button class="button" id="save" type="button" aria-pressed="false" hidden><span aria-hidden="true">☆</span><span>保存</span></button></konjaku-save-button><button class="button" id="next" type="button"><span>☆</span><span>保存</span></button></div>
<div id="far"><konjaku-notice id="notice" hidden></konjaku-notice></div>
<script type="module">
  import { defineNotice } from "./components/notice/notice.js";
  import { defineSaveButton } from "./components/save-button/save-button.js";
  const byId = (id) => document.getElementById(id), told = [], host = byId("host"), notice = byId("notice");
  defineNotice(); defineSaveButton();
  let isSaved = false;
  const draw = () => host.render({ isShown: true, isSaved, mark: isSaved ? "★" : "☆" });
  // 画面が持つ、つなぎ方の見本
  host.addEventListener("press", () => { told.push("押した"); isSaved = !isSaved; draw(); notice.setStatus(isSaved ? null : { key: "save", text: "外しました", action: { label: "元に戻す" } }); });
  notice.addEventListener("press", () => { told.push("戻す"); isSaved = true; draw(); notice.setStatus(null); });
  notice.addEventListener("focuslost", () => host.focus());
  document.addEventListener("press", () => told.push("親へ上がった"));
  draw();
  globalThis.probe = { told, host, notice };
</script></html>`;

export const CASES = [{
  name: "残すボタンの部品: 押すと印が替わり、置き場所を移しても 1 回ずつ知らせる。元に戻すを押して 1 行が消えると、焦点はボタンへ戻り、画面は動かない", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) {
    await page.waitForFunction(() => globalThis.probe);
    const look = () => page.evaluate(() => { const save = document.getElementById("save"); return `${save.getAttribute("aria-pressed")} ${save.innerText.replace(/\s+/g, "")} ${globalThis.probe.told.splice(0)}`; });
    const mustBe = async (when, wanted) => { const now = await look(); must(now === wanted, `${when}: 「${now}」（「${wanted}」のはず）`); };
    const [save, next] = await Promise.all(["#save", "#next"].map((id) => page.locator(id).boundingBox()));
    must(save.width === next.width && save.height === next.height && save.y === next.y, `部品に入れたボタンだけ、並び方が違う: ${JSON.stringify([save, next])}`);
    await mustBe("はじめ", "false ☆保存 ");
    await page.click("#save"); await mustBe("押す", "true ★保存 押した");
    await page.focus("#save"); await page.evaluate(() => document.getElementById("row").append(globalThis.probe.host));
    await page.focus("#save"); await page.keyboard.press("Enter"); await mustBe("移してから、キーで押す", "false ☆保存 押した");
    await page.focus("#notice button"); const top = await page.evaluate(() => scrollY);
    must(top > 0, "ボタンが画面の外に出ていない（この検査が何も見ていない）");
    await page.keyboard.press("Enter"); await mustBe("元に戻す", "true ★保存 戻す");
    const after = await page.evaluate(() => [document.activeElement.id, document.getElementById("notice").hidden]);
    must(after.join() === "save,true", `焦点がボタンへ戻らないか、1 行が残った: ${after}`);
    return "押す → 移して押す → 元に戻す";
  },
}];
