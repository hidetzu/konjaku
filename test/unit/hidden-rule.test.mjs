// hidden の付いた物を隠すのは、theme.css の 1 行だけ。どの画面もそれを読み、同じ指定が散らばり直していないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PUBLIC = new URL("../../public/", import.meta.url), THEME = "pages/theme.css";
const read = (f) => readFileSync(new URL(f, PUBLIC), "utf8").replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, "");
const listFiles = (end) => readdirSync(PUBLIC, { recursive: true }).filter((f) => f.endsWith(end) && !f.startsWith("vendor/"));
const css = listFiles(".css");

test("隠す指定は theme.css に 1 つだけ在り、!important はほかに無い", () => {
  assert.equal(read(THEME).match(/(?<=^|\})\s*\[hidden\]\{display:none !important\}/gm)?.length, 1);
  assert.deepEqual(css.filter((f) => /!\s*important/.test(read(f).replace("[hidden]{display:none !important}", ""))), []);
});

// 部品は外に頼らず単体で開けるように、自分の分を持つ
test("画面の CSS に、同じ指定が戻っていない", () => {
  const own = css.filter((f) => f !== THEME && !f.startsWith("components/"));
  assert.ok(own.length > 5, "画面の CSS を読めていない（この検査は何も見ていない）");
  const hides = (selector) => /\[hidden\]$/.test(selector.trim());
  assert.deepEqual(own.flatMap((f) => [...read(f).matchAll(/([^{};]+)\{\s*display:\s*none;?\s*\}/g)]
    .filter(([, selectors]) => selectors.split(",").some(hides)).map(([, selectors]) => `${f} ${selectors.trim()}`)), []);
});

test("どの画面も theme.css を読む", () => {
  const pages = listFiles(".html");
  assert.ok(pages.length > 5, "画面を読めていない（この検査は何も見ていない）");
  assert.deepEqual(pages.filter((f) => !/<link rel="stylesheet" href="\.?\/pages\/theme\.css">/.test(read(f))), []);
});
