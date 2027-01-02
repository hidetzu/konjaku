// くわしく画面の下地の描き方が、読み物より遅れて届くとき。読み物は待たず、地図だけが、届いてから描く。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const open = ({ readyState = "interactive", hasPainter = false } = {}) => {
  const listeners = {}, shown = [], preloads = [], maps = [{ show: (next) => shown.push(next), recolor() {} }], listen = (name, act) => { listeners[name] = act; };
  let given = null;
  const page = loadScript("pages/deep-wiring.js", { matchMedia: () => ({ addEventListener() {} }), MutationObserver: class { observe() {} }, addEventListener: listen, KonjakuDeep: { createDeepPage: (parts) => { given = parts; } },
    ...(hasPainter && { KonjakuBasemapVector: { create() {} } }), document: { readyState, documentElement: {}, addEventListener: listen, querySelectorAll: () => maps } });
  const none = {}, basemap = { preload: () => preloads.push("目次"), readTile() {}, urlAt() {} };
  page.KonjakuDeepWiring.createDeepPage({ landforms: none, landCovers: none, photos: none, keep: (read) => read, mergeRequests: (read) => read, elevations: none, town: none, basemap });
  return { ...given, page, listeners, shown, preloads };
};

test("届く前は、描き手の無い下地を渡す。届いたら、渡してある下地に描き手を入れて、出ている地図を 1 度だけ描く", () => {
  const { layBase, page, listeners, shown, preloads } = open(), base = layBase(), copy = { ...base, zoom: 15 };
  assert.deepEqual([base.zoom, base.painters.length, preloads.length], [16, 0, 0]);
  page.KonjakuBasemapVector = { create() {} };
  listeners.DOMContentLoaded(); listeners.load();
  assert.deepEqual([layBase() === base, base.painters.length, copy.painters.length, shown.length, preloads.length], [true, 2, 2, 1, 1]);
});

test("届かないと決まったら、画像の下地にする。もう届いているか、全部を読み終えたページでは、待たない", () => {
  const late = open(), base = late.layBase(); late.listeners.DOMContentLoaded();
  assert.equal(base.painters.length, 1);
  assert.deepEqual([open({ hasPainter: true }).layBase().painters.length, open({ readyState: "complete" }).layBase().painters.length], [2, 1]);
});

test("読み直しを頼むと、次に渡す下地は、別の物になり、目次から読む", () => {
  const { layBase, renewBase, preloads } = open({ hasPainter: true }), base = layBase();
  renewBase();
  assert.deepEqual([layBase() === base, preloads.length], [false, 2]);
});
