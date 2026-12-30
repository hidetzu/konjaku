// 凡例にどの区分を出すか（public/legend.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const 凡例 = loadScript("legend.js").KonjakuLegend;
const 選ぶ = (...渡す) => { const r = 凡例.選ぶ(...渡す); return { 出す: [...r.出す], 残り: r.残り }; };
const 広さ = new Map([["台地", 5], ["氾濫平野", 9], ["旧河道", 1], ["砂州", 7]]);

test("足元の区分が先頭で、残りは広い順", () => {
  assert.deepEqual(選ぶ(広さ, "旧河道", 3), { 出す: ["旧河道", "氾濫平野", "砂州"], 残り: 1 });
  assert.deepEqual(選ぶ(広さ, "旧河道", 1), { 出す: ["旧河道"], 残り: 3 });
  assert.deepEqual(選ぶ(広さ, "旧河道"), { 出す: ["旧河道", "氾濫平野", "砂州", "台地"], 残り: 0 });
});

test("足元の区分が分からないか、地図に映っていなければ、広い順だけ", () => {
  for (const 足元 of [null, undefined, "海"]) assert.deepEqual(選ぶ(広さ, 足元, 2), { 出す: ["氾濫平野", "砂州"], 残り: 2 });
});

test("広さが同じなら、渡された順", () => {
  assert.deepEqual(選ぶ([["い", 3], ["ろ", 3], ["は", 3]], null, 3).出す, ["い", "ろ", "は"]);
  assert.deepEqual(選ぶ([["い", 3], ["ろ", 3], ["は", 3]], "は", 2), { 出す: ["は", "い"], 残り: 1 });
});

test("1 つも無ければ、何も出さず、残りも 0", () => {
  assert.deepEqual(選ぶ(new Map(), "台地", 3), { 出す: [], 残り: 0 });
});

test("区分の数、足元、出せる数をどう替えても、足元が先頭で、消えた区分が無い", () => {
  for (let 種 = 0; 種 <= 8; 種++) for (let 足元 = -1; 足元 < 種; 足元++) for (let 数 = 1; 数 <= 9; 数++) for (let 回 = 0; 回 < 5; 回++) {
    const 元 = Array.from({ length: 種 }, (_, i) => [`区分${i}`, (i * 7 + 回 * 3) % 4]), 前 = JSON.stringify(元);
    const { 出す, 残り } = 選ぶ(元, 足元 < 0 ? null : `区分${足元}`, 数);
    if (足元 >= 0) assert.equal(出す[0], `区分${足元}`);
    assert.equal(出す.length, Math.min(種, 数));
    assert.equal(出す.length + 残り, 種);
    assert.equal(new Set(出す).size, 出す.length);
    assert.equal(JSON.stringify(元), 前, "渡した並びを変えた");
    const 量 = 出す.slice(足元 < 0 ? 0 : 1).map((名) => 元.find(([k]) => k === 名)[1]);
    assert.deepEqual(量, [...量].sort((a, b) => b - a));
  }
});

const publicDir = new URL("../../public/", import.meta.url), readPublic = (f) => readFileSync(new URL(f, publicDir), "utf8");
const classNames = [...new Set(Object.values(JSON.parse(readPublic("data/landform.json")).codes))];

test("どの区分にも土地の種類が在り、その色が theme.css に在る", () => {
  const css = readPublic("theme.css");
  for (const className of classNames) {
    const kind = 凡例.種類(className);
    assert.ok(kind, `${className} の種類が無い`);
    assert.match(css, new RegExp(`--land-${kind}:#[0-9a-f]{6};`));
  }
  assert.equal(凡例.種類("無い区分"), null);
});

test("水に関わる区分は、判定（verify.js の WATERY）と同じ", () => {
  const wateryNames = [...readPublic("verify.js").match(/const WATERY = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(wateryNames.length > 5);
  for (const className of classNames) assert.equal(/water$/.test(凡例.種類(className)), wateryNames.includes(className), className);
});
