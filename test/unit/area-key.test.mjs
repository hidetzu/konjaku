// 一帯の明治期の、範囲と控えの鍵。
//
// 下の字は、範囲を 4 つの数で渡していたときの鍵を写した物。いまのコードから作り直さない。
//   変わると、タブに残っている控えを読まなくなる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuLand, KonjakuBounds, KonjakuGeo } = loadScript(["domain/point/bounds.js", "infra/land.js"], { Konjaku: {} });
const around = (lon, lat) => KonjakuBounds.createBoundsAround({ lon, lat }, { eastWest: 600, northSouth: 400 });

test("控えの鍵は、西・南・東・北の順の 5 桁で、前と同じ字", () => {
  for (const [lon, lat, key] of [
    [139.7967, 35.6553, "area:16:139.79007,35.65171,139.80333,35.65889"], [141.354405, 43.062105, "area:16:141.34703,43.05851,141.36178,43.06570"],
    [127.680905, 26.212405, "area:16:127.67490,26.20881,127.68691,26.21600"], [139.79553, 35.6573, "area:16:139.78890,35.65371,139.80216,35.66089"],
    [-151.215295, -33.856785, "area:16:-151.22179,-33.86038,-151.20880,-33.85319"]]) assert.equal(KonjakuLand.areaKey(around(lon, lat), 16), key);
});

// 右下の端を、タイルの境から offset 画素の所に置く。境を越えない端まで頼むと、その枚が読めないだけで、割合を出せなくなる
for (const [offset, columns] of [[-1, 3], [0, 3], [.9, 3], [1, 4]]) test(`端が触れるだけの枚は、頼まない: 右下が、境から ${offset} 画素`, async () => {
  const at = (x, y) => ({ lon: KonjakuGeo.longitude(x, 16), lat: KonjakuGeo.latitude(y, 16) }), edge = offset / 256 + 1e-6, asked = [];
  const bounds = { northWest: at(58214.5, 25809.5), southEast: at(58217 + edge, 25812 + edge) };
  await KonjakuLand.createReadLandArea(async (range) => { asked.push(...KonjakuGeo.tilesWithin(range, 16).map(({ x, y }) => `${x},${y}`)); })(bounds);
  const from = (start) => Array.from({ length: columns }, (_, i) => start + i);
  assert.deepEqual(asked, from(58214).flatMap((x) => from(25809).map((y) => `${x},${y}`)));
});
