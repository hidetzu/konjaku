// 地図の画面の、最初の絵が遅くならないこと。秒ではなく、描く前に待つ物の大きさと順で見る。
//
// 頭で読む CSS がそろうまで、画面は白いまま。回線は後ろのスクリプトと分け合うので、
// 1 枚が大きいと、その終わりが小さなスクリプト全部のあとになる。
// 実測（2026-12-30。390px・1.6Mbps・往復 150ms・CPU 4 倍遅く）: 1 枚が 15.0KB で約 1.1 秒、いちばん大きい物が 6KB で約 0.5 秒。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// 狭い幅（700px 未満）の最初の絵を待たせるか。広い幅だけの CSS は、待たずに描かれる。読めない条件は、待たせるほうに数える
const hold = (media) => !(parseFloat(media?.match(/^\(min-width:\s*(\d+(?:\.\d+)?)px\)$/)?.[1]) >= 700);
const read = (f) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
const html = read("index.html").replace(/<!--[\s\S]*?-->/g, "");
const content = html.indexOf('<div id="app"');
const items = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>|<script\b[^>]*>/g)].map((m) => ({
  lead: m.index < content, type: m[0].startsWith("<link") ? "css" : "js", f: m[0].match(/(?:href|src)="\.\/([^"]+)"/)?.[1], media: m[0].match(/\bmedia="([^"]*)"/)?.[1] }));
const headCss = items.filter((x) => x.lead && x.type === "css" && hold(x.media)).map((x) => x.f);

// 上限は決めた値。超えたら、開いた直後に見えない物を top-later.css へ移す
test("描く前に待つ CSS は、1 枚 8KB、合わせて 22KB まで（gzip）", () => {
  assert.ok(content > 0 && headCss.includes("pages/top.css"), "頭の CSS を読めていない（この検査は何も見ていない）");
  const weight = headCss.map((f) => [f, gzipSync(read(f)).length]);
  assert.deepEqual(weight.filter(([, n]) => n > 8000), []);
  const totalOf = weight.reduce((n, [, m]) => n + m, 0);
  assert.ok(totalOf <= 22000, `合わせて ${totalOf} バイト: ${weight.map((x) => x.join(" ")).join("、")}`);
});

test("広い幅だけの CSS は数えない。狭い幅にも効く物と、読めない条件は数える", () => {
  const tally = [undefined, "", "all", "screen", "(min-width:600px)", "(max-width:699.98px)", "(min-width:700px), (max-width:400px)", "(min-width:44rem)"];
  assert.deepEqual(tally.filter((m) => !hold(m)), []);
  assert.deepEqual(["(min-width:700px)", "(min-width: 1024px)"].filter(hold), []);
});

test("描く前に待つスクリプトは、色みを当てる 1 本だけ", () => {
  // 直に書いた script（読み込めなかったときの知らせ）は、取りに行く物が無いので数えない。CSS より前に在ることは script-order.test.mjs が見る
  assert.deepEqual(items.filter((x) => x.lead && x.type === "js" && x.f).map((x) => x.f), ["pages/theme.js"]);
});

test("あとから出る物の CSS は、画面の終わりで、どのスクリプトよりも先に読む", () => {
  assert.deepEqual(items.filter((x) => !x.lead).slice(0, 2).map((x) => x.f), ["pages/top-later.css", "vendor/vector-tile-reader.js"]);
  assert.ok(html.indexOf("pages/top-later.css") > html.indexOf('id="modes"'), "画面の途中に在る。下の帯の出るのが遅れる");
});
