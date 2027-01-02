// 動かせる地図の部品の振る舞い。触る・押す・外から動かすと、真ん中と見えている範囲がどこへ行き、何を知らせるか。時計と描く時は、手で進める。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHand } from "../../public/map/hand.js";
import { createMapBehavior } from "../../public/map/konjaku-map.js";

// 縮尺 1 の世界は 512 画素。経度 0・緯度 0 が (256, 256)。1 画素は、経度で 360 / 512 度
const SIZE = { width: 300, height: 200 }, CENTER = { lon: 0, lat: 0 }, lonAt = (x) => x * 360 / 512;
const at = (clientX, clientY, pointerId = 1) => ({ pointerId, pointerType: "touch", clientX, clientY });
const round = (value) => Math.round(value * 1e6) / 1e6 + 0;
const setUp = ({ canMove = true, point = CENTER } = {}) => {
  const told = [], drawn = []; let size = SIZE, time = 0, frames = new Map(), count = 0;
  const painter = { surface: null, text: null, water: null, credit: { sentence: "", isProcessed: false }, render: ({ left, top }) => drawn.push([round(left), round(top)]), getStatus: () => "ok", dispose() {} };
  const map = createMapBehavior({ draw() {}, tell() {}, measure: () => size, tellMove: (name, detail) => told.push([name, detail]),
    createHand: canMove ? (ports) => createHand({ ...ports, now: () => time, requestFrame: (run) => { frames.set(++count, run); return count; }, cancelFrame: (frame) => frames.delete(frame), showSliding() {} }) : null });
  map.moveTo(point); map.show({ base: { zoom: 1, painters: [() => painter] } }); map.start();
  const names = () => told.splice(0).map(([name]) => name), corner = () => { const { left, top } = map.getRange(); return [round(left), round(top)]; };
  names();
  return { map, names, told, corner, drawn, center: () => { const { lon, lat } = map.getCenter(); return [round(lon / 360 * 512), round(lat)]; }, waiting: () => frames.size,
    hide() { size = { width: 0, height: 0 }; map.resize(); },
    pass(ms) { time += ms; const due = frames; frames = new Map(); for (const run of due.values()) run(); } };
};

test("引くと、指に付いて範囲が替わり、そのつど描く。離したときに 1 回だけ、引き終わりを知らせる", () => {
  const { map, names, corner, center, drawn } = setUp();
  assert.deepEqual(map.getRange(), { left: 106, top: 156, w: 300, h: 200, z: 1, coveredTop: 0 });
  map.press(at(100, 100)); map.drag(at(105, 100)); assert.deepEqual([corner(), names()], [[106, 156], []], "まだ引いていない");
  map.drag(at(140, 100)); map.drag(at(140, 90)); map.release(at(140, 90), { x: 140, y: 90 });
  assert.deepEqual([corner(), drawn.at(-1), center()[0], names()], [[66, 166], [66, 166], -40, ["range-change", "range-change", "move-end"]]);
});

test("引かずに離すと、押した所の点だけを知らせ、地図は動かない。上の端からの高さが替わっていても、点は指の下", () => {
  const { map, told, corner } = setUp();
  map.setAim({ aimY: 60, coveredTop: 20 }); assert.deepEqual([corner(), map.getRange().coveredTop], [[106, 196], 20]); told.length = 0;
  map.press(at(0, 0)); map.release(at(3, 4), { x: 190, y: 60 });
  assert.equal(told.length, 1); const [name, { x, y, point }] = told[0];
  assert.deepEqual([name, x, y, round(point.lon), round(point.lat), corner()], ["press", 190, 60, round(lonAt(40)), 0, [106, 196]]);
});

test("すべって動かすと、いま見えている所から始まり、0.2 秒で着く。真ん中は、始めから着く所", () => {
  const { map, names, corner, center, pass, waiting } = setUp(), goal = { lon: lonAt(40), lat: 0 };
  map.moveTo(goal, { isSliding: true }); assert.deepEqual([corner(), center(), names()], [[106, 156], [40, 0], []]);
  pass(100); const [middle] = corner(); assert.ok(middle > 106 && middle < 146, `途中が ${middle}`);
  map.moveTo({ lon: lonAt(-40), lat: 0 }, { isSliding: true }); assert.deepEqual([corner()[0], center()[0]], [middle, -40], "すべりの途中で、行き先を替えた");
  pass(100); pass(100); assert.deepEqual([corner(), waiting()], [[66, 156], 0]);
  map.moveTo(goal); assert.deepEqual([corner(), waiting()], [[146, 156], 0], "すべらせない");
});

