// 実描画 — 色の意味の部品。部品だけを、外の通信も画面も無しで開く。折り返しのように、本物のブラウザでないと分からない物だけを見る。
import { NEXT_BASE, must } from "./lib.mjs";

const path = "/__color-legend";
const HTML = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>部品</title><link rel="stylesheet" href="./pages/theme.css"><link rel="stylesheet" href="./components/color-legend/color-legend.css">
<style>body{margin:0;font-family:sans-serif}</style>
<div id="box"><ul class="color-legend" id="small"></ul><ul class="color-legend color-legend--list" id="full"></ul></div>
<script type="module">
  import { createColorLegend } from "./components/color-legend/color-legend.js";
  const rows = [{ color: "#5f9458", label: "後背低地･湿地（ここ）、氾濫平野・海岸平野、凹地・浅い谷", isCurrent: true }, { color: "#df830a", label: "台地･段丘" }, { color: "rgb(147,200,254)", label: "とても長くて途中に区切りの無い名前の区分" }];
  const legends = [small, full].map((el) => createColorLegend(el));
  globalThis.show = (count) => legends.forEach((legend) => legend.render(rows.slice(0, count)));
</script></html>`;

export const CASES = [{
  name: "色の意味の部品: 名の途中と（ここ）の中では折らず、狭くても、はみ出さない。強める行は、枠と字の太さでも分かる", path, origin: NEXT_BASE, viewport: { width: 390, height: 640 },
  setup: (page) => page.route(NEXT_BASE + path, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HTML })),
  async check(page) {
    await page.waitForFunction(() => globalThis.show);
    const seen = [];
    for (const [width, text] of [[358, 100], [160, 100], [130, 100], [260, 200]]) {
      const lists = await page.evaluate(([width, text]) => {
        const box = document.getElementById("box");
        document.documentElement.style.fontSize = `${text}%`; box.style.width = `${width}px`;
        globalThis.show(3);
        return ["small", "full"].map((id) => ({ id, rows: [...document.getElementById(id).children].map((row) => {
          const [swatch, label] = row.children, node = label.firstChild, range = document.createRange(), lines = [];
          for (let i = 0; i < node.length; i++) {
            range.setStart(node, i); range.setEnd(node, i + 1);
            const { top } = range.getClientRects()[0], last = lines.at(-1);
            if (last && Math.abs(last.top - top) < 2) last.text += node.data[i]; else lines.push({ top, text: node.data[i] });
          }
          range.setStart(node, 0); range.setEnd(node, 1);
          const first = range.getBoundingClientRect(), mark = swatch.getBoundingClientRect(), style = getComputedStyle(label);
          return { lines: lines.map((line) => line.text), spill: Math.max(row.getBoundingClientRect().right, label.getBoundingClientRect().right) - box.getBoundingClientRect().right,
            offCenter: (mark.top + mark.bottom - first.top - first.bottom) / 2, mark: mark.width, paint: getComputedStyle(swatch).backgroundColor, border: parseFloat(getComputedStyle(swatch).borderTopWidth), weight: Number(style.fontWeight), color: style.color };
        }) }));
      }, [width, text]);
      for (const { id, rows } of lists) {
        const label = `幅 ${width}・字 ${text}%・${id}`, [current, plain, long] = rows;
        must(rows.every((row) => row.spill <= 0.5), `${label}: はみ出した: ${JSON.stringify(rows)}`);
        // 折ってよいのは、点や「、」「）」のあとと、「（」の前だけ
        must(current.lines.every((line, i) => i === current.lines.length - 1 || /[･・、）]$/.test(line) || current.lines[i + 1].startsWith("（")), `${label}: 名の途中で折れた: ${current.lines.join("｜")}`);
        must(current.lines.some((line) => line.includes("（ここ）")), `${label}: （ここ）の途中で折れた: ${current.lines.join("｜")}`);
        must(rows.map((row) => row.paint).join() === "rgb(95, 148, 88),rgb(223, 131, 10),rgb(147, 200, 254)", `${label}: 四角の色が違う: ${rows.map((row) => row.paint)}`);
        must(rows.every((row) => row.mark > 0 && Math.abs(row.offCenter) <= 1.5), `${label}: 四角が、1 行目の真ん中に無い: ${rows.map((row) => row.offCenter)}`);
        must(current.border === 2 && plain.border === 1 && current.weight >= 700 && plain.weight < 700 && current.color !== plain.color, `${label}: 強める行の見た目が違う: ${JSON.stringify([current, plain])}`);
        seen.push(`${label} ${current.lines.length} 行・長い名 ${long.lines.length} 行`);
      }
    }
    must(await page.evaluate(() => { globalThis.show(0); return document.getElementById("box").getBoundingClientRect().height; }) === 0, "空なのに、場所を取った");
    return seen.join(" ／ ");
  },
}];
