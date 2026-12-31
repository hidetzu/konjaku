// 明治期の凡例の元になる、画面に映る画素の数え方。
import { test } from "node:test";
import assert from "node:assert/strict";
import { areaShares, countVisible, roundShares, SWALE, toNamedCounts } from "../../public/domain/land/land-cover-classes.js";
import { select } from "../../public/domain/land/legend.js";

// 0 は色の無い所、255 は凡例に無い色、1〜14 は区分の番号に 1 を足したもの
const classes = Uint8Array.from({ length: 256 * 256 }, (_, i) => (i * 7 + (i >> 8)) % 15 || (i % 3 ? 0 : 255));
// 画素を 1 つずつ見て、画面の中に始まるものだけを数える
const countOneByOne = ({ x0, y0, w, h }) => {
  const counts = new Uint32Array(256);
  classes.forEach((c, i) => { const x = x0 + i % 256, y = y0 + Math.floor(i / 256); if (x >= 0 && y >= 0 && x < w && y < h) counts[c]++; });
  return counts;
};

test("明治期の数え: 画面に映る画素だけを、区分の番号ごとに数える", () => {
  for (const view of [{ x0: 0, y0: 0, w: 390, h: 664 }, { x0: -100, y0: -30, w: 390, h: 664 }, { x0: 300.5, y0: 500.25, w: 390, h: 664 },
    { x0: -40.5, y0: -60.75, w: 120, h: 90 }, { x0: 390, y0: 0, w: 390, h: 664 }, { x0: -256, y0: 0, w: 390, h: 664 }]) {
    const counts = new Uint32Array(256);
    countVisible(classes, view, counts);
    assert.deepEqual(counts, countOneByOne(view), JSON.stringify(view));
  }
});

test("明治期の数え: 前の 1 枚の数に足す", () => {
  const counts = new Uint32Array(256), view = { x0: 0, y0: 0, w: 256, h: 256 };
  countVisible(classes, view, counts); countVisible(classes, view, counts);
  assert.equal(counts.reduce((a, n) => a + n), 2 * 256 * 256);
});

test("明治期の数え: 1 画素ずつ区分の名を引いて数えたのと、凡例の元も並びも同じ", () => {
  for (const view of [{ x0: 0, y0: 0, w: 390, h: 664 }, { x0: -77.25, y0: -31.5, w: 111, h: 97 }]) {
    const counts = new Uint32Array(256), byName = new Map();
    countVisible(classes, view, counts);
    classes.forEach((c, i) => { const x = view.x0 + i % 256, y = view.y0 + Math.floor(i / 256), name = SWALE[c - 1]?.name;
      if (name && x >= 0 && y >= 0 && x < view.w && y < view.h) byName.set(name, (byName.get(name) ?? 0) + 1); });
    const named = toNamedCounts(counts);
    assert.ok(counts[0] > 0 && counts[255] > 0, "色の無い所と、凡例に無い色が入っていない（この検査が何も見ていない）");
    assert.equal(named.size, 14);
    assert.deepEqual(Object.fromEntries(named), Object.fromEntries(byName));
    // 数の同じ区分は、前後が決まらない。並びは、数の並びで見る
    for (const here of [null, "堤防"]) {
      const [a, b] = [named, byName].map((m) => select(m, here).show);
      assert.deepEqual([...a.map((n) => named.get(n))], [...b.map((n) => byName.get(n))]);
      if (here) assert.equal(a[0], here);
    }
  }
});

test("明治期の数え: 映っていない区分は、凡例の元に入れない", () => {
  const counts = new Uint32Array(256); counts[0] = 9; counts[255] = 9; counts[6] = 3;
  assert.deepEqual([...toNamedCounts(counts)].map(([name, n]) => `${name} ${n}`), ["河川・湖沼・海面 3"]);
});

test("一帯の割合: 1 画素だけの区分も数え、線の物は分母に入れない。区分が 1 つなら 100%", () => {
  assert.deepEqual(areaShares({ classCounts: { "湿地": 0, "田": 1, "堤防": 1 } }), { items: [["田", 1]], denominator: 1, line: ["堤防"] });
  assert.deepEqual(roundShares({ items: [["田", 8]], denominator: 8 }), { shown: [{ name: "田", percent: 100 }], omittedCount: 0, minPercent: 0.5 });
});