test("すべっている途中に触ると止まって待たせ、引かずに離すと続きへ。途中で印の高さが替わっても、地面はとばない", () => {
  const { map, names, corner, pass } = setUp();
  map.moveTo({ lon: lonAt(40), lat: 0 }, { isSliding: true }); pass(50); names();
  map.press(at(0, 0)); const stopped = corner(); pass(500); assert.deepEqual([corner(), names()], [stopped, ["hold"]]);
  map.release(at(0, 0), { x: 0, y: 0 }); assert.deepEqual(names(), ["resume", "press"]);
  map.setAim({ aimY: 60 }); assert.deepEqual(corner(), stopped);
  pass(200); assert.deepEqual(corner(), [146, 196]);
});

test("触れている 1 本を終わらせると、押したことにならない。引いていたら引き終わる。ほかの指の取り上げは見ない", () => {
  const { map, names, corner } = setUp(), end = { x: 0, y: 0 };
  map.press(at(0, 0)); map.releaseTouch(); map.release(at(0, 0), end); assert.deepEqual(names(), []);
  map.press(at(0, 0)); map.drag(at(-20, 0)); map.releaseTouch(2); map.drag(at(-30, 0)); assert.deepEqual(corner(), [136, 156]);
  map.releaseTouch(1); map.drag(at(-90, 0)); assert.deepEqual([corner(), names()], [[136, 156], ["range-change", "range-change", "move-end"]]);
});

test("触れているあいだに、しまう・隠れる・広さを決められると、離しても押した所を知らせない", () => {
  for (const change of [({ map }) => map.show({ base: null }), ({ hide }) => hide(), ({ map }) => map.show({ span: { width: 300, height: 200 } })]) {
    const screen = setUp(), { map, names } = screen;
    map.press(at(0, 0)); change(screen); map.release(at(0, 0), { x: 0, y: 0 });
    assert.deepEqual(names(), [], String(change));
  }
});

test("見せる物をしまったあとに引いても、真ん中はとばない。すべりの途中で触ってからでも同じ", () => {
  for (const isSliding of [false, true]) {
    const { map, pass, center } = setUp();
    if (isSliding) { map.moveTo({ lon: lonAt(40), lat: 0 }, { isSliding }); pass(50); }
    map.press(at(0, 0)); const before = center(); map.show({ base: null }); map.drag(at(-40, 0));
    assert.deepEqual(center(), before);
  }
});

test("矢印キーで動き、離すと引き終わる。世界の端より外へ動いても、真ん中の経度は 180 で止まる", () => {
  const { map, names, center } = setUp({ point: { lon: lonAt(240), lat: 0 } }), key = (name) => map.pressKey(name, { hasModifier: false });
  assert.equal(key("ArrowRight"), true); assert.equal(key("Enter"), false); map.releaseKey("ArrowRight");
  assert.deepEqual([center(), names()], [[256, 0], ["hold", "range-change", "move-end"]]);
  key("ArrowLeft"); assert.deepEqual(center(), [240, 0], "戻した分だけ、戻らない");
});

test("操作の部品が無ければ、触っても動かず、何も知らせない。外からは、すべらずに動く", () => {
  const { map, names, corner, waiting } = setUp({ canMove: false });
  map.press(at(0, 0)); map.drag(at(50, 0)); map.release(at(50, 0), { x: 50, y: 0 }); assert.equal(map.pressKey("ArrowLeft", { hasModifier: false }), false);
  map.moveTo({ lon: lonAt(40), lat: 0 }, { isSliding: true });
  assert.deepEqual([corner(), names(), waiting()], [[146, 156], [], 0]);
});

test("画面から外すと、すべりを忘れる。付け直すと、着く所から始まり、範囲をもう一度知らせる", () => {
  const { map, names, corner, waiting } = setUp();
  map.moveTo({ lon: lonAt(40), lat: 0 }, { isSliding: true }); assert.equal(waiting(), 1); names();
  map.stop(); assert.deepEqual([waiting(), names()], [0, []]);
  map.start(); map.drag(at(50, 0)); assert.deepEqual([corner(), names()], [[146, 156], ["range-change"]]);
});
