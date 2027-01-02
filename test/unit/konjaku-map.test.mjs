// 地図の部品の振る舞い。何を敷くか、どの返事を数えるか。絵は頼まず、描く口に来た物へ、検査が返事をする。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMapBehavior } from "../../public/map/konjaku-map.js";
import { longitude, latitude, position, tilesWithin } from "../../public/domain/point/geo.js";
import { LEGEND, createLandCoverMap, measureLandCover } from "../../public/domain/land/land-cover.js";
import { listLandCoverRows } from "../../public/application/land/land-cover-rows.js";
import { tileCredit } from "../../public/text/map-credit.js";

const ZOOM = 16, pointAt = (x, y) => ({ lon: longitude(x / 256, ZOOM), lat: latitude(y / 256, ZOOM) });   // 地図の画素の、その点
const HERE = pointAt(1000 * 256 + 90.5, 2000 * 256 + 90.5), AWAY = pointAt(1010 * 256 + 90.5, 2000 * 256 + 90.5);
const photoOf = (key) => ({ key, zoom: ZOOM, urlAt: (...place) => [key, ...place].join("/") });
const WINDOW = { width: 320, height: 240 };   // HERE では、横 2 枚・縦 2 枚に掛かる
const setUp = ({ size = { width: 375, height: 667 }, isStarted = true } = {}) => {
  const told = [], baseTold = [], asked = [], seen = new Set();
  let drawn = [], base = null, aim = null, shownCredit = null, answerAtOnce = null;
  const map = createMapBehavior({ measure: () => size, tell: (detail) => told.push(detail), tellBase: (detail) => baseTold.push(detail), draw: ({ tiles, aimY, credit, painter, isWaterShown, stretch }) => {
    base = { painter, isWaterShown, stretch };
    drawn = tiles; aim = aimY; shownCredit = credit;
    for (const tile of tiles) if (!seen.has(tile)) { seen.add(tile); asked.push(tile.url); if (answerAtOnce) map.arrive(tile, answerAtOnce); }
  } });
  if (isStarted) map.start();
  return { map, resize(next) { size = next; map.resize(); }, change(next) { size = next; }, told, baseTold, asked, base: () => base, last: () => told.at(-1), tiles: () => [...drawn], aim: () => aim, credit: () => shownCredit,
    hereTile: () => drawn.find(({ url }) => url.endsWith("/1000/2000")), cache: (arrival) => { answerAtOnce = arrival; } };
};
// 土地の色。返事は、検査が answer で渡し、finish で読み終える
const setUpColors = (size = { width: 375, height: 667 }) => {
  const told = [], frames = [], added = [], reads = []; let shown = null, credit = null;
  const map = createMapBehavior({ measure: () => size, tell() {}, tellColors: (detail) => told.push(detail), canvas: { begin: (frame) => frames.push(frame), add: (...part) => added.push(part) }, draw: (given) => { shown = given.colors; credit = given.credit; } });
  const colorsOf = (key = "a", more = {}) => ({ key, zoom: ZOOM, opacity: 0.5, isBaseGray: true, ...more, readWithin: (bounds, { signal, onMap }) => new Promise((end) => { reads.push({ key, bounds, signal, onMap, end }); }) });
  const answer = (x, y) => ({ state: "ok", value: { image: `絵 ${x}/${y}`, map: `区分 ${x}/${y}`, bounds: { northWest: pointAt(x * 256, y * 256) } } });
  const finish = async (read, result = { state: "ok", errorCode: null }) => { read.end(result); await new Promise(setImmediate); };
  map.start();
  return { map, resize(next) { size = next; map.resize(); }, told, frames, added, reads, colorsOf, answer, finish, last: () => told.at(-1), shown: () => shown, credit: () => credit };
};
const colorCounts = ({ state, loaded, absent, failed, pictures }) => [state, loaded, absent, failed, pictures.length];
const round = (value) => Math.round(value * 10) / 10;
const counts = ({ key, loaded, failed, total, center }) => [key, loaded, failed, total, center];

