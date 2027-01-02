// 小さい地図に入れる場所と、番号をずらす向き。

import { test } from "node:test";
import assert from "node:assert/strict";
import { cropTile, layHeightCells } from "../../public/map/map-range.js";
import { loadScript } from "./lib.mjs";

const { KonjakuGeo } = loadScript(["domain/point/displacement.js", "domain/point/geo.js"]);
const { fitPlaces, placeNumbers } = loadScript("map/map-range.js", { KonjakuGeo }).KonjakuNearMap;
const plain = (value) => JSON.parse(JSON.stringify(value));   // 別の器の配列を、こちらの配列にする

// 選んだ場所から、右へ dx・下へ dy 画素の点。画素の真ん中に置き、端数で隣の画素にしない
const zoom = 16, view = { zoom, width: 480, height: 360, margin: 24 };
const hereX = 58217 * 256 + 100, hereY = 25808 * 256 + 100;
const at = (dx, dy) => ({ lon: KonjakuGeo.longitude((hereX + dx + 0.5) / 256, zoom), lat: KonjakuGeo.latitude((hereY + dy + 0.5) / 256, zoom) });
const fit = (...offsets) => plain(fitPlaces(at(0, 0), offsets.map((p) => p && at(...p)), view));
const indexes = (result) => result.inside.map((x) => x.index);

test("何も無くても、選んだ場所は真ん中に置く", () => {
  assert.deepEqual(fit(), { inside: [], outside: [], x0: hereX - 240, y0: hereY - 180, here: { left: 50, top: 50 } });
});

test("余白を除いた幅と高さに、ちょうど入るものは入れ、1 画素越えるものは外す", () => {
  for (const [on, over] of [[[432, 0], [433, 0]], [[-432, 0], [-433, 0]], [[0, 312], [0, 313]], [[0, -312], [0, -313]]]) {
    assert.deepEqual(indexes(fit(on)), [0], String(on));
    assert.deepEqual(fit(over).outside, [0], String(over));
  }
});

test("片側へ遠いときは、余白が残るところまで寄せる。選んだ場所も入ったまま", () => {
  const right = fit([432, 0]);
  assert.deepEqual([right.here.left, right.inside[0].left], [5, 95]);
  const up = fit([0, -312]);
  assert.ok(Math.abs(up.here.top - (360 - 24) / 360 * 100) < 1e-9 && Math.abs(up.inside[0].top - 24 / 360 * 100) < 1e-9);
  assert.equal(fit([100, 0]).here.left, 50, "寄せなくても入るときは、真ん中のまま");
});

test("先に来たものを優先し、入らないものを飛ばして、後ろの入るものは入れる", () => {
  const result = fit([300, 0], [-300, 0], [100, 50]);
  assert.deepEqual([indexes(result), result.outside], [[0, 2], [1]]);
});

test("全部遠いとき、場所の分からないものは、外す", () => {
  const result = fit([2000, 0], null, [0, -2000]);
  assert.deepEqual([indexes(result), result.outside, result.here], [[], [0, 1, 2], { left: 50, top: 50 }]);
});

const size = { gap: 1.5, labelSize: 1.75, rem: 20 };   // ずらす長さ 30px、番号の幅 35px
const place = (...spots) => plain(placeNumbers(spots, [100, 100], size));

test("選んだ場所から離れた番号は動かさない。境ちょうども動かさない", () => {
  assert.deepEqual(place([130, 100], [100, 200]), [null, null]);
  assert.deepEqual(place([129, 100]), [[1, 0]]);
});

test("近い番号は外へずらす。選んだ場所の真上に在るときは、上へ", () => {
  assert.deepEqual(place([100, 90]), [[0, -1]]);
  assert.deepEqual(place([103, 104]), [[0.6, 0.8]]);
  assert.deepEqual(place([100, 100]), [[0, -1]]);
});

test("外に別の番号が在るときは、左右の空いたほうへずらす", () => {
  assert.deepEqual(place([110, 100], [140, 100]), [[0, 1], null]);
  assert.deepEqual(place([110, 100], [140, 100], [110, 135]), [[0, -1], null, null]);
});

