// 地図の部品の振る舞い。何を敷くか、どの返事を数えるか。絵は頼まず、描く口に来た物へ、検査が返事をする。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMapBehavior } from "../../public/map/konjaku-map.js";
import { longitude, latitude } from "../../public/domain/point/geo.js";
import { tileCredit } from "../../public/text/map-credit.js";

const ZOOM = 16, pointAt = (x, y) => ({ lon: longitude(x / 256, ZOOM), lat: latitude(y / 256, ZOOM) });   // 地図の画素の、その点
const HERE = pointAt(1000 * 256 + 90.5, 2000 * 256 + 90.5), AWAY = pointAt(1010 * 256 + 90.5, 2000 * 256 + 90.5);
const photoOf = (key) => ({ key, zoom: ZOOM, urlAt: (...place) => [key, ...place].join("/") });
const WINDOW = { width: 320, height: 240 };   // HERE では、横 2 枚・縦 2 枚に掛かる
const setUp = ({ size = { width: 375, height: 667 }, isStarted = true } = {}) => {
  const told = [], asked = [], seen = new Set();
  let drawn = [], aim = null, shownCredit = null, answerAtOnce = null;
  const map = createMapBehavior({ measure: () => size, tell: (detail) => told.push(detail), draw: ({ tiles, aimY, credit }) => {
    drawn = tiles; aim = aimY; shownCredit = credit;
    for (const tile of tiles) if (!seen.has(tile)) { seen.add(tile); asked.push(tile.url); if (answerAtOnce) map.arrive(tile, answerAtOnce); }
  } });
  if (isStarted) map.start();
  return { map, resize(next) { size = next; map.resize(); }, change(next) { size = next; }, told, asked, last: () => told.at(-1), tiles: () => [...drawn], aim: () => aim, credit: () => shownCredit,
    hereTile: () => drawn.find(({ url }) => url.endsWith("/1000/2000")), cache: (arrival) => { answerAtOnce = arrival; } };
};
const counts = ({ key, loaded, failed, total, center }) => [key, loaded, failed, total, center];

test("器の大きさだけ、1 対 1 で敷く。印の高さを渡すと、その高さに場所が来る", () => {
  const { map, asked, tiles, aim, hereTile } = setUp();
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  assert.deepEqual(asked, [999, 1000, 1001].flatMap((x) => [1999, 2000, 2001].map((y) => `1961/16/${x}/${y}`)));
  const at = () => [hereTile().left, hereTile().top].map((side) => Math.round(parseFloat(side) * 10) / 10);
  assert.deepEqual(at(), [97, 243]);   // 187.5 - 90.5、333.5 - 90.5
  map.setAim(200);
  assert.deepEqual([...at(), aim()], [97, 109.5, 200]); assert.equal(tiles()[0].width, "256px");
});

test("広さを渡すと、器の大きさによらず、割合で敷く。1 画素も掛からない枚は頼まない", () => {
  const { map, resize, asked, tiles } = setUp({ size: { width: 0, height: 0 } });
  map.moveTo(HERE); map.show({ photo: photoOf("1961"), span: WINDOW });
  assert.deepEqual(asked, ["1961/16/999/1999", "1961/16/999/2000", "1961/16/1000/1999", "1961/16/1000/2000"]);
  assert.deepEqual([tiles()[3].left, tiles()[3].width], ["21.875%", "80%"]);
  resize({ width: 500, height: 375 }); map.setAim(10);
  assert.equal(asked.length, 4); assert.equal(tiles()[3].top, "12.5%");
});

test("写真を見せているあいだだけ、出典を出す。絵が届く前も、1 枚も届かなくても出す", () => {
  const { map, tiles, credit } = setUp(); assert.equal(credit(), null);
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  assert.deepEqual(credit(), { label: "出典 国土地理院", href: tileCredit.href }); for (const tile of tiles()) map.arrive(tile, "failed");
  map.moveTo(AWAY); assert.deepEqual(credit(), { label: "出典 国土地理院", href: tileCredit.href });
  map.show({ photo: null }); assert.equal(credit(), null);
});

test("端がタイルの境にちょうど重なると、1 対 1 は隣の列も頼み、広さを渡した形は頼まない", () => {
  const size = { width: 320, height: 200 };
  const edge = pointAt(1000 * 256 + 96 + 1e-6, 2000 * 256 + 128), columnsOf = (span) => {
    const { map, tiles } = setUp({ size }); map.moveTo(edge); map.show({ photo: photoOf("a"), span });
    return [...new Set(tiles().map(({ x }) => x))];
  };
  assert.deepEqual([columnsOf(null), columnsOf(size)], [[999, 1000, 1001], [999, 1000]]);
});

test("一部だけ届いても数で分かり、場所の 1 枚が読めないのと、まわりが読めないのを分ける", () => {
  for (const isHereFailed of [true, false]) {
    const { map, last, tiles, hereTile } = setUp();
    map.moveTo(HERE); map.show({ photo: photoOf("1961"), span: WINDOW });
    assert.deepEqual(counts(last()), ["1961", 0, 0, 4, "pending"]);
    const failed = isHereFailed ? hereTile() : tiles()[0];
    for (const tile of tiles()) map.arrive(tile, tile === failed ? "failed" : "loaded");
    assert.deepEqual(counts(last()), ["1961", 3, 1, 4, isHereFailed ? "failed" : "loaded"]);
  }
});

