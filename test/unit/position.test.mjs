// 位置の知らせ。いつ、何回、どの場所が届くか。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPosition, createCamera, createLayerSwitch, toScreen, toGround, SETTLE_MS } from "../../public/application/position.js";

// 時計は手で進める。場所は、比べやすい字にする
const setUp = () => {
  const errors = [], waits = [];
  const map = { center: "A" };
  const position = createPosition({
    readPoint: () => map.center, report: (error) => errors.push(error.message),
    startWait: (run, ms) => { const wait = { run, ms }; waits.push(wait); return () => { const i = waits.indexOf(wait); if (i >= 0) waits.splice(i, 1); }; },
  });
  const pass = () => { for (const { run } of waits.splice(0)) run(); };
  const record = () => { const seen = []; position.onPlace(({ state, point }) => { seen.push(`${state} ${point}`); }); return seen; };
  return { position, map, errors, waits, pass, record };
};
const later = () => new Promise((resolve) => setTimeout(resolve));

test("範囲は描くたびに届き、選んだ場所は止まってから 1 回だけ届く", () => {
  const { position, map, waits, pass, record } = setUp(), views = [], places = record();
  position.onView((view) => { views.push(view); });
  for (let i = 0; i < 10; i++) position.showView(i);
  assert.deepEqual([views.length, places], [10, []]);
  for (const center of ["B", "C"]) { map.center = center; position.settleLater(); }
  assert.deepEqual(waits.map(({ ms }) => ms), [SETTLE_MS], "待つのは、あとの 1 つだけ");
  pass();
  assert.deepEqual(places, ["moving null", "moving null", "selected C"]);
});

test("待つ時間は 350 ミリ秒", () => { assert.equal(SETTLE_MS, 350); });

test("場所は、決まった時に読む。待つあいだに地図が動けば、動いた先になる", () => {
  const { position, map, pass, record } = setUp(), places = record();
  position.settleLater(); map.center = "B"; pass();
  assert.equal(places.at(-1), "selected B");
});

test("開いたときは待たずに届き、「途中」を挟まない", () => {
  const { position, waits, record } = setUp(), places = record();
  position.settleNow();
  assert.deepEqual([places, waits.length], [["selected A"], 0]);
});

test("触って止めると届かず、離すと待ち直して届く。「途中」は増えない", () => {
  const { position, waits, pass, record } = setUp(), places = record();
  position.settleLater(); position.hold(); pass();
  assert.deepEqual(places, ["moving null"]);
  position.resume();
  assert.deepEqual(waits.map(({ ms }) => ms), [SETTLE_MS]);
  position.resume(); pass();
  assert.deepEqual(places, ["moving null", "selected A"], "続けて離しても 1 回");
});

test("途中のあいだも前の場所は残り、その答えは捨てない。次が決まると止める", () => {
  const { position, map, pass } = setUp(), places = [];
  position.onPlace((place) => { places.push(place); });
  position.settleNow(); map.center = "B"; position.settleLater();
  const [first, moving] = places;
  assert.deepEqual([moving.state, moving.point, moving.signal === first.signal, first.signal.aborted], ["moving", "A", true, false]);
  pass();
  assert.deepEqual([first.signal.aborted, places.at(-1).point, places.at(-1).signal.aborted], [true, "B", false]);
});

test("同じ場所を選び直しても、もう一度届く。読めなかった答えを、引き直せる", () => {
  const { position, pass, record } = setUp(), places = record();
  position.settleNow(); position.settleLater(); pass();
  assert.deepEqual(places, ["selected A", "moving A", "selected A"]);
});

test("discard は、いまの場所の答えだけを止める。待っている次の場所は届く", () => {
  const { position, map, pass } = setUp(), places = [];
  position.discard();
  position.onPlace((place) => { places.push(place); });
  position.settleNow(); map.center = "B"; position.settleLater(); position.discard();
  assert.equal(places[0].signal.aborted, true);
  pass();
  assert.deepEqual([places.at(-1).point, places.at(-1).signal.aborted], ["B", false]);
});

