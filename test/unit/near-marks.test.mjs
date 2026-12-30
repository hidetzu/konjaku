// 「近く」の印を、「ここ」の点と札に重ねず、方角を狂わせずに置く（public/components/near-marks/near-marks.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { 読み込む } from "./lib.mjs";

// 印を置く計算が触る分だけの、偽の要素。大きさを返すものは無い
const 要素 = () => ({ children: [], style: {}, dataset: {}, className: "", append(...x) { this.children.push(...x); }, replaceChildren(...x) { this.children = x; },
  insertAdjacentHTML() {}, setAttribute() {}, removeAttribute() {}, querySelector: 要素, querySelectorAll: () => [要素(), 要素()] });
let 字の倍 = 1;
const { createNearMarks } = 読み込む("components/near-marks/near-marks.js", {
  document: { createElement: 要素, documentElement: {} }, getComputedStyle: () => ({ fontSize: `${16 * 字の倍}px` }),
});

const 度 = (x, y) => Math.atan2(x, -y) * 180 / Math.PI, 開き = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const 重なる = (a, b) => a.左 < b.右 && b.左 < a.右 && a.上 < b.下 && b.上 < a.下;

// 地図の真ん中に「ここ」、その上に札（大きさは top-later.css の .me と .me-label）。s だけ離れた境目を 1 つ置いて、印の場所を返す
const 置く = (幅, 高, 倍, 向き, s) => {
  字の倍 = 倍;
  const ここ = [幅 / 2, 高 / 2], t = 向き * Math.PI / 180, 点 = 9 * 倍, 横 = 16 * 倍, 縦 = 10 * 倍, 上 = ここ[1] - 24 * 倍;
  const 避ける = [{ 左: ここ[0] - 点, 右: ここ[0] + 点, 上: ここ[1] - 点, 下: ここ[1] + 点 }, { 左: ここ[0] - 横, 右: ここ[0] + 横, 上: 上 - 縦, 下: 上 + 縦 }];
  const root = Object.assign(要素(), { clientWidth: 幅, clientHeight: 高 });
  const 元 = { x: ここ[0] + s * Math.sin(t), y: ここ[1] - s * Math.cos(t) };
  createNearMarks(root, { label: "", onSelect() {} }).update({ ここ, 避ける, 選択: null, 目印: [], 近く: [{ id: "border", 種類: "border", ...元 }] });
  const 印 = root.children[0].children[0].children[0];
  if (!印) return null;
  const x = parseFloat(印.style.left), y = parseFloat(印.style.top), 半 = 7.5 * 倍;
  return { 見える向き: 度(x - ここ[0], y - ここ[1]), 動いた: Math.hypot(x - 元.x, y - 元.y),
    重: 避ける.some((k) => 重なる(k, { 左: x - 半, 右: x + 半, 上: y - 半, 下: y + 半 })) };
};

test("近くの印は、どの幅・字の大きさ・方角でも、「ここ」に重ならず、本当の方角からも言う方角からも 45 度より狂わない", () => {
  let 動かした = 0;
  for (const [幅, 高] of [[320, 300], [390, 400], [1280, 800]]) for (const 倍 of [1, 1.5, 2]) for (const s of [3, 6, 10, 20, 35]) for (let k = 0; k < 36; k++) {
    const 向き = k * 10, 言う = Math.round(向き / 45) * 45, 何 = `幅 ${幅}・字 ${倍 * 100}%・${向き} 度へ ${s}px`, r = 置く(幅, 高, 倍, 向き, s);
    assert.ok(r, `${何}: 印が隠れた`);
    assert.ok(!r.重, `${何}: 「ここ」に重なる`);
    assert.ok(開き(r.見える向き, 向き) <= 45.1, `${何}: 本当の方角から ${開き(r.見える向き, 向き).toFixed()} 度`);
    assert.ok(開き(r.見える向き, 言う) <= 45.1, `${何}: 言う方角から ${開き(r.見える向き, 言う).toFixed()} 度`);
    assert.ok(r.動いた <= 48 * 倍 + 0.1, `${何}: ${r.動いた.toFixed()}px 動いた`);
    if (r.動いた > 1) 動かした++;
  }
  assert.ok(動かした > 300, `ずらした印が ${動かした} 個しか無い（この検査が何も見ていない）`);
});
