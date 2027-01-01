// 端末に残す物の全部。残す口を 1 回ずつ動かし、増えた鍵を見る。口の数は、静的の検査が見る。
//   この表を変えるときは、/privacy の文も直す。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLandCoverMap } from "../../../public/domain/land/land-cover.js";
import { createFindElevation, createReadLandArea } from "../../../public/infra/land.js";
import { visit } from "../../../public/infra/measure/measure.js";
import { writePlaceMemory } from "../../../public/infra/place/place-memory.js";
import { createReceivedMemory } from "../../../public/infra/saved/received-memory.js";
import { openSavedPlaces } from "../../../public/infra/saved/saved-places.js";
import { createTabCache } from "../../../public/infra/tab-cache.js";
import { createVisitStore } from "../../../public/infra/usage/usage-sender.js";
import { loadScript } from "../lib.mjs";

const POINT = { lon: 139.7967, lat: 35.6553 }, AT = "35.65530,139.79670";
const createStorage = () => {
  const kept = new Map();
  return { kept, getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => { kept.set(key, String(text)); }, removeItem: (key) => { kept.delete(key); } };
};
// 明るさだけは、画面の部品が残す。選ぶ口の代わりを置いて、「暗い」を選ぶ
const chooseDark = (localStorage) => {
  let choose = null;
  const select = { value: "", addEventListener: (_, listener) => { choose = listener; } }, root = { setAttribute() {}, removeAttribute() {} };
  loadScript("pages/theme.js", { localStorage, document: { readyState: "complete", documentElement: root, getElementById: (id) => (id === "themeSelect" ? select : {}) } });
  select.value = "dark"; choose();
};

test("端末に残すのは、保存した場所・訪問の印・明るさ。タブを閉じるまで残すのは、最後に見ていた場所・調べた結果・受け取った件数。ほかは無い", async (t) => {
  const device = createStorage(), tab = createStorage();
  // 置き場をじかに触る部品が在る
  for (const [name, storage] of [["localStorage", device], ["sessionStorage", tab]]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: storage });
    t.after(() => { if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name]; });
  }
  await openSavedPlaces(() => device).change((list) => [...list, { ...POINT, name: "町", value: "旧水部", at: 1 }]);
  visit(device);
  createVisitStore({ openStorage: () => device, createId: () => "印" }).create("2028-06-15");
  chooseDark(device);
  writePlaceMemory(AT);
  await createTabCache(() => tab)("landform", async () => ({ state: "ok", value: {} }))(POINT);
  await createFindElevation(async () => ({ state: "ok", value: 2, evidence: { tile: "t", pixel: [0, 0], raw: [0, 0, 0], meshMeters: 5 } }))(POINT);
  const bounds = { northWest: { lon: 139.79, lat: 35.66 }, southEast: { lon: 139.791, lat: 35.659 } };
  await createReadLandArea(async (_, { onMap }) => { onMap({ state: "ok", value: { bounds, map: createLandCoverMap(new Uint8ClampedArray(256 * 256 * 4), 256) } }); })(bounds);
  createReceivedMemory(() => tab).keep({ added: 1, duplicated: 0 });

  const WARNING = "残す物を変えるときは、/privacy の文も直す。";
  assert.deepEqual([...device.kept.keys()].sort(), ["konjaku-next-saved-v1", "konjaku-visit-v1", "konjaku:theme"], WARNING);
  assert.deepEqual([...tab.kept.keys()].sort(), ["konjaku-place-v1", "konjaku.received", `konjaku:land:v2:${AT}`, `konjaku:land:v3:${AT}`], WARNING);
});
