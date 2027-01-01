// どのページでも、script が HTML に書いた順に走ること。全部の頼みがそろってから、あとに書いた物から順に届けて、届いた順に走らないことを見る。
//
// 部品は globalThis に名を置き、あとの物がそれを読む。defer と module は、同じ列に並ぶ。順が入れ替わると、画面ごと止まる。
// 始まりのファイルの中の部品も、書いた順に数える。
import { readFileSync, readdirSync } from "node:fs";
import { NEXT_BASE, must } from "../lib.mjs";

export const CASES = [];
const PUBLIC = new URL("../../../public/", import.meta.url);

const partsOf = (path) => (/\/\w+-entry\.js$/.test(path)
  ? [...readFileSync(new URL(`.${path}`, PUBLIC), "utf8").matchAll(/^import (?:(?:\* as \w+|\{ \w+(?:, \w+)* \}) from )?"(\.\/[^"]+|\.\.\/pages\/[^"]+)";$/gm)].map((m) => new URL(m[1], `${NEXT_BASE}${path}`).pathname) : []);

for (const file of readdirSync(PUBLIC).filter((f) => f.endsWith(".html"))) {
  const tags = [...readFileSync(new URL(file, PUBLIC), "utf8").replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => new URL(m[1], `${NEXT_BASE}/`).pathname);
  const parts = tags.flatMap(partsOf), written = tags.flatMap((path) => [...partsOf(path), path]);
  CASES.push({
    name: `script が、書いた順に走る（${file}）`,
    path: file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`, origin: NEXT_BASE, viewport: { width: 390, height: 664 },
    async setup(page) {
      page.errors = []; page.arrived = [];
      const waiting = new Map();   // 0 番めの、明るさを決める部品は止めない。止めると、あとの頼みが出ない
      const releaseAll = async () => { for (const path of written.toReversed()) if (waiting.has(path)) await waiting.get(path)(); };
      page.on("pageerror", (e) => page.errors.push(e.message));
      // script の load は、その script が走り終えた直後に出る
      await page.addInitScript(() => {
        globalThis.scriptsRun = [];
        document.addEventListener("load", (e) => { if (e.target instanceof HTMLScriptElement) globalThis.scriptsRun.push(new URL(e.target.src).pathname); }, true);
      });
      await page.route((u) => written.includes(u.pathname), async (route) => {
        const path = new URL(route.request().url()).pathname;
        const deliver = async () => {
          page.arrived.push(path);
          if (!parts.includes(path)) return route.fallback();
          // import で読む部品には load が来ないので、終わりに、走った印を足して返す
          const response = await route.fetch();
          await route.fulfill({ response, body: `${await response.text()}\nglobalThis.scriptsRun.push("${path}");\n` });
        };
        if (path === written[0]) return deliver();
        waiting.set(path, deliver);
        if (waiting.size === written.length - 1) await releaseAll();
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