test("同じ所に 2 つ在っても、ずらした先は重ならない", () => {
  const spots = [[105, 100], [105, 100]], directions = place(...spots);
  const [a, b] = spots.map(([x, y], i) => [x + directions[i][0] * 30, y + directions[i][1] * 30]);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 35, JSON.stringify([a, b]));
});

test("選んだ場所から離れていても、番号どうしが重なれば、あとの番号をずらす。地図の外へは出さない", () => {
  const map = { width: 480, height: 360 }, here = [240, 180];
  for (const spots of [[[300, 100], [305, 102]], [[460, 20], [462, 22], [458, 24]], [[240, 184], [244, 180], [236, 176], [240, 180]]]) {
    const directions = plain(placeNumbers(spots, here, { ...size, size: map })), at = spots.map(([x, y], i) => (directions[i] ? [x + directions[i][0] * 30, y + directions[i][1] * 30] : [x, y]));
    at.forEach(([x, y], i) => {
      for (const [ox, oy] of at.slice(0, i)) assert.ok(Math.hypot(x - ox, y - oy) >= 34.9, JSON.stringify(at));
      if (directions[i]) assert.ok(x >= 17.5 && y >= 17.5 && x <= 462.5 && y <= 342.5, JSON.stringify(at));
    });
  }
});

test("渡した並びを書き替えない", () => {
  const spots = [[105, 100], [105, 100]];
  placeNumbers(spots, [100, 100], size);
  assert.deepEqual(spots, [[105, 100], [105, 100]]);
});

// ---- 窓に敷くタイル

const { pixelAt, centerWindow, layTiles } = loadScript("map/map-range.js", { KonjakuGeo }).KonjakuNearMap;
const X = 58217, Y = 25808;   // タイルの番号
const lay = (left, top, width, height) => plain(layTiles({ left, top, width, height }, zoom));
const numbers = (tiles) => tiles.map(({ x, y }) => [x - X, y - Y]);

test("点が乗っている画素を真ん中に置く", () => {
  assert.deepEqual(plain(pixelAt(at(3, -4), zoom)), { x: hereX + 3, y: hereY - 4 });
  assert.deepEqual(plain(centerWindow({ x: 1000, y: 900 }, { width: 320, height: 240 })), { left: 840, top: 780, width: 320, height: 240 });
});

test("窓に掛かるタイルだけを、西の列から、北から順に敷く。境にちょうど触れるだけの枚は入れない", () => {
  const left = X * 256, top = Y * 256;
  for (const [offset, size, expected] of [
    [[0, 0], [256, 256], [[0, 0]]], [[10, 10], [100, 100], [[0, 0]]],
    [[1, 0], [256, 256], [[0, 0], [1, 0]]], [[0, 1], [256, 256], [[0, 0], [0, 1]]], [[-1, -1], [256, 256], [[-1, -1], [-1, 0], [0, -1], [0, 0]]],
    [[255, 0], [1, 1], [[0, 0]]], [[256, 0], [1, 1], [[1, 0]]], [[0, 0], [257, 256], [[0, 0], [1, 0]]],
  ]) assert.deepEqual(numbers(lay(left + offset[0], top + offset[1], ...size)), expected, `${offset} ${size}`);
});

test("置く位置と大きさは、窓に対する %", () => {
  assert.deepEqual(lay(X * 256 + 128, Y * 256 + 64, 256, 128), [
    { x: X, y: Y, left: -50, top: -50, width: 100, height: 200 }, { x: X + 1, y: Y, left: 50, top: -50, width: 100, height: 200 }]);
});