test("器の大きさだけ、1 対 1 で敷く。印の高さを渡すと、その高さに場所が来る", () => {
  const { map, asked, tiles, aim, hereTile } = setUp();
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  assert.deepEqual(asked, [999, 1000, 1001].flatMap((x) => [1999, 2000, 2001].map((y) => `1961/16/${x}/${y}`)));
  const at = () => [hereTile().left, hereTile().top].map((side) => Math.round(parseFloat(side) * 10) / 10);
  assert.deepEqual(at(), [97, 243]);   // 187.5 - 90.5、333.5 - 90.5
  map.moveTo(HERE, { aimY: 200 });
  assert.deepEqual([...at(), aim()], [97, 109.5, 200]); assert.equal(tiles()[0].width, "256px");
});

test("広さを渡すと、器の大きさによらず、割合で敷く。1 画素も掛からない枚は頼まない", () => {
  const { map, resize, asked, tiles } = setUp({ size: { width: 0, height: 0 } });
  map.moveTo(HERE); map.show({ photo: photoOf("1961"), span: WINDOW });
  assert.deepEqual(asked, ["1961/16/999/1999", "1961/16/999/2000", "1961/16/1000/1999", "1961/16/1000/2000"]);
  assert.deepEqual([tiles()[3].left, tiles()[3].width], ["21.875%", "80%"]);
  resize({ width: 500, height: 375 }); map.moveTo(HERE, { aimY: 10 });
  assert.equal(asked.length, 4); assert.equal(tiles()[3].top, "12.5%");
});

test("写真を見せているあいだだけ、出典を出す。絵が届く前も、1 枚も届かなくても出す", () => {
  const { map, tiles, credit } = setUp(); assert.equal(credit(), null);
  map.moveTo(HERE); map.show({ photo: photoOf("1961") });
  assert.deepEqual(credit(), { label: "出典 国土地理院", href: tileCredit.href }); for (const tile of tiles()) map.arrive(tile, "failed");
  map.moveTo(AWAY); assert.deepEqual(credit(), { label: "出典 国土地理院", href: tileCredit.href });
  map.show({ photo: null }); assert.equal(credit(), null);
  map.show({ base: { zoom: 16, painters: [() => ({ credit: { sentence: "下地", isProcessed: false }, getStatus: () => "ok", render() {}, dispose() {} })] } });
  assert.deepEqual(credit(), { label: "出典 国土地理院", href: tileCredit.href }, "下地だけの地図");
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
  const [first, ...waiting] = tiles(); map.arrive(first, "loaded"); map.stop(); map.moveTo(HERE, { aimY: 300 }); map.arrive(waiting[0], "failed");
  assert.deepEqual([asked.length, told.length], [9, 2], "外れているのに、頼んだか、知らせた");
  map.start(); assert.equal(asked.length, 18);
  for (const tile of waiting) map.arrive(tile, "failed");   // 外す前の返事が、付け直したあとに来る
  assert.equal(told.length, 3); assert.deepEqual(counts(last()), ["1961", 0, 0, 9, "pending"]);
  for (const tile of tiles()) map.arrive(tile, "loaded");
  assert.deepEqual(counts(last()), ["1961", 9, 0, 9, "loaded"]);
});

test("器の大きさが替わったら、真ん中の場所を替えずに敷き直す。増えるのは、新しく見える枚だけ。器と印、場所と印が一緒に替わっても、途中の形の分は頼まない", () => {
  const { map, resize, asked, told, hereTile } = setUp();
  map.moveTo(HERE, { aimY: 300 }); map.show({ photo: photoOf("1961") }); const before = told.length;
  resize({ width: 375, height: 667 }); assert.equal(told.length, before, "替わっていないのに、敷き直した");
  resize({ width: 800, height: 667 }); assert.equal(asked.length, 12); assert.equal(Math.round(parseFloat(hereTile().left) * 10) / 10, 309.5);
  const other = setUp({ size: { width: 200, height: 700 } });
  other.map.moveTo(HERE, { aimY: 300 }); other.map.show({ photo: photoOf("1961") }); const first = other.asked.length;
  other.change({ width: 200, height: 300 }); other.map.moveTo(HERE, { aimY: 80 }); other.map.resize();
  assert.equal(other.asked.length, first);
  other.map.moveTo(pointAt(1000 * 256 + 90.5, 2000 * 256 + 90.5 - 400), { aimY: 80 - 400 });   // 場所と印が同じだけ上がる。映っている所は同じ
  assert.equal(other.asked.length, first);
});

