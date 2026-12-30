// 「近く」の印を、「ここ」の点と札に重ねず、方角を狂わせずに置く（public/components/near-marks/near-marks.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

let 線 = "";   // 引き出しの線（path の d）
// 印を置く計算が触る分だけの、偽の要素。大きさを返すものは無い
const 要素 = () => ({ children: [], style: {}, dataset: {}, className: "", append(...x) { this.children.push(...x); }, replaceChildren(...x) { this.children = x; },
  insertAdjacentHTML() {}, setAttribute(名, 値) { if (名 === "d") 線 = 値; }, removeAttribute() {}, querySelector: 要素, querySelectorAll: () => [要素(), 要素()] });
let 字の倍 = 1;
const { createNearMarks } = loadScript("components/near-marks/near-marks.js", {
  document: { createElement: 要素, documentElement: {} }, getComputedStyle: () => ({ fontSize: `${16 * 字の倍}px` }),
});

const 度 = (x, y) => Math.atan2(x, -y) * 180 / Math.PI, 開き = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const 重なる = (a, b) => a.左 < b.右 && b.左 < a.右 && a.上 < b.下 && b.上 < a.下;

// 地図の真ん中に「ここ」、その上に札（大きさは top-later.css の .me と .me-label）。s だけ離れた境目を 1 つ置いて、印の場所を返す
const 置く = (幅, 高, 倍, 向き, s, 浮くもの = []) => {
  字の倍 = 倍;
  const ここ = [幅 / 2, 高 / 2], t = 向き * Math.PI / 180, 点 = 9 * 倍, 横 = 16 * 倍, 縦 = 10 * 倍, 上 = ここ[1] - 24 * 倍;
  const 避ける = [{ 丸: true, 左: ここ[0] - 点, 右: ここ[0] + 点, 上: ここ[1] - 点, 下: ここ[1] + 点 }, { 左: ここ[0] - 横, 右: ここ[0] + 横, 上: 上 - 縦, 下: 上 + 縦 }];
  const root = Object.assign(要素(), { clientWidth: 幅, clientHeight: 高 });
  const 元 = { x: ここ[0] + s * Math.sin(t), y: ここ[1] - s * Math.cos(t) };
  createNearMarks(root, { label: "", onSelect() {} }).update({ ここ, 避ける, 浮くもの, 選択: null, 目印: [], 近く: [{ id: "border", 種類: "border", ...元 }] });
  const 印 = root.children[0].children[0].children[0];
  if (!印) return null;
  const x = parseFloat(印.style.left), y = parseFloat(印.style.top), 半 = 7.5 * 倍;
  const 始 = 線.match(/^M(.+?),(.+?) L/)?.slice(1).map(Number);
  return { 所: [x, y], 線の頭: 始 && Math.hypot(始[0] - ここ[0], 始[1] - ここ[1]) - 点, 見える向き: 度(x - ここ[0], y - ここ[1]), 動いた: Math.hypot(x - 元.x, y - 元.y),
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

// 縮尺 16 の地図で、北緯 24〜45 度の 1px は 2.2〜1.7m
test("境目が 0〜40m のどこに在っても、輪は「ここ」に重ならず、引き出しの線は「ここ」の丸の外から始まる", () => {
  let 引いた = 0;
  for (const m of [0, 5, 10, 20, 40]) for (const 一画素 of [1.7, 1.94, 2.2]) for (const [幅, 高] of [[320, 300], [390, 400], [1280, 800]]) for (const 倍 of [1, 2]) for (let 向き = 0; 向き < 360; 向き += 15) {
    const 何 = `${m}m・${向き} 度・幅 ${幅}・字 ${倍 * 100}%`, r = 置く(幅, 高, 倍, 向き, m / 一画素);
    assert.ok(r && !r.重, `${何}: 輪が「ここ」に重なるか、隠れた`);
    if (r.線の頭 === undefined) { assert.ok(r.動いた < 0.01, `${何}: ずらしたのに、線が無い`); continue; }
    引いた++;
    assert.ok(r.線の頭 >= 1.4, `${何}: 線が「ここ」の丸の中 ${(-r.線の頭).toFixed(1)}px から始まる`);
  }
  assert.ok(引いた > 500, `線を引いた回が ${引いた} 回しか無い（この検査が何も見ていない）`);
});

test("ずらした輪は、検索欄や出典の裏へ入らない。ずらさなくてよい輪は、裏に在っても本当の場所のまま", () => {
  const 欄 = { 左: 0, 右: 320, 上: 0, 下: 108 }, 出典 = { 左: 175, 右: 320, 上: 155, 下: 172 };   // 320px で説明を上げたときの、「ここ」（160, 150）からの近さ
  for (let 向き = 0; 向き < 360; 向き += 45) for (const s of [0.5, 5, 10]) {
    const r = 置く(320, 300, 1, 向き, s, [欄, 出典]), [x, y] = r.所;
    assert.ok(![欄, 出典].some((k) => 重なる(k, { 左: x - 7.5, 右: x + 7.5, 上: y - 7.5, 下: y + 7.5 })), `${向き} 度へ ${s}px: 裏へ入る（${x.toFixed()}, ${y.toFixed()}）`);
  }
  assert.ok(置く(320, 300, 1, 100, 60, [欄, 出典]).動いた < 0.01, "重ならない輪が動いた");
});