test("あとから登録しても、いまの場所がすぐ届く。まだ何も無ければ届かない", () => {
  const { position, record } = setUp(), early = record();
  assert.deepEqual(early, []);
  position.settleNow();
  assert.deepEqual(record(), ["selected A"]);
  position.settleLater();
  assert.deepEqual(record(), ["moving A"], "途中でも、前の場所が分かる");
});

test("登録した順に届き、解除すると届かない。知らせの途中で解除しても", () => {
  const { position } = setUp(), seen = [];
  position.onView(() => { seen.push("1"); stop(); });
  const stop = position.onView(() => { seen.push("2"); });
  position.onView(() => { seen.push("3"); });
  position.showView("範囲"); position.showView("範囲");
  assert.deepEqual(seen, ["1", "3", "1", "3"]);
});

test("1 つが落ちても、ほかへ届く。あとから落ちた物も外に出る", async () => {
  const { position, errors, pass } = setUp();
  let count = 0;
  position.onPlace(() => { throw new Error("すぐ"); });
  position.onPlace(async () => { await null; throw new Error("あとで"); });
  position.onPlace(() => { count++; });
  position.settleLater(); pass(); await later();
  assert.equal(count, 2, "落ちても、待つのは止まらない");
  assert.deepEqual(errors, ["すぐ", "すぐ", "あとで", "あとで"]);
});

test("report を渡さないときと、report が落ちたときも、後ろへ届き、間違いは外へ出る", async () => {
  const caught = [], before = process.listeners("uncaughtException");
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", (error) => caught.push(error.message));
  let count = 0;
  try {
    for (const report of [undefined, () => { throw new Error("report"); }]) {
      const position = createPosition({ readPoint: () => "A", report });
      position.onPlace(() => { throw new Error("受け手"); });
      position.onPlace(() => { count++; });
      position.settleNow(); await later();
    }
  } finally {
    process.removeAllListeners("uncaughtException");
    for (const listener of before) process.on("uncaughtException", listener);
  }
  assert.deepEqual([count, caught], [2, ["受け手", "受け手", "report"]]);
});

test("受け手の中で次の知らせを出しても、古い値はあとから届かない", () => {
  const { position, map, waits, pass } = setUp(), views = [], places = [];
  position.onView((view) => { if (view === 1) position.showView(2); });
  position.onView((view) => { views.push(view); });
  position.showView(1);
  assert.deepEqual(views, [2]);

  let hasSelected = false;
  position.onPlace(() => { if (!hasSelected) { hasSelected = true; map.center = "B"; position.settleNow(); } });
  position.onPlace(({ state, point }) => { places.push(`${state} ${point}`); });
  position.settleLater();
  assert.deepEqual([places, waits.length], [["selected B"], 0], "選び直したあとに、前の分の時計を始めない");
  pass();
  assert.deepEqual(places, ["selected B"]);
});

// 一式を 2 つ持つ入れ替え。届いた物と、外した物を、順に控える
const setUpSwitch = () => {
  const { position } = setUp(), seen = [];
  const layer = (name) => ({ draw: (view) => { seen.push(`${name} ${view}`); }, hide: () => { seen.push(`${name} を外す`); } });
  const layers = createLayerSwitch(position.onView, { none: [], one: [layer("色")], two: [layer("写真"), layer("枠")] });
  const taken = () => seen.splice(0);
  return { position, layers, taken };
};

test("入れ替えると、前の一式は外れて届かなくなり、次の一式に 1 回ずつ届く", () => {
  const { position, layers, taken } = setUpSwitch();
  position.showView("A");
  layers.leave("one"); layers.enter("one");
  assert.deepEqual(taken(), ["色 A"]);
  layers.leave("two"); position.showView("B");
  assert.deepEqual(taken(), ["色 を外す"], "外してから登録するまでは、どちらにも届かない");
  layers.enter("two");
  assert.deepEqual(taken(), ["写真 B", "枠 B"]);
  layers.leave("none"); layers.enter("none"); position.showView("C");
  assert.deepEqual(taken(), ["写真 を外す", "枠 を外す"]);
  layers.enter("one"); layers.enter("two");
  assert.deepEqual(taken(), ["色 C", "色 を外す", "写真 C", "枠 C"], "外すのを忘れても、2 つ重ならない");
});

