// 土地の高さの色の部品。段の番号を、画素の色にする所。見せるか隠すかは、ほかの「読めない」と一緒に見ている。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

test("塗る色: 1 から 8 の段は、その番号の色。0 の段（値が無い）は、透明のまま", async () => {
  const painted = [], createElement = () => ({ style: {}, dataset: {}, children: [], append(...added) { this.children.push(...added); }, replaceChildren() {}, remove() {}, setAttribute() {},
    getContext: () => ({ createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: ({ data }) => painted.push(data) }) });
  const { createNearHeight } = loadScript("components/near-height/near-height.js", { document: { createElement, documentElement: {} }, matchMedia: () => ({ addEventListener() {} }), MutationObserver: class { observe() {} },
    getComputedStyle: ({ style }) => ({ color: `rgb(${style.color.match(/--height-(\d)/)[1]}, 20, 30)` }) });
  createNearHeight(createElement(), createElement(), {}, { combineStates: () => "ok", readLevels: async () => ({ state: "ok", levels: Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8) }) }).show([10], [{ key: "1", left: 0, top: 0, size: 256 }]);
  for (let i = 0; i < 5; i++) await null;
  assert.equal(painted.length, 1);
  assert.deepEqual(Array.from({ length: 9 }, (_, i) => [...painted[0].slice(i * 4, i * 4 + 4)]), [[0, 0, 0, 0], ...[1, 2, 3, 4, 5, 6, 7, 8].map((number) => [number, 20, 30, 255])]);
});