// 下地の描き手の偽物。返事は report で替える。log は、頼まれたことの順
const fakePainters = ({ zoom = ZOOM, failCreate = false, failRender = false } = {}) => {
  const log = [], made = {};
  const painterOf = (name, { hasParts, fails }) => ({ changed }) => {
    if (fails === "create") throw new Error("作れない");
    let status = "pending";
    log.push(`${name} 作る`);
    return made[name] = { surface: name, text: hasParts ? "字" : null, water: hasParts ? "水" : null, credit: { sentence: name, isProcessed: hasParts },
      render(range) { if (fails === "render") throw new Error("描けない"); this.range = range; log.push(`${name} 描く`); },
      getStatus: () => status, report(next) { status = next; changed(); },
      colorScheme: () => log.push(`${name} 色み`), dispose: () => log.push(`${name} 片づける`),
      ...(hasParts && { setWaterVisible: (isShown) => log.push(`${name} 水 ${isShown}`), excludeMarkNames: (names) => log.push(`${name} 印の名 ${names.length}`) }) };
  };
  return { log, made, base: { zoom, painters: [painterOf("線の地図", { hasParts: true, fails: failCreate ? "create" : failRender ? "render" : null }), painterOf("絵の地図", { hasParts: false })] } };
};
const PROCESSED = { credit: { sentence: "線の地図", isProcessed: true }, hasLabels: true }, PICTURE = { credit: { sentence: "絵の地図", isProcessed: false }, hasLabels: false };

test("下地には、真ん中の場所が印の高さに来る範囲を渡す。動かすと範囲が動き、写真を見せると、そう伝える", () => {
  const { map, baseTold, base, asked } = setUp(), { base: given, made } = fakePainters();
  map.moveTo(HERE); map.show({ base: given });
  const range = () => { const { left, top, ...rest } = made["線の地図"].range; return [Math.round(left * 10) / 10, Math.round(top * 10) / 10, rest]; };
  const rest = { w: 375, h: 667, z: ZOOM, coveredTop: 0, photoMode: false, scale: 1 };
  assert.deepEqual(range(), [256090.5 - 187.5, 512090.5 - 333.5, rest]);
  assert.deepEqual([base().painter.surface, baseTold, asked], ["線の地図", [PROCESSED], []]);
  map.moveTo(AWAY, { aimY: 200, coveredTop: 60 }); map.show({ photo: photoOf("1961") });
  assert.deepEqual(range(), [258650.5 - 187.5, 512090.5 - 200, { ...rest, coveredTop: 60, photoMode: true }]);
  assert.equal(baseTold.length, 1, "替えていないのに、知らせた");
});

test("広さを渡した地図の下地は、その広さだけを描き、器に合わせて伸ばす倍率を受け取る。器の大きさが替わると、倍率だけが替わる", () => {
  const { map, resize, base, asked } = setUp({ size: { width: 240, height: 180 } }), { base: given, made, log } = fakePainters();
  map.moveTo(HERE, { aimY: 20, coveredTop: 60 }); map.show({ base: given, photo: photoOf("1961"), span: WINDOW });
  const range = { left: 1000 * 256 + 90 - 160, top: 2000 * 256 + 90 - 120, w: 320, h: 240, z: ZOOM, coveredTop: 0, photoMode: true };
  assert.deepEqual([made["線の地図"].range, base().stretch], [{ ...range, scale: 0.75 }, { ...WINDOW, x: 0.75, y: 0.75 }]); const count = asked.length;
  resize({ width: 480, height: 360 });
  assert.deepEqual([made["線の地図"].range, base().stretch, asked.length], [{ ...range, scale: 1.5 }, { ...WINDOW, x: 1.5, y: 1.5 }, count]);
  resize({ width: 480, height: 360 }); assert.deepEqual(log, ["線の地図 作る", "線の地図 描く", "線の地図 描く"]);
});