test("どこに置いても、隙間も重なりも余りも無く窓を覆い、真ん中の画素は、その点のタイルに在る", () => {
  for (const [width, height] of [[320, 240], [480, 360], [256, 256], [100, 700]]) for (let shift = 0; shift < 256; shift += 5) {
    const center = { x: X * 256 + shift, y: Y * 256 + (shift * 7) % 256 }, window = centerWindow(center, { width, height }), tiles = plain(layTiles(window, zoom)), label = `${width}×${height} ${shift}`;
    const inWindow = (low, size) => Math.max(0, Math.min(100, low + size) - Math.max(0, low)), shown = tiles.map((tile) => inWindow(tile.left, tile.width) * inWindow(tile.top, tile.height));
    assert.ok(Math.abs(shown.reduce((sum, one) => sum + one, 0) - 10000) < 1e-6, `窓を覆っていない: ${label}`);
    assert.ok(shown.every((one) => one > 1e-6), `窓の外のタイルが在る: ${label}`);
    assert.equal(new Set(numbers(tiles).map(String)).size, tiles.length, label);
    const middleX = 50 + 50 / width, middleY = 50 + 50 / height;   // 画素の真ん中
    const under = tiles.filter((tile) => tile.left < middleX && middleX < tile.left + tile.width && tile.top < middleY && middleY < tile.top + tile.height);
    assert.deepEqual(numbers(under), [[0, 0]], label);
  }
});

test("高さの色を塗る枚: 西の列から、1 列ごとに北から。位置と大きさは px。端が触れるだけの枚も入る", () => {
  const [x, y] = [14551, 6447], cells = (left, top, w, h, z) => layHeightCells({ left, top, w, h, z }).map(({ key, zoom, left, top, size }) => ({ key, zoom, left, top, size }));
  const cell = (key, zoom, left, top, size) => ({ key, zoom, left, top, size });
  assert.deepEqual(cells(x * 256 + 100, y * 256 + 50, 200, 206, 14), [cell(`14/${x}/${y}`, 14, -100, -50, 256), cell(`14/${x}/${y + 1}`, 14, -100, 206, 256), cell(`14/${x + 1}/${y}`, 14, 156, -50, 256), cell(`14/${x + 1}/${y + 1}`, 14, 156, 206, 256)]);
  assert.deepEqual(cells(x * 256 + 100, y * 256 + 50, 100, 100, 12), [cell(`12/${x}/${y}`, 12, -100, -50, 256)], "14 より引いた段は、その段の地図");
  assert.deepEqual(cells(x * 1024 + 600, y * 1024 + 300, 400, 400, 16), [cell(`14/${x}/${y}`, 14, -600, -300, 1024)], "14 より細かい段は、14 の 1 枚を引きのばす");
});

test("高さの色を塗る枚の範囲は、その 1 枚だけに掛かる（隣の枚まで頼まない）", () => {
  for (const [lon, lat] of [[136.66, 36.56], [123.0, 24.1], [145.8, 43.4]]) for (const z of [9, 14, 15, 16, 18]) {
    const { x, y } = KonjakuGeo.position({ lon, lat }, z), cells = layHeightCells({ left: x * 256 - 640, top: y * 256 - 450, w: 1280, h: 900, z });
    assert.ok(cells.length > 0);
    for (const { key, zoom, bounds } of cells) assert.deepEqual(plain(KonjakuGeo.tilesWithin(bounds, zoom).map((tile) => `${zoom}/${tile.x}/${tile.y}`)), [key]);
  }
});

test("小さい絵は、点が乗っている 1 枚の中だけから切り取る。点は、できるだけ真ん中", () => {
  const size = { width: 192, height: 144 }, pointAt = (x, y) => ({ lon: KonjakuGeo.longitude(58217 + x / 256, 16), lat: KonjakuGeo.latitude(25812 + y / 256, 16) });
  for (const [x, y, left, top] of [[128, 128, 32, 56], [3, 250, 0, 112], [255, 2, 64, 0]]) {
    const cut = cropTile(pointAt(x, y), 16, size);
    assert.deepEqual([cut.x, cut.y, Math.round(cut.left), Math.round(cut.top)], [58217, 25812, left, top]);
    assert.ok(Math.abs(cut.spot.left - (x - left) / 1.92) < .01 && Math.abs(cut.spot.top - (y - top) / 1.44) < .01, `${x},${y}`);
  }
});
