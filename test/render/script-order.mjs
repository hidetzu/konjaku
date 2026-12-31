// どのページでも、script が HTML に書いた順に走ること。先に書いた物ほど遅く届けて、届いた順に走らないことを見る。
//
// 部品は globalThis に名を置き、あとの物がそれを読む。defer と module は、同じ列に並ぶ。順が入れ替わると、画面ごと止まる。
import { readFileSync, readdirSync } from "node:fs";
import { NEXT_BASE, must } from "./lib.mjs";

export const CASES = [];
const PUBLIC = new URL("../../public/", import.meta.url);
const STEP = 25;   // 1 本ごとの遅れの差（ミリ秒）

for (const file of readdirSync(PUBLIC).filter((f) => f.endsWith(".html"))) {
  const written = [...readFileSync(new URL(file, PUBLIC), "utf8").replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => new URL(m[1], `${NEXT_BASE}/`).pathname);
  CASES.push({
    name: `script が、書いた順に走る（${file}）`,
    path: file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`, origin: NEXT_BASE, viewport: { width: 390, height: 664 },
    async setup(page) {
      page.errors = []; page.arrived = [];
      page.on("pageerror", (e) => page.errors.push(e.message));
      // script の load は、その script が走り終えた直後に出る
      await page.addInitScript(() => {
        globalThis.scriptsRun = [];
        document.addEventListener("load", (e) => { if (e.target instanceof HTMLScriptElement) globalThis.scriptsRun.push(new URL(e.target.src).pathname); }, true);
      });
      await page.route((u) => written.includes(u.pathname), async (route) => {
        const path = new URL(route.request().url()).pathname, i = written.indexOf(path);
        if (i > 0) await new Promise((ok) => setTimeout(ok, (written.length - i) * STEP));   // 0 番めは theme.js
        page.arrived.push(path);
        await route.fallback();
      });
    },
    async check(page) {
      await page.waitForFunction((n) => globalThis.scriptsRun.length >= n, written.length, { timeout: 15000 }).catch(() => {});
      const run = (await page.evaluate(() => globalThis.scriptsRun)).filter((p) => written.includes(p));
      must(page.arrived.join() !== written.join(), "届く順が、書いた順のまま（この検査が何も見ていない）");
      must(run.join() === written.join(), `書いた順に走っていない: ${run.join(" → ")}`);
      must(!page.errors.length, `読み込みで落ちた: ${page.errors.join(" ／ ")}`);
      return `${run.length} 本`;
    },
  });
}