test("下地を出したまま、広さを渡しても、やめても、同じ描き手が描き直し、前の面を残さない。外して付け直しても同じ", () => {
  const { map, base, baseTold } = setUp(), { base: given, log, made } = fakePainters();
  map.moveTo(HERE); map.show({ base: given }); const actual = made["線の地図"].range;
  map.show({ span: WINDOW }); assert.deepEqual([made["線の地図"].range.w, base().stretch?.width], [320, 320]);
  map.show({ span: null }); assert.deepEqual([made["線の地図"].range, base().stretch], [actual, null]);
  assert.deepEqual([log, baseTold.length], [["線の地図 作る", "線の地図 描く", "線の地図 描く", "線の地図 描く"], 1]);
  map.stop(); map.show({ span: WINDOW }); map.start();
  assert.deepEqual([log.slice(4), base().stretch?.width], [["線の地図 片づける", "線の地図 作る", "線の地図 描く"], 320]);
  map.show({ base: null }); assert.deepEqual([log.at(-1), base().painter], ["線の地図 片づける", null]);
});

test("器が測れないあいだは、広さを渡した地図の下地も作らない", () => {
  const { map, resize } = setUp({ size: { width: 0, height: 0 } }), { base, log } = fakePainters();
  map.moveTo(HERE); map.show({ base, span: WINDOW }); assert.deepEqual(log, []);
  resize({ width: 320, height: 240 }); assert.deepEqual(log, ["線の地図 作る", "線の地図 描く"]);
});

test("下地をあとから読めなくなったら、片づけて次の描き手に替え、出典も替える。写真は頼み直さない。前の描き手の遅れた返事は聞かない", () => {
  const { map, baseTold, base, asked } = setUp(), { base: given, log, made } = fakePainters();
  map.moveTo(HERE); map.show({ base: given, photo: photoOf("1961") }); const count = asked.length, first = made["線の地図"];
  first.report("ok"); assert.equal(baseTold.length, 1);
  first.report("unreachable");
  assert.deepEqual(log, ["線の地図 作る", "線の地図 描く", "線の地図 片づける", "絵の地図 作る", "絵の地図 描く"]);
  assert.deepEqual([base().painter.surface, baseTold, asked.length], ["絵の地図", [PROCESSED, PICTURE], count]);
  const before = log.length; first.report("unreachable"); assert.equal(log.length, before);
  map.stop(); map.start(); assert.deepEqual(log.slice(before), ["絵の地図 片づける", "絵の地図 作る", "絵の地図 描く"], "読めなかった描き手を、もう一度試した");
  map.stop(); assert.equal(log.at(-1), "絵の地図 片づける");
});

test("下地を作れないときも、描けないときも、次の描き手に替える。最後の描き手の失敗は、隠さない", () => {
  for (const failure of [{ failCreate: true }, { failRender: true }]) {
    const { map, baseTold } = setUp(), { base } = fakePainters(failure);
    map.moveTo(HERE); map.show({ base }); assert.deepEqual(baseTold, [PICTURE]);
    const alone = setUp(); alone.map.moveTo(HERE);
    assert.throws(() => alone.map.show({ base: { ...base, painters: base.painters.slice(0, 1) } }), /作れない|描けない/);
  }
});

test("水と印の名は、下地を作る前に頼んでも届く。同じ名は 2 度渡さない。水の無い描き手では、水の層を出さない", () => {
  const { map, base } = setUp(), { base: given, log, made } = fakePainters(), names = [{ x: 1, y: 2, sentence: "寺" }];
  map.setWater(true); map.setMarkNames(names); map.moveTo(HERE); map.show({ base: given });
  assert.deepEqual(log, ["線の地図 作る", "線の地図 水 true", "線の地図 印の名 1", "線の地図 描く"]); assert.equal(base().isWaterShown, true);
  map.setMarkNames([...names]); map.setWater(true); assert.equal(log.length, 4);
  map.setMarkNames([]); map.setWater(false); assert.deepEqual(log.slice(4), ["線の地図 印の名 0", "線の地図 水 false", "線の地図 描く"]);
  map.setWater(true); made["線の地図"].report("unreachable"); assert.equal(base().isWaterShown, false);
});

