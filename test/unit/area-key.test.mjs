// 一帯の明治期の、範囲と控えの鍵（public/source/land.js）。
//
// 下の字は、範囲を 4 つの数で渡していたときの鍵を写した物。いまのコードから作り直さない。
//   変わると、タブに残っている控えを読まなくなる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const asked = [];
const { KonjakuLand, KonjakuBounds } = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js", "source/land.js"],
  { Konjaku: { swaleArea: async (bounds, z) => { asked.push([bounds, z]); return null; } } });
const around = (lon, lat) => KonjakuBounds.createBoundsAround({ lon, lat }, { eastWest: 600, northSouth: 400 });

test("控えの鍵は、西・南・東・北の順の 5 桁で、前と同じ字", () => {
  for (const [lon, lat, key] of [
    [139.7967, 35.6553, "area:16:139.79007,35.65171,139.80333,35.65889"], [141.354405, 43.062105, "area:16:141.34703,43.05851,141.36178,43.06570"],
    [127.680905, 26.212405, "area:16:127.67490,26.20881,127.68691,26.21600"], [139.79553, 35.6573, "area:16:139.78890,35.65371,139.80216,35.66089"],
    [-151.215295, -33.856785, "area:16:-151.22179,-33.86038,-151.20880,-33.85319"]]) assert.equal(KonjakuLand.areaKey(around(lon, lat), 16), key);
});

test("数える側へは、受け取った範囲をそのまま、拡大の段 16 で渡す", async () => {
  const bounds = around(139.7967, 35.6553);
  await KonjakuLand.meijiArea(bounds);
  assert.equal(asked.length, 1); assert.equal(asked[0][0], bounds); assert.equal(asked[0][1], 16);
});
