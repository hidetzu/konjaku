// 地図の上に浮く物の、高さの計算。数は、縦 800 の地図を、画面の上から 50 の所に置いた形。
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutMap, saveBottom, placeDeepButton, sizeEraBar } from "../../public/map/map-layout.js";

const box = (top, height, left = 0, right = 400) => ({ top, bottom: top + height, left, right, height, width: right - left });
const NONE = box(0, 0, 0, 0);
const layout = (more) => layoutMap({ isNarrow: true, map: box(50, 800), floating: [], searchBottom: 110, dot: box(300, 24), label: NONE, pinHeight: 44, ...more });

test("印の高さ: 板が無ければ、縦の真ん中。高さが 0 の物も、無いのと同じ", () => {
  assert.deepEqual(layout(), { aimY: 400, coveredTop: 60 });
  assert.equal(layout({ floating: [box(300, 0)] }).aimY, 400);
});

test("印の高さ: 板が半分より低ければ真ん中のまま、高ければ、板の上端から 36 上", () => {
  assert.equal(layout({ floating: [box(700, 150)] }).aimY, 400);
  assert.equal(layout({ floating: [box(350, 500)] }).aimY, 350 - 50 - 36);
});

test("印の高さ: いちばん上の物を避ける。真ん中の 24 px の内に掛からない物は、避けない", () => {
  assert.equal(layout({ floating: [box(450, 400), box(350, 40)] }).aimY, 264);
  assert.equal(layout({ floating: [box(450, 400), box(350, 40, 0, 176)] }).aimY, 364);
  assert.equal(layout({ floating: [box(450, 400), box(350, 40, 224, 400)] }).aimY, 364);
  assert.equal(layout({ floating: [box(450, 400), box(350, 40, 0, 177)] }).aimY, 264);
});

test("印の高さ: 字が大きくて検索欄に届くときは、見えている所に、札と押せる所が並ぶように置く", () => {
  // 見えている所は 60 から 160。札は丸の真ん中から 72 上まで、押せる所は 22 下まで
  const { aimY } = layout({ floating: [box(210, 640)], label: box(240, 30) });
  assert.equal(aimY, (60 + 160 + 72 - 22) / 2);
  assert.equal(aimY - 72 - 60, 160 - (aimY + 22), "上と下の空きが同じ");
  assert.equal(layout({ floating: [box(210, 640)] }).aimY, 124, "札が無ければ、検索欄に届かないので、板から 36 上のまま");
});

test("印の高さ: 板が地図をほとんど覆っても、上の端から 24 より上へは行かない", () => {
  assert.equal(layout({ isNarrow: false, floating: [box(60, 790)] }).aimY, 24);
});

test("広い幅: 検索欄に隠れる高さは 0。検索欄に届いても、板から 36 上のまま", () => {
  assert.deepEqual(layout({ isNarrow: false, floating: [box(210, 640)], label: box(240, 30) }), { aimY: 124, coveredTop: 0 });
});

// 入れ物の下の端は 800、保存は左の端が 300・高さ 44
const save = (more) => saveBottom({ bottom: 800, save: box(640, 44, 300, 390), labels: [NONE], creditTop: 760, searchBottom: 110, ...more });

test("保存の高さ: 札が届かなければ 114 のまま。保存より左で終わる札は、高くても避けない", () => {
  assert.equal(save(), 114);
  assert.equal(save({ labels: [box(686, 20)] }), 114);
  assert.equal(save({ labels: [box(500, 20, 0, 300)] }), 114);
});

test("保存の高さ: 札が届いたら、出典を押せる所の上へ逃がす", () => {
  assert.equal(save({ labels: [NONE, box(680, 20)], creditTop: 660 }), 144);
  assert.equal(save({ labels: [box(680, 20)], creditTop: 700 }), 124, "札より低くはしない");
});

test("保存の高さ: 検索欄に届くなら、欄の 4 下まで。それでも札には重ねない", () => {
  assert.equal(save({ labels: [box(300, 20)], creditTop: 120 }), 800 - 110 - 4 - 44);
  assert.equal(save({ labels: [box(130, 20)], creditTop: 120 }), 674);
});

test("「くわしく」の丸: 「保存」の 8 上。検索欄の 4 下までに入らなければ左隣、それで印に掛かるなら左の端", () => {
  const place = (searchBottom, markRight = 219) => placeDeepButton({ bottom: 800, saveHeight: 114, save: box(630, 56, 322, 378), searchBottom, mark: { right: markRight } });
  assert.deepEqual([place(110), place(562)], [{ bottom: 178, at: "above" }, { bottom: 178, at: "above" }]);
  assert.deepEqual(place(563), { bottom: 114, at: "beside" });
  assert.deepEqual([place(563, 258).at, place(563, 259).at], ["beside", "edge"]);
});

test("「昔」の中の切り替えの幅: 「明治期」は 56。ほかは 44 を割らず、入らなければ、端が半分見える幅で横へ送る", () => {
  const size = (width, more) => Object.values(sizeEraBar({ width, textSize: 16, eraCount: 7, hasMeiji: true, ...more })).map((n) => Math.round(n * 10) / 10);
  assert.deepEqual(size(364), [44, 56], "幅 390 の画面に、ちょうど 8 つ入る");
  assert.deepEqual([size(404), size(600)], [[49.7, 56], [75, 75]]);
  assert.deepEqual(size(308), [46.7, 56], "幅 320 の画面は、写真が 5 つ半");
  assert.deepEqual(size(308, { eraCount: 5 }), [44, 56]);
  assert.deepEqual(size(308, { hasMeiji: false }), [44, 56]);
  assert.deepEqual(size(286), [51.6, 56], "端がほとんど見えない幅では、1 つ減らして 4 つ半");
  assert.deepEqual(size(364, { textSize: 32 }).map(Math.round), [104, 106]);
  assert.deepEqual(size(120, { textSize: 32 }).map(Math.round), [83, 106]);
});

test("「昔」の中の切り替えの幅: 横へ送る幅なら、左の端でも右の端でも、切れる札が半分ほど見える", () => {
  for (const hasMeiji of [true, false]) for (const eraCount of [5, 6, 7]) for (const textSize of [16, 20, 32]) for (let width = 200; width <= 700; width++) {
    const { era, meiji } = sizeEraBar({ width, textSize, eraCount, hasMeiji }), first = hasMeiji ? meiji : 0, name = JSON.stringify({ width, textSize, eraCount, hasMeiji, era });
    assert.ok(era >= Math.max(44, textSize * 2.6), name);
    if (first + era * eraCount <= width + .01) continue;
    for (const shown of [(width - first) / era, width / era]) assert.ok(shown % 1 > .3 && shown % 1 < .7, `${name}: ${shown}`);
  }
});