test("隠れていて測れないあいだと、場所が決まる前は、下地を作らない。しまうと片づけて、出典も無くなる", () => {
  const { map, resize, baseTold, base } = setUp({ size: { width: 0, height: 0 } }), { base: given, log } = fakePainters();
  map.show({ base: given }); map.moveTo(HERE); assert.deepEqual([log, baseTold], [[], []]);
  resize({ width: 375, height: 667 }); assert.deepEqual(log, ["線の地図 作る", "線の地図 描く"]);
  map.show({ base: null }); assert.deepEqual([log.at(-1), base().painter, baseTold.at(-1)], ["線の地図 片づける", null, { credit: null, hasLabels: false }]);
});

test("明暗が替わったと言われたら、いまの描き手にだけ、1 回伝える。下地が無ければ、何もしない", () => {
  const { map, baseTold, asked } = setUp(), { base, log, made } = fakePainters();
  map.recolor(); map.moveTo(HERE); map.recolor(); map.show({ base });
  const count = () => log.filter((line) => line.endsWith("色み"));
  map.recolor(); assert.deepEqual([count(), baseTold.length, asked.length], [["線の地図 色み"], 1, 0]);
  made["線の地図"].report("unreachable"); map.recolor(); assert.deepEqual(count(), ["線の地図 色み", "絵の地図 色み"]);
  map.show({ base: null }); map.recolor(); assert.equal(count().length, 2);
});

// 下地の描き手 1 つ。足りない所だけ渡す
const painterWith = (log, name, pictures = {}) => ({ changed }) => ({ surface: name, text: null, water: null, credit: { sentence: name, isProcessed: false },
  render() {}, getStatus: () => "ok", colorScheme() {}, dispose: () => log.push(`${name} 片づける`), ...pictures.at?.(changed), ...pictures });
// 描いている途中で「読めない」と言う。終わらなくなったら、数で止める
const failsWhileDrawing = (log) => { let isUnread = false, count = 0; return { at: (changed) => ({ getStatus: () => (isUnread ? "unreachable" : "pending"),
  render() { if (++count > 20) throw new Error("描き直しが終わらない"); isUnread = true; log.push("描く"); changed(); } }) }; };

test("描いている途中で読めなくなっても、次の描き手に 1 回だけ替える。最後の描き手も読めなければ、そこで止まる", () => {
  const { map, base, baseTold, told } = setUp(), log = [];
  map.moveTo(HERE); map.show({ photo: photoOf("1961"), base: { zoom: ZOOM, painters: ["1", "2"].map((name) => painterWith(log, name, failsWhileDrawing(log))) } });
  assert.deepEqual([log, base().painter.surface, baseTold.length, told.length], [["描く", "1 片づける", "描く"], "2", 1, 1]);
});

test("描いている途中で読めなくなり、最後の描き手が例外なら、その例外が出る", () => {
  const { map } = setUp(), log = [], fail = () => { throw new Error("最後の失敗"); };
  map.moveTo(HERE);
  assert.throws(() => map.show({ base: { zoom: ZOOM, painters: [painterWith(log, "1", failsWhileDrawing(log)), painterWith(log, "2", { render: fail })] } }), /最後の失敗/);
  assert.deepEqual(log, ["描く", "1 片づける"]);
});

test("描き手が 1 つも無ければ、下地を出さない。写真は出る", () => {
  const { map, base, baseTold, asked } = setUp();
  map.moveTo(HERE); map.show({ base: { zoom: ZOOM, painters: [] }, photo: photoOf("1961") });
  assert.deepEqual([base().painter, baseTold, asked.length], [null, [], 9]);
});

test("作ったあとの支度で失敗した描き手も、片づけてから替える", () => {
  const fail = () => { throw new Error("支度できない"); };
  for (const broken of [{ water: "水", setWaterVisible: fail }, { excludeMarkNames: fail }]) {
    const { map, base } = setUp(), log = [];
    map.setWater(true); map.setMarkNames([{ x: 1, y: 2, sentence: "寺" }]); map.moveTo(HERE);
    map.show({ base: { zoom: ZOOM, painters: [painterWith(log, "1", broken), painterWith(log, "2")] } });
    assert.deepEqual([log, base().painter.surface], [["1 片づける"], "2"]);
  }
});

test("外しているあいだに下地をしまうと、付け直したときに、出典が無くなったと知らせる", () => {
  const { map, baseTold } = setUp(), { base } = fakePainters();
  map.moveTo(HERE); map.show({ base }); map.stop(); map.show({ base: null }); assert.equal(baseTold.length, 1);
  map.start(); assert.deepEqual(baseTold.slice(1), [{ credit: null, hasLabels: false }]);
});

