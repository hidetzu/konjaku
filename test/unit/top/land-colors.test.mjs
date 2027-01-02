// 地図画面の土地の色と、その意味。敷いた色と、凡例と、一覧の断りがずれないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLandColors } from "../../../public/pages/top/land-colors.js";
import * as KonjakuGeo from "../../../public/domain/point/geo.js";
import { LAND_COVER, createLandCoverMap } from "../../../public/domain/land/land-cover.js";
import { landformUnread, meijiGapNote } from "../../../public/text/answer.js";
import { createFakeRoot } from "../lib.mjs";

const SQUARE = { type: "Polygon", coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] };
const open = (now = {}) => {
  const { root, element, page } = createFakeRoot(), calls = [], state = { paint: "land", hasNearMarks: false, here: null, limit: 3, isSaid: false, blank: 0, ...now };
  const map = { addEventListener: (_type, listener) => { map.arrive = (detail) => listener({ detail: { state: "done", loaded: 1, absent: 0, failed: 0, zoom: 16, left: 0, top: 0, width: 9, height: 1, pictures: [], ...detail } }); },
    show: ({ colors }) => { calls.push(colors?.key ?? null); map.colors = colors; }, reloadColors: () => calls.push("頼み直す"), measureUncolored: () => state.blank };
  const readLandforms = async (_bounds, _detail, { onMap }) => { onMap({ state: "ok", value: { bounds: {}, faces: state.faces.map((key) => ({ landform: { key }, shape: SQUARE })) } }); return { state: "ok" }; };
  const colors = createLandColors(root, { map, readLandforms, readLandCovers() {}, readMode: () => state, readHere: () => state.here, readLimit: () => state.limit, isUnreadSaid: () => state.isSaid, placeLegend: () => calls.push("置く"), onLandCovers: () => calls.push("量った") });
  // 地形の面を読んで、塗り終えた知らせを出す
  const paintLand = async (faces, counts) => {
    state.faces = faces; const pictures = [];
    await map.colors.readWithin({}, { signal: new AbortController().signal, onMap: ({ value }) => pictures.push({ map: value.map }) });
    map.arrive({ key: "land", pictures, ...counts });
  };
  return { colors, state, calls, map, page, paintLand, legend: element("#legend"), list: element("#sheet"), rows: element("#sheetList"), note: element("#sheetState"), close: element("#sheetClose"), card: element("#card") };
};
const pressMore = (legend) => legend.added.at(-1).added[0].listeners.click();

test("土地の色: 同じ資料の描き直しでは敷き直さず、しまったら、次は敷き直す。途中とそのあとは、塗れたと言わない", async () => {
  const { colors, calls, map, paintLand } = open();
  colors.lay("land"); colors.lay("land");
  await paintLand(["lowland"]);
  const inside = [KonjakuGeo.x(139.5, 16) * 256, KonjakuGeo.y(35.5, 16) * 256];
  assert.deepEqual([colors.isPainted(), colors.names(), colors.nameAt(...inside), colors.nameAt(0, 0)], [true, ["低地"], "低地", ""]);
  map.arrive({ state: "pending", key: "land" });
  assert.deepEqual([colors.isPainted(), colors.nameAt(...inside)], [false, ""]);
  await paintLand(["lowland"]); colors.hide(); colors.lay("land");
  assert.equal(colors.isPainted(), false, "しまう前の返事を、いまの色にした");
  assert.deepEqual(calls.filter((call) => call !== "置く"), ["land", "頼み直す", null, "land"]);
});

