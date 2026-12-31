// マウスの下に在るものの名と、その置き場（public/map/hint.js）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuGeo } = loadScript(["domain/displacement.js", "domain/geo.js"]);
const { boundsOf, shapeNameAt, pixelNameAt, placeHint } = loadScript("map/hint.js", { KonjakuGeo }).KonjakuHint;
const withBounds = (shape) => ({ ...shape, bounds: boundsOf(shape.geometry) });
const ring = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

test("塗った形: 上に塗った色の名を言う。穴の中と、塗っていない所では、何も言わない", () => {
  const shapes = [{ name: "下", geometry: { type: "Polygon", coordinates: [ring(0, 0, 10, 10), ring(4, 4, 6, 6)] } },
    { name: "上", geometry: { type: "MultiPolygon", coordinates: [[ring(8, 0, 12, 10)], [ring(20, 0, 22, 2)]] } }].map(withBounds);
  for (const [label, x, y, expected] of [["下だけ", 1, 1, "下"], ["重なる所", 9, 1, "上"], ["離れた面", 21, 1, "上"], ["穴の中", 5, 5, ""], ["外", 15, 5, ""]])
    assert.equal(shapeNameAt({ lon: x, lat: y }, shapes), expected, label);
  assert.equal(shapeNameAt({ lon: 1, lat: 1 }, []), "", "まだ何も塗っていない");
});

test("形を囲む四角: 離れた面も入れて囲む。面の無い形は、どこも囲まない", () => {
  assert.deepEqual({ ...boundsOf({ type: "MultiPolygon", coordinates: [[ring(8, 1, 12, 10)], [ring(20, 0, 22, 2)]] }) }, { west: 8, south: 0, east: 22, north: 10 });
  for (const geometry of [null, { type: "Point", coordinates: [1, 1] }, { type: "Polygon", coordinates: [] }]) assert.equal(shapeNameAt({ lon: 1, lat: 1 }, [withBounds({ name: "無い", geometry })]), "");
});

test("四角で先に外しても、全部の縁をたどったときと同じ名になる", () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // へこみの在る、でこぼこの形。半分は穴を開け、いくつかは離れた面を足す
  const blob = (x, y, size) => { const points = Array.from({ length: 24 }, (_, i) => { const r = size * (.3 + .7 * random()), a = i / 24 * 2 * Math.PI; return [x + r * Math.cos(a), y + r * Math.sin(a)]; }); return [...points, points[0]]; };
  const face = (x, y, size, hasHole) => [blob(x, y, size), ...(hasHole ? [blob(x, y, size * .25)] : [])];
  const shapes = Array.from({ length: 60 }, (_, i) => { const x = random() * 100, y = random() * 100, size = 2 + random() * 14;
    return withBounds({ name: `形${i}`, geometry: i % 5 ? { type: "Polygon", coordinates: face(x, y, size, i % 2) } : { type: "MultiPolygon", coordinates: [face(x, y, size, i % 2), face(random() * 100, random() * 100, size, false)] } }); });
  const nameByFullSearch = (x, y) => shapes.findLast(({ geometry }) => KonjakuGeo.isInsidePolygon({ lon: x, lat: y }, geometry))?.name ?? "";
  // でたらめな点と、縁の角、囲む四角の角
  const points = [...Array.from({ length: 4000 }, () => [random() * 120 - 10, random() * 120 - 10]), ...shapes.flatMap(({ geometry }) => KonjakuGeo.polygons(geometry).flat(2)),
    ...shapes.flatMap(({ bounds: b }) => [[b.west, b.south], [b.east, b.north], [b.west, b.north], [b.east, b.south]])];
  let found = 0;
  for (const [x, y] of points) { const expected = nameByFullSearch(x, y); if (expected) found++; assert.equal(shapeNameAt({ lon: x, lat: y }, shapes), expected, `${x}, ${y}`); }
  assert.ok(found > 500 && points.length - found > 500, `形の中と外の、両方を見ていない: ${found} / ${points.length}`);
});

test("塗った絵: その画素の名を言う。色の無い所、凡例に無い色、読めていないタイルでは、何も言わない", () => {
  const pixels = new Uint8Array(256 * 256); pixels[0] = 1; pixels[256 * 255 + 255] = 2; pixels[1] = 255;
  const tiles = new Map([["3,5", pixels]]), left = 3 * 256, top = 5 * 256;
  for (const [label, x, y, expected] of [["左上の角", 0, 0, "田"], ["画素の中の端数", .9, .9, "田"], ["右下の角", 255.5, 255.5, "湿地"], ["色が無い", 5, 5, ""],
    ["凡例に無い", 1, 0, ""], ["隣の、読めていないタイル", 256, 0, ""]]) assert.equal(pixelNameAt(left + x, top + y, tiles, ["田", "湿地"]), expected, label);
});

test("明治期の色: どの色に重ねても、凡例と同じ名を言う", () => {
  const { SWALE, classify, toNamedCounts } = loadScript("domain/land/land-cover-classes.js").KonjakuSwale, names = SWALE.map((c) => c.name);
  SWALE.forEach((c, i) => {
    const pixels = new Uint8Array(256 * 256), counts = new Uint32Array(256); pixels[0] = i + 1; counts[i + 1] = 1;
    const name = pixelNameAt(0, 0, new Map([["0,0", pixels]]), names);
    assert.equal(name, classify(...c.rgb).name); assert.deepEqual([...toNamedCounts(counts).keys()], [name]);
  });
});

const place = (x, y, obstacles) => { const r = placeHint({ point: { x, y }, gap: 20, width: 100, height: 40, bounds: { width: 400, height: 300 }, obstacles }); return [r.x, r.y]; };

test("置く所: 印のすぐ上。入らないか、ほかのものに掛かるときは、下、右、左", () => {
  const above = { left: 190, right: 210, top: 100, bottom: 120 }, below = { left: 190, right: 210, top: 175, bottom: 200 }, right = { left: 225, right: 240, top: 140, bottom: 160 }, left = { left: 100, right: 120, top: 140, bottom: 160 };
  assert.deepEqual(place(200, 150), [150, 90]);
  assert.deepEqual(place(200, 30), [150, 50], "上に入らない");
  assert.deepEqual(place(200, 150, [above]), [150, 170], "上が塞がっている");
  assert.deepEqual(place(200, 150, [above, below]), [220, 130]);
  assert.deepEqual(place(200, 150, [above, below, right]), [80, 130]);
  assert.deepEqual(place(200, 150, [above, below, right, left]), [150, 90], "どこも塞がっていれば、いつもの上");
  for (const x of [0, 5, 395, 400]) { const [l] = place(x, 150); assert.ok(l >= 0 && l + 100 <= 400, `地図の外へ出る: ${x}`); }
});