// ---- 土地の色 ----

test("土地の色は、映っている所だけを読み、届いた順に描く。読めた・無い・読めないを別の数で、読めないわけも知らせる", async () => {
  const { map, told, frames, added, reads, colorsOf, answer, finish, last, credit } = setUpColors();
  map.moveTo(HERE); map.show({ colors: colorsOf() });
  const [{ bounds, onMap }] = reads, toPixel = (point) => { const { x, y } = position(point, ZOOM); return [round(x * 256 - 1000 * 256), round(y * 256 - 2000 * 256)]; };
  assert.deepEqual([toPixel(bounds.northWest), toPixel(bounds.southEast)], [[-97, -243], [278, 424]]);   // 90.5 - 187.5、90.5 - 333.5
  assert.deepEqual([frames.length, frames[0].width, frames[0].height, colorCounts(last())], [1, 375, 667, ["pending", 0, 0, 0, 0]]);
  onMap(answer(1000, 2000)); onMap({ state: "absent", errorCode: "notFound" }); onMap({ state: "unreachable", errorCode: "timeout" }); onMap({ state: "unreachable", errorCode: "badResponse" }); onMap(answer(999, 2000));
  assert.deepEqual(added.map(([image, left, top]) => [image, round(left), round(top)]), [["絵 1000/2000", 97, 243], ["絵 999/2000", -159, 243]]);
  assert.equal(told.length, 1, "そろう前に、そろったと知らせた");
  await finish(reads[0]);
  assert.deepEqual([told.length, colorCounts(last()), last().errorCodes], [2, ["done", 2, 1, 2, 2], ["timeout", "badResponse"]]);
  const { pictures: [{ map: landCover, x, y, left, top }], key, zoom, width } = last(); assert.deepEqual([landCover, x, y, round(left), round(top), key, zoom, width], ["区分 1000/2000", 1000, 2000, 97, 243, "a", ZOOM, 375]);
  assert.equal(credit().label, "出典 国土地理院");
  map.moveTo(AWAY); await finish(reads[1], { state: "unreachable", errorCode: "network" });   // 1 枚も頼めなかった
  assert.deepEqual([colorCounts(last()), last().errorCodes], [["done", 0, 0, 1, 0], ["network"]]);
});

test("場所か資料が替わったら、前の読みを止める。前の返事があとに届いても、描かず、知らせない", async () => {
  for (const change of ["場所", "資料"]) {
    const { map, told, added, reads, colorsOf, answer, finish } = setUpColors();
    map.moveTo(HERE); map.show({ colors: colorsOf() }); reads[0].onMap(answer(1000, 2000));
    if (change === "場所") map.moveTo(AWAY); else map.show({ colors: colorsOf("b") });
    assert.deepEqual(reads.map(({ signal }) => signal.aborted), [true, false], change);
    const x = change === "場所" ? 1010 : 1000;
    reads[1].onMap(answer(x, 2000)); await finish(reads[1]);   // あとの読みが、先に終わる
    reads[0].onMap(answer(999, 2000)); reads[0].onMap({ state: "unreachable", errorCode: "timeout" }); await finish(reads[0]);
    assert.deepEqual(added.map(([image]) => image), ["絵 1000/2000", `絵 ${x}/2000`], change);
    const key = change === "場所" ? "a" : "b";
    assert.deepEqual(told.map((detail) => [detail.key, ...colorCounts(detail)]), [["a", "pending", 0, 0, 0, 0], [key, "pending", 0, 0, 0, 0], [key, "done", 1, 0, 0, 1]], change);
  }
});

test("濃さだけを替えても、ほかの物を見せても、色は読み直さない", () => {
  const { map, told, frames, reads, colorsOf, shown } = setUpColors();
  map.moveTo(HERE); map.show({ colors: colorsOf() });
  map.show({ colors: colorsOf("a", { opacity: 0.9 }) }); map.show({ photo: null }); map.resize();
  assert.deepEqual([reads.length, frames.length, told.length, shown().opacity], [1, 1, 1, 0.9]);
});