test("凡例: 「ここ」に印を付け、読めなかった所を言う。見出しが全部を読めないと言っていれば重ねない。「近く」では書かない", async () => {
  const { colors, state, legend, paintLand } = open({ here: "低地", limit: 1 });
  colors.lay("land");
  await paintLand(["waterBody", "lowland"], { failed: 1 });
  assert.match(legend.innerHTML, /^<li class="here"><i style="--paint:#\w+"><\/i><span><b>低地<span class="here__mark">（ここ）<\/span><\/b><\/span><\/li><li class="legend__miss">/);
  assert.ok(legend.innerHTML.includes(landformUnread(true)) && legend.added.at(-1).added[0].textContent === "ほか 1 種を見る");
  state.isSaid = true; colors.drawLegend();
  assert.ok(legend.innerHTML.includes(landformUnread(true)), "一部だけのことは、見出しが言っていない");
  await paintLand([], { failed: 1 });
  assert.equal(legend.innerHTML, "");
  state.isSaid = false; colors.drawLegend();
  assert.ok(legend.innerHTML.includes(landformUnread(false)));
  legend.innerHTML = "印の説明"; state.hasNearMarks = true; colors.drawLegend();
  assert.equal(legend.innerHTML, "印の説明");
});

test("一覧: 白いわけを、読めなかった、まだ分類されていない、に分け、開いたまま塗り直したら、区分と一緒に新しくする。明治期では言わない", async () => {
  const { colors, state, legend, list, rows, note, paintLand } = open({ limit: 1, blank: .5 });
  colors.lay("land"); await paintLand(["waterBody", "lowland"]); pressMore(legend);
  assert.deepEqual([list.hidden, colors.isListOpen(), note.hidden, note.textContent], [false, true, false, "白い所は、まだ分類されていません"]);
  assert.match(rows.innerHTML, /水部.*低地/);
  await paintLand(["terrace"], { failed: 1 });
  assert.deepEqual([note.textContent, rows.innerHTML.includes("台地･段丘")], [landformUnread(true), true]);
  state.blank = 0; await paintLand(["terrace"]);
  assert.equal(note.hidden, true);
  state.blank = .5; state.paint = "meiji"; colors.drawLegend();
  assert.equal(note.hidden, true);
});

test("一覧を閉じる: 中に居た人だけを、押した口へ戻す。口が消えていれば、板へ移す。Esc でも閉じる", async () => {
  const { colors, legend, list, page, card, paintLand } = open({ limit: 1 });
  colors.lay("land"); await paintLand(["waterBody", "lowland"]); pressMore(legend);
  const inside = { isInside: true }, outside = {}, more = legend.added.at(-1).added[0];
  page.active = outside; colors.closeList();
  assert.deepEqual([list.hidden, page.active], [true, outside]);
  pressMore(legend); more.offsetParent = {}; page.active = inside;
  let isStopped = false; page.keydown({ key: "Escape", preventDefault() { isStopped = true; } });
  assert.deepEqual([list.hidden, page.active === more, isStopped], [true, true, true]);
  pressMore(legend); more.offsetParent = null; page.active = inside; colors.closeList();
  assert.equal(page.active, card);
});

test("明治期の色: 量り終えてから知らせ、画素の区分の名と、明治期の断りを言う。空にしたら、凡例も数えた物も残らない", () => {
  const { colors, calls, map, legend } = open({ paint: "meiji", here: "田" }), { red, green, blue } = LAND_COVER.paddy.color;
  const rgba = new Uint8ClampedArray(256 * 256 * 4); rgba.set([red, green, blue, 255]);
  colors.lay("meiji"); map.arrive({ key: "meiji", failed: 1, pictures: [{ map: createLandCoverMap(rgba, 256), x: 0, y: 0, left: 0, top: 0 }] });
  assert.deepEqual([calls, colors.names(), colors.nameAt(0, 0), colors.nameAt(1, 0), colors.nameAt(300, 0)], [["meiji", "置く", "量った"], ["田"], "田", "", ""]);
  assert.ok(legend.innerHTML.includes("（ここ）") && legend.innerHTML.includes(meijiGapNote(true)));
  colors.clear();
  assert.deepEqual([colors.names(), colors.isPainted(), legend.innerHTML], [[], false, ""]);
});
