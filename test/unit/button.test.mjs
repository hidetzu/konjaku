// ボタンの見た目は components/button/button.css の 1 か所。画面の CSS が、部品の名を選んで上書きし始めていないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PUBLIC = new URL("../../public/", import.meta.url), FILE = "components/button/button.css";
const read = (f) => readFileSync(new URL(f, PUBLIC), "utf8").replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
const listFiles = (end) => readdirSync(PUBLIC, { recursive: true }).filter((f) => f.endsWith(end) && !f.startsWith("vendor/"));
const usesButton = (html) => [...html.matchAll(/\bclass="([^"]*)"/g)].some(([, names]) => names.split(/\s+/).includes("button"));

test("画面の CSS は、部品の名（.button）を選ばない", () => {
  assert.match(read(FILE), /\.button\{/, "部品の CSS を読めていない（この検査は何も見ていない）");
  assert.deepEqual(listFiles(".css").filter((f) => f !== FILE && /\.button(?![\w])/.test(read(f))), []);
});

test("ボタンを使う画面は、button.css を 1 回だけ、画面の CSS より先に読む", () => {
  const pages = listFiles(".html").filter((f) => usesButton(read(f)));
  assert.ok(pages.length >= 2, "ボタンを使う画面を見つけられていない（この検査は何も見ていない）");
  for (const f of pages) {
    const links = [...read(f).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.\/([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(links.slice(0, 2), ["pages/theme.css", FILE], f);
    assert.equal(links.filter((x) => x === FILE).length, 1, f);
  }
});

test("画面の CSS は、ボタンの中の余白を直に書かない（--button-padding に値だけを渡す）", () => {
  const names = [...new Set(listFiles(".html").flatMap((f) => [...read(f).matchAll(/\bclass="([^"]*)"/g)].map((m) => m[1].split(/\s+/)))
    .filter((x) => x.includes("button")).flat().filter((x) => !/^button(--|$)/.test(x)))];
  assert.ok(names.includes("save") && names.includes("share"), "ボタンの名を読めていない（この検査は何も見ていない）");
  const isButton = (selector) => names.includes(selector.trim().split(/[\s>+~]+/).pop().match(/^\.([\w-]+)/)?.[1]);
  const direct = listFiles(".css").filter((f) => f !== FILE).flatMap((f) => [...read(f).matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, selectors, body]) => /(?<![\w-])padding/.test(body) && selectors.split(",").some(isButton)).map(([, selectors]) => `${f} ${selectors.trim()}`));
  assert.deepEqual(direct, []);
});
