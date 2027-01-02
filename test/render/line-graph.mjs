// 実描画 — 1 本の線のグラフ。部品だけを、外の通信も画面も無しで開く。本物の字の幅で重ならないことと、幅の合図を見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__line-graph";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/line-graph/line-graph.css">
<style>body{margin:12px;background:var(--bg);font-family:"Noto Sans JP",sans-serif}</style><konjaku-line-graph></konjaku-line-graph>
<script type="module">
  import { defineLineGraph } from "./components/line-graph/line-graph.js";
  defineLineGraph(); document.body.dataset.ready = "";
</script></html>`;
// どれも、ありそうな中でいちばん長い字
const WORDS = { ticks: [-10, 0, 1, 500, 1000], here: "ここ -1234.56m", mark: "ここから急に低くなる", gap: "細かい標高の資料が無い", band: "水部、河川敷・浜", ends: ["北東 1,400m", "南西 1,400m"] };
const graphOf = ({ ticks, here, mark, gap, band, ends }, hereX) => {
  const line = (from, to) => Array.from({ length: (to - from) / 5 + 1 }, (_, i) => ({ x: from + i * 5, y: 500 + 480 * Math.sin((from + i * 5) / 90) }));
  return { range: { left: -700, right: 700, bottom: -50, top: 1000 }, lines: [line(-700, -300), line(200, 700)], gaps: [{ from: -300, to: 200, label: gap }], here: { x: hereX, y: null, label: here }, ends: { left: ends[0], right: ends[1] },
    ticks: ticks.map((y) => ({ y, label: `${y.toLocaleString("en")}m`, isStrong: y === 0 })), marks: [{ from: hereX + 20, to: hereX + 60, label: mark }], label: "読み上げの 1 文",
    bands: [{ from: -700, to: -400, color: "var(--land-fan)", label: band }, { from: -400, to: 700, color: "var(--land-terrace)", label: band }] };
};

export const CASES = [{
  name: "線のグラフの部品: いちばん長い字でも、どの幅と字の大きさでも、字が重ならず、枠から出ない", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) {
    await page.waitForSelector("body[data-ready]", { state: "attached" }); await page.evaluate(() => document.fonts.ready);
    let count = 0;
    for (const width of [320, 390, 1280]) for (const size of ["100%", "200%"]) for (const hereX of [-700, -250, 0, 640]) {
      await page.setViewportSize({ width, height: 640 });
      const seen = await page.evaluate(([graph, size]) => {
        document.documentElement.style.fontSize = size; const host = document.querySelector("konjaku-line-graph"); host.show(graph);
        const frame = host.getBoundingClientRect(), boxes = [...host.querySelectorAll("text")].map((text) => ({ text: text.textContent, box: text.getBoundingClientRect() })), faults = [];
        const line = host.querySelector(".line-graph__here-line").getBoundingClientRect(), isApart = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 4 || b.bottom <= a.top + 4;   // 字の箱は、上下に 2px ずつ、字より大きい
        boxes.forEach(({ text, box }, i) => {
          if (box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top - 3 || box.bottom > frame.bottom + 3) faults.push(`枠の外: ${text}`);
          if (!isApart(box, { left: line.left - 1, right: line.right + 1, top: line.top, bottom: line.bottom })) faults.push(`「ここ」の線の上: ${text}`);
          for (const other of boxes.slice(i + 1)) if (!isApart(box, other.box)) faults.push(`重なる: ${text}・${other.text}`);
        });
        return { faults, texts: boxes.map(({ text }) => text), scrolls: document.documentElement.scrollWidth > innerWidth };
      }, [graphOf(WORDS, hereX), size]);
      must(!seen.faults.length && !seen.scrolls, `${width}px・字 ${size}・ここ ${hereX}: ${JSON.stringify(seen)}`);
      for (const text of [WORDS.here, WORDS.mark, ...WORDS.ends, "0m"]) must(seen.texts.includes(text), `${width}px・字 ${size}・ここ ${hereX}: 「${text}」が出ていない`);
      count++;
    }
    return `${count} 通り`;
  },
}, {
  name: "線のグラフの部品: 幅や字の大きさが替わる、隠して見せる、付け直すのあと、幅に合わせて描き直す。読み上げは 1 枚の絵", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) {
    await page.waitForSelector("body[data-ready]", { state: "attached" });
    const fits = async (name, operate) => {
      await page.evaluate(operate);
      await page.waitForFunction(() => {
        const host = document.querySelector("konjaku-line-graph"), pictures = host.querySelectorAll("svg[role=img]"), picture = pictures[0]?.getBoundingClientRect(), { fontSize } = getComputedStyle(host);
        return pictures.length === 1 && picture.width === host.clientWidth && host.clientWidth > 0 && picture.bottom <= host.getBoundingClientRect().bottom + 1 && picture.height > parseFloat(fontSize) * 12;
      }, null, { timeout: 5000 }).catch(() => { throw new Error(`${name}: 幅に合わせて描いていない`); });
    };
    await page.evaluate((graph) => { globalThis.graph = graph; document.querySelector("konjaku-line-graph").show(graph); }, graphOf(WORDS, 0));
    await fits("初め", () => {});
    await page.setViewportSize({ width: 700, height: 640 }); await fits("広げた", () => {});
    await fits("字を 2 倍", () => { document.documentElement.style.fontSize = "200%"; });
    await fits("隠したまま渡して見せた", () => { const host = document.querySelector("konjaku-line-graph"); host.hidden = true; host.show({ ...globalThis.graph, label: "次の 1 文" }); host.hidden = false; });
    await fits("外して、狭い所へ付け直した", () => { const host = document.querySelector("konjaku-line-graph"); host.remove(); const box = document.createElement("div"); box.style.width = "320px"; box.append(host); document.body.append(box); });
    const image = page.getByRole("img", { name: "次の 1 文" }); must(await image.count() === 1, "読み上げの 1 文が、絵の名になっていない");
    const tree = await page.locator("body").ariaSnapshot(); must(tree.trim() === '- img "次の 1 文"', `絵の中の字も、別に読まれる: ${tree}`);
    must(await page.evaluate(() => { const host = document.querySelector("konjaku-line-graph"); host.clear(); return host.childElementCount === 0; }), "消したのに、残っている");
    return "5 通り";
  },
}];
