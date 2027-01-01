// 実描画 — はじめに読む部品が 1 つでも届かなければ、画面を動かさず「画面を読み込めませんでした。読み直す」と出し、押すと元に戻ること。
//
// 字と置き場所は test/unit/script-order.test.mjs が見る。字を無害にする部品（escape-html.js）が届かないときは esc-missing.mjs。
import { NEXT_BASE, must } from "../lib.mjs";

export const CASES = [];

// 画面を開く前に、当たるファイルを止める。戻すときは page.isBlocked を false にする
export const block = async (page, isTarget) => {
  page.isBlocked = true; page.blocked = 0;
  await page.route((u) => u.origin === NEXT_BASE && isTarget(u.pathname), (r) => { if (!page.isBlocked) return r.fallback(); page.blocked++; return r.abort(); });
};
const look = (page) => page.evaluate(() => {
  const said = document.getElementById("loadFailed"), button = document.getElementById("loadAgain"), r = button.getBoundingClientRect();
  return { isShown: said.checkVisibility(), text: said.innerText.replace(/\s+/g, ""), width: r.width, height: r.height,
    isOnTop: button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), isStarted: "started" in document.documentElement.dataset };
});
// 知らせが出ていて、画面の部品が動いていない。押すと、読み込み直す
export const checkNotice = async (page, { hasCss = true } = {}) => {
  must(page.blocked > 0, "止めるはずのファイルを止めていない（この検査が何も見ていない）");
  const seen = await look(page);
  must(seen.isShown && seen.text === "画面を読み込めませんでした。読み直す", `知らせが出ないか、字が違う: ${JSON.stringify(seen)}`);
  must(!seen.isStarted && seen.isOnTop, `画面が動いているか、「読み直す」が隠れている: ${JSON.stringify(seen)}`);
  must(!hasCss || (seen.width >= 44 && seen.height >= 44), `「読み直す」が 44px に足りない: ${JSON.stringify(seen)}`);
  page.isBlocked = false;
  await page.click("#loadAgain");
};
const answered = async (page) => {
  await page.waitForFunction(() => { const t = document.getElementById("gloss")?.textContent.trim() ?? ""; return t.length > 2 && !t.endsWith("調べています"); }, null, { timeout: 20000 })
    .catch(() => { throw new Error("「読み直す」を押しても、答えが出ない"); });
  must(!(await look(page)).isShown, "画面が動いているのに、知らせが残っている");
  return page.locator("#gloss").textContent();
};
const add = (name, path, isTarget, { width = 390, ...options }, check) => CASES.push({ name, path, origin: NEXT_BASE, viewport: { width, height: 664 },
  setup: (page) => block(page, isTarget), check: async (page) => { await checkNotice(page, options); return check(page); } });

// メニューは、無くてもほかは動けるはずの物。「1 つでも」が、いちばん破れやすい所で見る
add("メニューの部品だけが届かなくても、地図画面を動かさずに知らせを出し、「読み直す」で戻る", "/", (p) => p === "/pages/connect-header.js", {}, answered);
add("JS も CSS も 1 つも届かなくても、くわしく画面で知らせが読めて、「読み直す」で戻る", "/deep?ll=35.6717,139.7996", (p) => /\.(js|css)$/.test(p), { hasCss: false }, answered);
// 荷物は URL の # から後ろに載っている。読み込み直しで消えると、受け取れない
const parcel = "1" + Buffer.from(JSON.stringify([[35.64, 139.79, "東雲", "低地", 1]])).toString("base64url");
add("受け取り画面を読み込めなくても、「読み直す」で、リンクの荷物をそのまま受け取れる", `/take#${parcel}`, (p) => p === "/infra/saved/saved-places.js", {}, async (page) => {
  await page.waitForURL((u) => u.pathname === "/saved", { timeout: 20000 }).catch(() => { throw new Error("「読み直す」を押すと、荷物が消えた"); });
  const name = page.locator("#listItems .list__name").first();
  await name.waitFor({ timeout: 20000 });
  must((await name.textContent()).includes("東雲"), "受け取った場所が、一覧に無い");
  return name.textContent();
});
// 読み込み直すと、来た元が今昔自身になり、戻る道が「← ひとつ前へ」に替わって、開く前のページへ出ていく（Chromium・WebKit）。来た元を付けずに読み込み直す
add("くわしく画面を直に開いた人が、「読み直す」のあとに戻る道を押しても、今昔の外へ出ずに地図へ行く", "/deep?ll=35.6717,139.7996", (p) => p === "/pages/connect-header.js", { width: 1280 }, async (page) => {
  await answered(page);
  const text = await page.locator("#back").textContent();
  await page.click("#back");
  await page.waitForURL((u) => u.origin === NEXT_BASE && u.pathname === "/", { timeout: 10000 }).catch(() => { throw new Error(`「${text}」を押すと、地図でない所へ行く: ${page.url()}`); });
  return text;
});