test("1 枚も届かなければ、全部を失敗と数える。頼み直すのは、失敗した枚だけ", () => {
  const { map, last, tiles, asked } = setUp();
  map.moveTo(HERE); map.show({ photo: photoOf("1961"), span: WINDOW });
  for (const tile of tiles()) map.arrive(tile, "failed");
  assert.deepEqual(counts(last()), ["1961", 0, 4, 4, "failed"]);
  map.show({ photo: photoOf("1961") }); assert.equal(asked.length, 4, "敷き直しただけで、頼み直した");
  map.reload(); assert.equal(asked.length, 8); assert.deepEqual(counts(last()), ["1961", 0, 0, 4, "pending"]);
  map.arrive(tiles()[0], "loaded"); map.arrive(tiles()[1], "failed"); map.reload();
  assert.deepEqual(asked.slice(8), [tiles()[1].url]);
});

test("前の年代と、前の場所の遅れた返事は、数えず、知らせない。同じ年代へ戻ったあとでも", () => {
  const { map, told, last, tiles } = setUp(), show = (key, center = HERE) => { map.moveTo(center); map.show({ photo: photoOf(key) }); return tiles(); };
  const first = show("1961"), other = show("1974"), again = show("1961"), before = told.length;
  for (const tile of [...first, ...other]) map.arrive(tile, "loaded");
  assert.equal(told.length, before); assert.deepEqual(counts(last()), ["1961", 0, 0, 9, "pending"]);
  const away = show("1961", AWAY), moved = told.length;
  for (const tile of again) map.arrive(tile, "failed");
  assert.equal(told.length, moved);
  map.arrive(away[0], "loaded"); assert.equal(last().loaded, 1);
  map.show({ photo: null }); const closed = told.length;
  map.arrive(away[1], "loaded"); assert.equal(told.length, closed, "しまったあとに、知らせた"); assert.equal(tiles().length, 0);
});

test("少し動かしたら、掛かったままの枚は頼み直さず、届いた数も残る", () => {
  const { map, asked, tiles, last } = setUp();
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  for (const tile of tiles()) map.arrive(tile, "loaded");
  map.moveTo(pointAt(1000 * 256 + 220, 2000 * 256 + 90.5));   // 東へ半枚ほど。西の 1 列が外れる
  assert.equal(asked.length, 9); assert.deepEqual(counts(last()), ["1961", 6, 0, 6, "loaded"]);
});

test("ブラウザが持っていた絵は、初めの知らせから、届いたと数える", () => {
  const { map, told, cache } = setUp(); cache("loaded");
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  assert.deepEqual(told.map(counts), [["1961", 9, 0, 9, "loaded"]]);
});

test("付く前に頼まれた物は、付いてから敷く。返事を待つ途中で外すと、そのあとの返事は捨て、付け直すと敷き直す", () => {
  const { map, asked, told, tiles, last } = setUp({ isStarted: false });
  map.moveTo(HERE); map.show({ photo: photoOf("1961") }); assert.deepEqual([asked.length, told.length], [0, 0]);
  map.start(); assert.equal(asked.length, 9);
  const [first, ...waiting] = tiles(); map.arrive(first, "loaded"); map.stop(); map.setAim(300); map.arrive(waiting[0], "failed");
  assert.deepEqual([asked.length, told.length], [9, 2], "外れているのに、頼んだか、知らせた");
  map.start(); assert.equal(asked.length, 18);
  for (const tile of waiting) map.arrive(tile, "failed");   // 外す前の返事が、付け直したあとに来る
  assert.equal(told.length, 3); assert.deepEqual(counts(last()), ["1961", 0, 0, 9, "pending"]);
  for (const tile of tiles()) map.arrive(tile, "loaded");
  assert.deepEqual(counts(last()), ["1961", 9, 0, 9, "loaded"]);
});

test("器の大きさが替わったら、真ん中の場所を替えずに敷き直す。増えるのは、新しく見える枚だけ。高さと印が一緒に替わっても、途中の形の分は頼まない", () => {
  const { map, resize, asked, told, hereTile } = setUp();
  map.moveTo(HERE); map.show({ photo: photoOf("1961") }); map.setAim(300); const before = told.length;
  resize({ width: 375, height: 667 }); assert.equal(told.length, before, "替わっていないのに、敷き直した");
  resize({ width: 800, height: 667 }); assert.equal(asked.length, 12); assert.equal(Math.round(parseFloat(hereTile().left) * 10) / 10, 309.5);
  const other = setUp({ size: { width: 200, height: 700 } });
  other.map.setAim(300); other.map.moveTo(HERE); other.map.show({ photo: photoOf("1961") }); const first = other.asked.length;
  other.change({ width: 200, height: 300 }); other.map.setAim(80); other.map.resize();
  assert.equal(other.asked.length, first);
});
