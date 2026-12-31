// 「近く」の印を、「ここ」の点と札に重ねず、方角を狂わせずに置く（public/components/near-marks/near-marks.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

let line = "";   // 引き出しの線（path の d）
// 印を置く計算が触る分だけの、偽の要素。大きさを返すものは無い
const element = () => ({ children: [], style: {}, dataset: {}, className: "", append(...x) { this.children.push(...x); }, replaceChildren(...x) { this.children = x; },
  insertAdjacentHTML() {}, setAttribute(name, value) { if (name === "d") line = value; }, removeAttribute() {}, querySelector: element, querySelectorAll: () => [element(), element()] });
let textScale = 1;
const { createNearMarks } = loadScript("components/near-marks/near-marks.js", {
  document: { createElement: element, documentElement: {} }, getComputedStyle: () => ({ fontSize: `${16 * textScale}px` }),
});

const degrees = (x, y) => Math.atan2(x, -y) * 180 / Math.PI, spread = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const isOverlapping = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// 地図の真ん中に「ここ」、その上に札（大きさは top-later.css の .me と .me-label）。s だけ離れた境目を 1 つ置いて、印の場所を返す
const put = (width, height, fontScale, direction, s, floating = []) => {
  textScale = fontScale;
  const here = [width / 2, height / 2], t = direction * Math.PI / 180, point = 9 * fontScale, offsetX = 16 * fontScale, offsetY = 10 * fontScale, top = here[1] - 24 * fontScale;
  const avoid = [{ isCircle: true, left: here[0] - point, right: here[0] + point, top: here[1] - point, bottom: here[1] + point }, { left: here[0] - offsetX, right: here[0] + offsetX, top: top - offsetY, bottom: top + offsetY }];
  const root = Object.assign(element(), { clientWidth: width, clientHeight: height });
  const original = { x: here[0] + s * Math.sin(t), y: here[1] - s * Math.cos(t) };
  createNearMarks(root, { label: "", onSelect() {} }).update({ here, avoid, floating, selection: null, landmark: [], nearby: [{ id: "border", kind: "border", ...original }] });
  const mark = root.children[0].children[0].children[0];
  if (!mark) return null;
  const x = parseFloat(mark.style.left), y = parseFloat(mark.style.top), half = 7.5 * fontScale;
  const begin = line.match(/^M(.+?),(.+?) L/)?.slice(1).map(Number);
  return { spot: [x, y], lineHead: begin && Math.hypot(begin[0] - here[0], begin[1] - here[1]) - point, visibleDirections: degrees(x - here[0], y - here[1]), moved: Math.hypot(x - original.x, y - original.y),
    overlapCount: avoid.some((k) => isOverlapping(k, { left: x - half, right: x + half, top: y - half, bottom: y + half })) };
};

test("近くの印は、どの幅・字の大きさ・方角でも、「ここ」に重ならず、本当の方角からも言う方角からも 45 度より狂わない", () => {
  let shiftedBy = 0;
  for (const [width, height] of [[320, 300], [390, 400], [1280, 800]]) for (const fontScale of [1, 1.5, 2]) for (const s of [3, 6, 10, 20, 35]) for (let k = 0; k < 36; k++) {
    const direction = k * 10, say = Math.round(direction / 45) * 45, caseName = `幅 ${width}・字 ${fontScale * 100}%・${direction} 度へ ${s}px`, r = put(width, height, fontScale, direction, s);
    assert.ok(r, `${caseName}: 印が隠れた`);
    assert.ok(!r.overlapCount, `${caseName}: 「ここ」に重なる`);
    assert.ok(spread(r.visibleDirections, direction) <= 45.1, `${caseName}: 本当の方角から ${spread(r.visibleDirections, direction).toFixed()} 度`);
    assert.ok(spread(r.visibleDirections, say) <= 45.1, `${caseName}: 言う方角から ${spread(r.visibleDirections, say).toFixed()} 度`);
    assert.ok(r.moved <= 48 * fontScale + 0.1, `${caseName}: ${r.moved.toFixed()}px 動いた`);
    if (r.moved > 1) shiftedBy++;
  }
  assert.ok(shiftedBy > 300, `ずらした印が ${shiftedBy} 個しか無い（この検査が何も見ていない）`);
});

// 縮尺 16 の地図で、北緯 24〜45 度の 1px は 2.2〜1.7m
test("境目が 0〜40m のどこに在っても、輪は「ここ」に重ならず、引き出しの線は「ここ」の丸の外から始まる", () => {
  let wasDragged = 0;
  for (const m of [0, 5, 10, 20, 40]) for (const onePixel of [1.7, 1.94, 2.2]) for (const [width, height] of [[320, 300], [390, 400], [1280, 800]]) for (const fontScale of [1, 2]) for (let direction = 0; direction < 360; direction += 15) {
    const caseName = `${m}m・${direction} 度・幅 ${width}・字 ${fontScale * 100}%`, r = put(width, height, fontScale, direction, m / onePixel);
    assert.ok(r && !r.overlapCount, `${caseName}: 輪が「ここ」に重なるか、隠れた`);
    if (r.lineHead === undefined) { assert.ok(r.moved < 0.01, `${caseName}: ずらしたのに、線が無い`); continue; }
    wasDragged++;
    assert.ok(r.lineHead >= 1.4, `${caseName}: 線が「ここ」の丸の中 ${(-r.lineHead).toFixed(1)}px から始まる`);
  }
  assert.ok(wasDragged > 500, `線を引いた回が ${wasDragged} 回しか無い（この検査が何も見ていない）`);
});

test("ずらした輪は、検索欄や出典の裏へ入らない。ずらさなくてよい輪は、裏に在っても本当の場所のまま", () => {
  const field = { left: 0, right: 320, top: 0, bottom: 108 }, credit = { left: 175, right: 320, top: 155, bottom: 172 };   // 320px で説明を上げたときの、「ここ」（160, 150）からの近さ
  for (let direction = 0; direction < 360; direction += 45) for (const s of [0.5, 5, 10]) {
    const r = put(320, 300, 1, direction, s, [field, credit]), [x, y] = r.spot;
    assert.ok(![field, credit].some((k) => isOverlapping(k, { left: x - 7.5, right: x + 7.5, top: y - 7.5, bottom: y + 7.5 })), `${direction} 度へ ${s}px: 裏へ入る（${x.toFixed()}, ${y.toFixed()}）`);
  }
  assert.ok(put(320, 300, 1, 100, 60, [field, credit]).moved < 0.01, "重ならない輪が動いた");
});