test("しまうと、読むのを止め、描いた色も出典も無くなる。外したあとの返事は捨て、付け直すと読み直す", async () => {
  const { map, told, frames, added, reads, colorsOf, answer, finish, credit } = setUpColors();
  map.show({ colors: colorsOf() }); assert.equal(reads.length, 0, "場所が決まる前に読んだ");
  map.moveTo(HERE); map.show({ colors: null });
  assert.deepEqual([reads[0].signal.aborted, frames.at(-1), credit()], [true, null, null]);
  map.show({ colors: colorsOf() }); map.stop(); reads[1].onMap(answer(1000, 2000)); await finish(reads[1]); map.show({ photo: null });
  assert.deepEqual([added.length, told.length, reads.length], [0, 2, 2]);
  map.start(); assert.equal(reads.length, 3);
});

test("広さを渡した地図の色は、器の大きさによらず、その広さを読む。器が測れないあいだは、1 対 1 の色を読まない", () => {
  const { map, frames, reads, colorsOf } = setUpColors({ width: 0, height: 0 });
  map.moveTo(HERE); map.show({ colors: colorsOf() }); assert.equal(reads.length, 0);
  map.show({ span: WINDOW }); assert.deepEqual([reads.length, frames.at(-1)], [1, { left: 1000 * 256 + 90 - 160, top: 2000 * 256 + 90 - 120, ...WINDOW, zoom: ZOOM }]);
});

test("経度 180 をまたぐ所では、読まずに、0 枚と知らせる", async () => {
  const { map, reads, colorsOf, last } = setUpColors();
  map.moveTo({ lon: 179.9999, lat: 35 }); map.show({ colors: colorsOf() }); await new Promise(setImmediate);
  assert.deepEqual([reads.length, colorCounts(last())], [0, ["done", 0, 0, 0, 0]]);
});

// 1 画素ごとに区分が替わる 1 枚。端の 1 列や 1 行を数え落とすと、数も、広さの並ぶ区分の順も替わる
const stripedMap = createLandCoverMap(Uint8ClampedArray.from(Array.from({ length: 256 * 256 }, (_, i) => LEGEND[(i % 256 + 3 * Math.floor(i / 256)) % LEGEND.length].color).flatMap(({ red, green, blue }) => [red, green, blue, 255])), 256);
test("土地の色は、画面が画素で持つ位置から数えたのと、同じ枚・同じ数・同じ順になる。端が画素やタイルの境に在っても、半端でも", async () => {
  const size = { width: 21, height: 13 }, [width, height] = [size.width, size.height]; let tieCount = 0;
  for (const aimY of [6, 6.5, 4.3]) for (const fraction of [0, 0.5, 0.01]) for (let step = 0; step < 40; step++) {
    const left = 58208 * 256 - 20 + step + fraction, top = 25725 * 256 - 12 + step % 14 + fraction, name = [aimY, fraction, step].join();   // タイルの角のまわり
    const tiles = tilesWithin({ northWest: pointAt(left, top), southEast: pointAt(left + width, top + height) }, ZOOM), expected = tiles.map(({ x, y }) => ({ map: stripedMap, left: x * 256 - left, top: y * 256 - top }));
    const { map, reads, colorsOf, finish, last } = setUpColors(size);
    map.moveTo(pointAt(left + width / 2, top + aimY), { aimY, coveredTop: 0 }); map.show({ colors: colorsOf() });
    assert.deepEqual(tilesWithin(reads[0].bounds, ZOOM), tiles, name);
    for (const { x, y } of tiles) reads[0].onMap({ state: "ok", value: { image: null, map: stripedMap, bounds: { northWest: pointAt(x * 256, y * 256) } } });
    await finish(reads[0]);
    const measured = measureLandCover(expected, size); if (new Set(measured.shares.map(({ pixelCount }) => pixelCount)).size < measured.shares.length) tieCount++;
    assert.deepEqual(measureLandCover(last().pictures, size), measured, name);
    assert.deepEqual(listLandCoverRows(last().pictures, size, { currentKey: "paddy" }), listLandCoverRows(expected, size, { currentKey: "paddy" }), name);
    assert.deepEqual(["left", "top"].map((edge) => Math.floor(last()[edge] / 256)), [left, top].map((edge) => Math.floor(edge / 256)), name);
  }
  assert.ok(tieCount > 0, "広さの並ぶ所を試していない");
});