test("同じ名を何度渡しても、外さず、登録も増えない", () => {
  const { position, layers, taken } = setUpSwitch();
  position.showView("A"); layers.enter("one"); taken();
  for (let i = 0; i < 3; i++) { layers.leave("one"); layers.enter("one"); }
  assert.deepEqual(taken(), []);
  position.showView("B");
  assert.deepEqual(taken(), ["色 B"]);
});

test("地面の位置と画面の位置を行き来できる", () => {
  const view = { left: 1000, top: 2000, w: 390, h: 844, z: 16, coveredTop: 60 };
  assert.deepEqual(toScreen(view, [1010, 1980]), [10, -20]);
  assert.deepEqual(toGround(view, [10, -20]), [1010, 1980]);
});

// 世界は 1 度が 10 画素。縦は南が正
const camera = (point = { lon: 100, lat: 20 }) => createCamera({ point, toPixel: ({ lon, lat }) => ({ x: lon * 10, y: -lat * 10 }), toPoint: ({ x, y }) => ({ lon: x / 10, lat: -y / 10 }) });

test("真ん中を移すと、移す前から後を引いた分が返る。その分だけずらして描けば、画面は移す前のまま", () => {
  const map = camera(), seen = { w: 400, h: 800, z: 16, aimY: 300, coveredTop: 60 }, before = map.viewOf({ ...seen, offset: { x: 0, y: 0 } });
  const distance = map.moveTo({ lon: 103, lat: 19 });
  assert.deepEqual([distance, map.point()], [{ x: -30, y: -10 }, { lon: 103, lat: 19 }]);
  assert.deepEqual(map.viewOf({ ...seen, offset: distance }), before);
});

test("真ん中を画素で動かすと、右と下が正", () => {
  const map = camera();
  map.moveBy({ x: 20, y: 50 });
  assert.deepEqual(map.point(), { lon: 102, lat: 15 });
});

test("世界の端を越えて動かすと、経度は端で止まって読める。戻せば、動かした分だけ戻る", () => {
  for (const side of [1, -1]) {
    const map = camera({ lon: 179 * side, lat: 0 });
    map.moveBy({ x: 30 * side, y: 0 });
    assert.equal(map.point().lon, 180 * side);
    map.moveBy({ x: -30 * side, y: 0 });
    assert.equal(map.point().lon, 179 * side);
  }
});

test("映っている範囲では、真ん中の場所が、横は幅の半分、縦は渡した高さに来る", () => {
  const view = camera().viewOf({ w: 390, h: 844, z: 16, aimY: 250, coveredTop: 60, offset: { x: 0, y: 0 } });
  assert.deepEqual(toScreen(view, [1000, -200]), [195, 250]);
  assert.deepEqual([view.w, view.h, view.z, view.coveredTop], [390, 844, 16, 60]);
});

// 地図画面の「地図を描く物」の並びを切り出し、範囲を 1 回知らせて、呼ばれた順を見る。
//   「近く」が後ろへ回ると、重ねた所の名が、動く前の印の所に残る。出典が前へ回ると、消えた物の出典を言う
test("地図画面: 範囲が替わると「近く」の印を置き直してから、重ねた所の名と出典を合わせる", () => {
  const code = readFileSync(new URL("../../public/pages/top.js", import.meta.url), "utf8"), lines = code.split("\n").filter((line) => line.includes("position.onView(listener)"));
  assert.equal(lines.length, 1, "地図を描く物の並びを切り出せない（この検査は何も見ていない）");
  const { position } = setUp(), called = [], record = (name) => () => { called.push(name); };
  const parts = { basemap: { render: record("下地") }, placeBorder: record("輪"), nearby: { render: record("近く") }, mapHint: { sync: record("重ねた所の名") }, announceCredit: record("出典"), isCovered: () => false, position };
  new Function(...Object.keys(parts), lines[0])(...Object.values(parts));
  position.showView({});
  assert.deepEqual(called, ["下地", "輪", "近く", "重ねた所の名", "出典"]);
});
