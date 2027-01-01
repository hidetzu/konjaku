// 置き場を結んだ控え。保存一覧画面と受け取り画面が、置き場も鍵も知らずに使う口。
import assert from "node:assert/strict";
import { test } from "node:test";
import { KEY, openSavedPlaces } from "../../../public/infra/saved/saved-places.js";

const URAYASU = { lon: 139.9, lat: 35.65, name: "浦安", at: 1 }, TOYOSU = { lon: 139.79, lat: 35.65, name: "豊洲", at: 2 }, KASUKABE = { lon: 139.75, lat: 35.98, name: "春日部", at: 3 };
const storage = (text) => ({ text, getItem(key) { return key === KEY ? this.text : null; }, setItem(key, v) { if (key === KEY) this.text = v; } });
const namesIn = (s) => JSON.parse(s.text).map((r) => r.name);

test("置き場を結んだ控え: 置き場は 1 度だけ開き、読む・変えるは、そのたびにいまの中身から", async () => {
  const s = storage(JSON.stringify([URAYASU]));
  let openCount = 0;
  const places = openSavedPlaces(() => { openCount++; return s; });
  assert.deepEqual([places.canUse, places.load().list], [true, [URAYASU]]);
  s.text = JSON.stringify([KASUKABE]);   // ほかのタブが書いた
  const result = await places.change((list) => places.merge(list, [TOYOSU]).list);
  assert.equal(result.ok, true);
  assert.deepEqual([namesIn(s).sort(), places.load().list.length, openCount], [["春日部", "豊洲"].sort(), 2, 1]);
});

test("置き場を結んだ控え: 使えないのは、開けないときと、開けても読めないときだけ（一覧は空）。壊れた控えは、使えるが読めない（一覧は null）", async () => {
  for (const open of [() => { throw new Error("触れない"); }, () => undefined, () => ({ getItem() { throw new Error("読めない"); } })]) {
    const places = openSavedPlaces(open), loaded = places.load(), result = await places.change((list) => [...list, TOYOSU]);
    assert.deepEqual([places.canUse, loaded.ok, !!loaded.canWrite, loaded.list, result.ok, result.list], [false, false, false, [], false, []]);
  }
  const s = storage("{"), places = openSavedPlaces(() => s), result = await places.change((list) => [...list, TOYOSU]);
  assert.deepEqual([places.canUse, places.load().ok, result.ok, result.list, s.text], [true, false, false, null, "{"]);
});

test("ほかのタブの知らせ: 控えの鍵と、置き場が丸ごと消えたとき（null）だけ呼ぶ。ほかの鍵では呼ばない", () => {
  const listeners = {}, tell = (key) => listeners.storage({ key });
  let count = 0;
  openSavedPlaces(() => storage(null), { addEventListener: (kind, listen) => { listeners[kind] = listen; } }).watch(() => { count++; });
  assert.deepEqual([KEY, null, "theme", "", undefined].map((key) => { const before = count; tell(key); return count - before; }), [1, 1, 0, 0, 0]);
});