test("色の頼み直しは、いまの所に読めなかった枚が在るときだけ。前の所の分では頼み直さず、外れているあいだも頼まない", async () => {
  const { map, told, reads, colorsOf, answer, finish, last } = setUpColors(), unread = { state: "unreachable", errorCode: "timeout" };
  map.reloadColors(); map.moveTo(HERE); map.show({ colors: colorsOf() }); map.reloadColors(); assert.equal(reads.length, 1, "まだ何も届いていないのに、頼み直した");
  reads[0].onMap(answer(1000, 2000)); reads[0].onMap(unread); await finish(reads[0]);
  map.moveTo(HERE); assert.equal(reads.length, 1, "頼まれていないのに、頼み直した");
  map.reloadColors(); map.reloadColors(); assert.deepEqual([reads.length, last().state], [2, "pending"]);
  reads[1].onMap(answer(1000, 2000)); reads[1].onMap({ state: "absent", errorCode: "notFound" }); await finish(reads[1]);
  assert.deepEqual([told.length, colorCounts(last())], [4, ["done", 1, 1, 0, 1]]);
  map.reloadColors(); assert.equal(reads.length, 2, "全部に答えが在るのに、頼み直した");
  map.moveTo(AWAY); reads[2].onMap(unread); map.reloadColors(); assert.deepEqual([reads.length, reads[2].signal.aborted], [4, true]);   // 読んでいる途中でも、読めなかった枚が在れば
  reads[3].onMap(unread); map.moveTo(HERE); map.reloadColors(); assert.equal(reads.length, 5);
  reads[4].onMap(unread); map.stop(); map.reloadColors(); assert.equal(reads.length, 5);
  map.start(); map.reloadColors(); assert.equal(reads.length, 6);
});

test("塗る関数で渡した 1 枚は、広い地図の枚でも、その 1 枚の四角と、点の位置で塗らせる。投げたら、その 1 枚だけ、読めなかった枚に数える", async () => {
  const told = [], painted = [], size = { width: 320, height: 240 }, left = 1000 * 256 + 90.5 - 160, top = 2000 * 256 + 90.5 - 120; let end;
  const map = createMapBehavior({ draw() {}, tell() {}, measure: () => size, tellColors: (detail) => told.push(detail),
    canvas: { begin() {}, add() {}, paint: (paint, area, locate) => { paint(); painted.push([area, locate(HERE)]); }, measureUncolored: () => 0.25 } });
  const mapOf = (x, y, width, paint) => ({ state: "ok", value: { paint, map: `${x}/${y}`, bounds: { northWest: pointAt(x * 256, y * 256), southEast: pointAt((x + width) * 256, (y + width) * 256) } } });
  map.start(); map.moveTo(HERE); assert.equal(map.measureUncolored(), null, "まだ、色を見せていない");
  map.show({ colors: { key: "a", zoom: ZOOM, opacity: 1, isBaseGray: false, readWithin: (_bounds, { onMap }) => new Promise((done) => {
    onMap(mapOf(1000, 2000, 8, () => {})); onMap(mapOf(999, 2000, 1, () => { throw new Error("塗れない"); })); onMap(mapOf(999, 1999, 1, () => {})); end = done; }) } });
  assert.equal(map.measureUncolored(), null, "途中"); end({ state: "ok", errorCode: null }); await new Promise(setImmediate);
  const { state, loaded, failed, errorCodes, pictures } = told.at(-1);
  assert.deepEqual([state, loaded, failed, errorCodes, pictures.map((picture) => picture.map), map.measureUncolored()], ["done", 2, 1, [null], ["1000/2000", "999/1999"], 0.25]);
  const [{ left: x, top: y, right, bottom }, at] = painted[0];
  assert.deepEqual([x, y, right, bottom, at.x, at.y].map(round), [1000 * 256 - left, 2000 * 256 - top, 1008 * 256 - left, 2008 * 256 - top, 160, 120].map(round));
  map.show({ colors: null }); assert.equal(map.measureUncolored(), null, "しまった");
});
