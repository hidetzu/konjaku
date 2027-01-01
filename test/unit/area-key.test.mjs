// 一帯の明治期の、範囲の見分けと、頼む枚。同じ範囲を続けて頼まれたら、1 回にまとめる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuLand, KonjakuBounds, KonjakuGeo } = loadScript(["domain/point/bounds.js", "infra/land.js"], { Konjaku: {} });
const around = (lon, lat) => KonjakuBounds.createBoundsAround({ lon, lat }, { eastWest: 600, northSouth: 400 });

test("同じ範囲なら同じ鍵、違う範囲なら違う鍵になる", () => {
  const { areaKey } = KonjakuLand, { northWest, southEast } = around(139.7967, 35.6553), keyOf = (more) => areaKey({ northWest, southEast, ...more }, 16);
  assert.equal(keyOf(), areaKey(around(139.7967, 35.6553), 16));
  const moved = .0001, others = [{ northWest: { ...northWest, lon: northWest.lon + moved } }, { northWest: { ...northWest, lat: northWest.lat + moved } },
    { southEast: { ...southEast, lon: southEast.lon + moved } }, { southEast: { ...southEast, lat: southEast.lat + moved } }].map(keyOf);
  assert.equal(new Set([keyOf(), ...others]).size, 5, "4 つの端のどれが違っても、別の範囲");
});

test("同じ範囲を頼んでいる最中に、もう一度頼まれても、読むのは 1 回。違う範囲は別に読む", async () => {
  let readCount = 0, finish;
  const held = new Promise((done) => { finish = done; }), read = KonjakuLand.createReadLandArea(async () => { readCount++; await held; });
  const asked = [read(around(139.7967, 35.6553)), read(around(139.7967, 35.6553)), read(around(139.8, 35.6553))];
  finish(); const [first, second, other] = await Promise.all(asked);
  assert.deepEqual([readCount, first === second, first === other], [2, true, false]);
});

// 右下の端を、タイルの境から offset 画素の所に置く。境を越えない端まで頼むと、その枚が読めないだけで、割合を出せなくなる
for (const [offset, columns] of [[-1, 3], [0, 3], [.9, 3], [1, 4]]) test(`端が触れるだけの枚は、頼まない: 右下が、境から ${offset} 画素`, async () => {
  const at = (x, y) => ({ lon: KonjakuGeo.longitude(x, 16), lat: KonjakuGeo.latitude(y, 16) }), edge = offset / 256 + 1e-6, asked = [];
  const bounds = { northWest: at(58214.5, 25809.5), southEast: at(58217 + edge, 25812 + edge) };
  await KonjakuLand.createReadLandArea(async (range) => { asked.push(...KonjakuGeo.tilesWithin(range, 16).map(({ x, y }) => `${x},${y}`)); })(bounds);
  const from = (start) => Array.from({ length: columns }, (_, i) => start + i);
  assert.deepEqual(asked, from(58214).flatMap((x) => from(25809).map((y) => `${x},${y}`)));
});
