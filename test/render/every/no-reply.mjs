// 返事が来ないときの検査。受け取り・保存一覧・くわしくの、待たされたあとの出方を見る。
import { NEXT_BASE, must } from "../lib.mjs";
import { TOYOSU, SP, waitFor, whenShown, PC } from "../lib-page.mjs";
import { handoffEndpoint, lowerLimit } from "../lib-saved.mjs";

export const CASES = [];
const doesNotCome = [
  ["合言葉の受け取りは、合言葉を残し、押し直すと受け取れる", "/take", async (page) => {
    let heard = 0;
    await page.route("**/api/handoff/*", (r) => (++heard === 1 ? undefined : r.fallback()));
    const handoffCode = await page.evaluate(async () => {
      const pointList = [{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1 }];
      const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: await KonjakuSaved.toText(pointList, null) }) });
      return (await res.json()).code;
    });
    await page.locator("#recvIn").fill(handoffCode);
    await page.locator("#recvGo").click();
    await waitFor(page, () => document.getElementById("recvSaid").checkVisibility(), "受け取れなかった知らせ");
    const r = await page.evaluate(() => ({ notice: document.getElementById("recvSaid").textContent, field: document.getElementById("recvIn").value,
      buttons: document.getElementById("recvGo").textContent, pressable: !document.getElementById("recvGo").matches(":disabled, [aria-disabled]"), target: document.activeElement.id,
      steps: document.getElementById("recvAgain").checkVisibility(), itemCount: KonjakuSaved.load(localStorage).list.length, limit: __limit, convention: KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS }));
    must(/受け取れませんでした/.test(r.notice) && r.field === handoffCode && r.buttons === "受け取る" && r.pressable && r.target === "recvGo" && !r.steps && r.itemCount === 0,
      `合言葉を残していないか、押し直せない: ${JSON.stringify(r)}`);
    must(r.limit.includes(r.convention), `待つ上限が、決めた秒でない: ${r.limit}`);
    await page.locator("#recvGo").click();
    await page.waitForURL(/\/saved/, { timeout: 15000 });
    await whenShown(page, () => document.querySelectorAll("#listItems a").length === 1);
    must(heard === 2, `聞いた回数が 2 でない: ${heard}`);
    return `${r.notice} → 押し直して 1 件`;
  }],
  ["合言葉を出す側は、出せなかったと言い、もう一度押せる", "/saved", async (page) => {
    let heard = 0;
    await page.route("**/api/handoff", (r) => (++heard === 1 ? undefined : r.fallback()));
    await page.locator("#crossDev").click(); await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeNote").textContent === KonjakuAnswer.SHARE.cannotIssue, "出せなかった知らせ");
    const limit = await page.evaluate(() => __limit.includes(KonjakuStatic.HANDOFF_CODE_TIMEOUT_MS));
    must(limit, "待つ上限が、決めた秒でない");
    await page.locator("#byCode").click();
    await waitFor(page, () => document.getElementById("codeWord").checkVisibility(), "合言葉");
    return "出せなかったと言い、押し直すと出る";
  }],
  ["読み物の地盤と揺れは、読み込めなかったと言う", `/deep?${TOYOSU}`, async (page) => {
    await waitFor(page, () => document.querySelectorAll("#groundSec:not([hidden]) .why__none").length === 2, "地盤と揺れの、読めなかった字");
    const r = await page.evaluate(() => [...document.querySelectorAll("#groundSec .why__none")].map((e) => e.textContent));
    must(r.every((t) => t.includes("うまく読み込めませんでした")), `字が違う: ${r}`);
    return r.join(" ／ ");
  }],
  ["一覧の右の読み物は、開けなかったと言い、もう一度開ける", "/saved", async (page) => {
    await waitFor(page, () => document.querySelector("#reader .reader__miss button")?.checkVisibility(), "開けなかった知らせ");
    return page.evaluate(() => document.querySelector("#reader .reader__miss p").textContent);
  }, PC],
];
for (const [name, path, check, viewport = SP] of doesNotCome) CASES.push({
  name: `返事が来ないとき、${name}`, path, origin: NEXT_BASE, viewport,
  async setup(page) {
    await handoffEndpoint(page);
    await page.route((u) => /j-shis\.bosai\.go\.jp/.test(u.href), () => {});
    if (viewport === PC) await page.route((u) => u.pathname === "/deep", () => {});
    if (path === "/saved") await page.addInitScript(() => localStorage.getItem("konjaku-next-saved-v1")
      ?? localStorage.setItem("konjaku-next-saved-v1", JSON.stringify([{ lat: 35.6553, lon: 139.7967, name: "豊洲", value: "旧水部", at: 1788000000000 }])));
    await lowerLimit(page);
  },
  check,
});
