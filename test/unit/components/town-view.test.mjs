// 街の立体の、三角と見る向きの計算と、いつ描いていつ片づけるか。描き手は作り物。本物の絵は、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { START_EYE, buildMesh, createTownBehavior, moveEye, projectPlace, toEyeMatrix } from "../../../public/components/town-view/town-view.js";

const ringOf = (...spots) => spots.map(([x, z]) => ({ x, z }));
const SQUARE = ringOf([0, 0], [10, 0], [10, 10], [0, 10]), HOLE = ringOf([3, 3], [6, 3], [6, 6], [3, 6]), HOOK = ringOf([0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]);
const trianglesOf = (mesh) => Array.from({ length: mesh.length / 18 }, (_, i) => [0, 6, 12].map((at) => ({ place: [...mesh.slice(i * 18 + at, i * 18 + at + 3)], facing: [...mesh.slice(i * 18 + at + 3, i * 18 + at + 6)] })));
// 三角の広さと、角の並びから決まる表の向き。mesh に書いた向きとは別に出す
const measure = (triangle) => {
  const [a, b, c] = triangle.map(({ place }) => place), [u, v] = [b, c].map((to) => to.map((value, i) => value - a[i]));
  const across = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...across);
  return { area: long / 2, front: across.map((value) => value / long) };
};
const sum = (values) => values.reduce((total, value) => total + value, 0), near = (a, b, margin = 1e-4) => assert.ok(Math.abs(a - b) < margin, `${a} ≠ ${b}`);

test("屋根は底と同じ広さで、壁はすき間なく囲む。穴の在る底も、へこんだ底も、どちら回りでも", () => {
  // 名、輪、底の広さ、縁の長さ
  const cases = [["四角", [SQUARE], 100, 40], ["へこんだ形", [HOOK], 64, 40], ["穴の在る形", [SQUARE, HOLE], 91, 52], ["2 つの穴", [SQUARE, ringOf([1, 1], [2, 1], [2, 2], [1, 2]), ringOf([7, 7], [9, 7], [9, 9], [7, 9])], 95, 52],
    ["手前の穴の向こうに、奥の穴が在る形", [[0, 0, 100], [40, 40, 20], [15, 15, 10]].map(([x, z, size]) => ringOf([x, z], [x + size, z], [x + size, z + size], [x, z + size])), 9500, 520],
    ["同じ点が続く形", [ringOf([0, 0], [10, 0], [10, 0], [10, 10], [0, 10])], 100, 40]];
  for (const [what, rings, area, around] of cases) for (const turned of [rings, rings.map((ring) => ring.toReversed())]) {
    const triangles = trianglesOf(buildMesh([{ height: 5, rings: turned }])), roof = triangles.filter(([{ facing }]) => facing[1] === 1), walls = triangles.filter(([{ facing }]) => facing[1] === 0);
    near(sum(roof.map((triangle) => measure(triangle).area)), area); near(sum(walls.map((triangle) => measure(triangle).area)), around * 5);
    assert.ok(triangles.flat().every(({ facing }) => facing.every(Number.isFinite)), what); assert.ok(roof.flat().every(({ place }) => place[1] === 5), what);
    for (const triangle of triangles.filter((one) => measure(one).area > 1e-6)) measure(triangle).front.forEach((value, i) => near(value, triangle[0].facing[i]));   // 書いた向きと、角の回り方が合う
  }
});

test("壁は外を向く。穴の壁は、穴の中を向く", () => {
  const walls = trianglesOf(buildMesh([{ height: 5, rings: [SQUARE, HOLE] }])).filter(([{ facing }]) => facing[1] === 0);
  const facingAt = (axis, value) => walls.find((triangle) => triangle.every(({ place }) => place[axis] === value))[0].facing.map(Math.round);
  assert.deepEqual([facingAt(0, 0), facingAt(0, 10), facingAt(2, 0), facingAt(2, 10)].map(([x, , z]) => [x || 0, z || 0]), [[-1, 0], [1, 0], [0, -1], [0, 1]]);
  assert.deepEqual([facingAt(0, 3), facingAt(0, 6), facingAt(2, 3), facingAt(2, 6)].map(([x, , z]) => [x || 0, z || 0]), [[1, 0], [-1, 0], [0, 1], [0, -1]]);
});

test("向きは、決めた範囲から出ない。回すのは、何周でもできる", () => {
  const far = moveEye(START_EYE, { zoom: 1e-6, tilt: 99 }), close = moveEye(START_EYE, { zoom: 1e6, tilt: -99 });
  assert.deepEqual([far.distance, far.tilt, close.distance, close.tilt], [1400, 1.5, 150, 0.2]);
  let eye = START_EYE; for (let i = 0; i < 48; i++) eye = moveEye(eye, { turn: Math.PI / 12 });
  near(Math.cos(eye.turn - START_EYE.turn), 1); assert.ok(Math.abs(eye.turn) < 2 * Math.PI); assert.equal(eye.distance, START_EYE.distance);
});

test("場所は、見る向きのとおりに映る。映らない場所は null", () => {
  const from = (eye, place) => projectPlace(toEyeMatrix({ turn: 0, tilt: 0.5, distance: 500, ...eye }, 2), { x: 0, y: 0, z: 0, ...place });
  const middle = from({}, { z: 40 }); near(middle.left, 0.5); near(middle.top, 0.5); near(from({ turn: 2 }, {}).left, 0.5); near(from({ turn: 2 }, {}).top, from({}, {}).top);   // 真ん中を軸に回る
  assert.ok(from({}, { x: 100 }).left > 0.6 && from({}, { x: -100 }).left < 0.4 && from({}, { y: 50 }).top < 0.45 && from({}, { z: -100 }).top < 0.5);   // 南から見る。東は右、高い所と北は上
  assert.ok(from({ turn: Math.PI }, { x: 100 }).left < 0.4 && from({ distance: 250 }, { x: 50 }).left > from({}, { x: 50 }).left);
  assert.ok(from({ turn: Math.PI / 2 }, { z: -100 }).left > 0.6);   // 東から見ると、北は右
  near(from({}, { x: 100, z: 40 }).left - 0.5, 100 / 500 / Math.tan(19 * Math.PI / 180) / 2 / 2);   // 上下に 38 度が入る
  assert.deepEqual([from({}, { x: 5000 }), from({}, { z: 700 }), from({}, { y: 900 })], [null, null, null]);
});

const TOWN = { buildings: [], ground: "地面", area: { left: -50, top: -50, width: 100, height: 100 }, pins: [{ x: 0, y: 10, z: 0, label: "印" }, { x: 9999, y: 0, z: 0, label: "外" }] };
const create = ({ size = { width: 200, height: 100 }, open } = {}) => {
  const log = [], state = { size, pins: [], lost: null, log };
  const fake = (town, lost) => { log.push("開く"); state.lost = lost; return { setGround: (ground) => log.push(`地面 ${ground}`), recolor: () => log.push("色"), draw: (matrix) => { state.matrix = matrix; log.push("描く"); }, close: () => log.push("閉じる") }; };
  const behavior = createTownBehavior({ measure: () => state.size, open: open ?? fake, placePins: (pins) => { state.pins = pins.map(({ label }) => label); }, fail: () => log.push("描けない") });
  return { behavior, state, take: () => log.splice(0).join(" ") };
};

test("付いていて大きさが在るときだけ描く。建物は、替わるまで作り直さない", () => {
  const { behavior, state, take } = create({ size: { width: 0, height: 0 } });
  behavior.show(TOWN); behavior.start(); assert.equal(take(), "");
  state.size = { width: 200, height: 100 }; behavior.resize(); assert.equal(take(), "開く 地面 地面 描く"); assert.deepEqual(state.pins, ["印"]);
  behavior.move({ turn: 1 }); behavior.recolor(); behavior.setGround("次"); assert.equal(take(), "描く 色 描く 地面 次 描く");
  behavior.stop(); assert.equal(take(), "閉じる"); assert.deepEqual(state.pins, []);
  behavior.move({ turn: 1 }); behavior.setGround("外した間"); assert.equal(take(), "");
  behavior.start(); assert.equal(take(), "開く 地面 外した間 描く");
  behavior.show({ ...TOWN, ground: null }); assert.equal(take(), "閉じる 開く 地面 null 描く"); assert.deepEqual(state.matrix, toEyeMatrix(START_EYE, 2));   // 前の街の向きを、持ち越さない
  behavior.clear(); behavior.resize(); behavior.setGround("消したあと"); behavior.reset(); assert.equal(take(), "閉じる"); assert.deepEqual(state.pins, []);
});

test("描けない端末では 1 度だけ知らせ、試し続けない。途中で描けなくなっても同じ。渡し直せば、また試す", () => {
  let opened = 0;
  const broken = create({ open: () => { opened++; throw new Error("no webgl2"); } });
  broken.behavior.start(); broken.behavior.show(TOWN); broken.behavior.resize(); broken.behavior.move({ turn: 1 });
  assert.deepEqual([opened, broken.take()], [1, "描けない"]);
  broken.behavior.show(TOWN); assert.deepEqual([opened, broken.take()], [2, "描けない"]);
  const { behavior, state, take } = create();
  behavior.start(); behavior.show(TOWN); take(); state.lost(); behavior.resize();
  assert.equal(take(), "閉じる 描けない"); assert.deepEqual(state.pins, []);
});

test("引いて回すのは、初めに置いた 1 本だけ。2 本目を置いても離しても、向きは飛ばない", () => {
  const { behavior, state } = create();
  behavior.start(); behavior.show(TOWN);
  const mustFace = (change) => toEyeMatrix(moveEye(START_EYE, change), 2).forEach((value, i) => near(state.matrix[i], value));
  assert.equal(behavior.press(1, { x: 100, y: 50 }), true); assert.equal(behavior.press(2, { x: 180, y: 50 }), false);
  behavior.drag(2, { x: 20, y: 90 }); behavior.release(2); mustFace({});
  behavior.drag(1, { x: 50, y: 50 }); mustFace({ turn: Math.PI / 4 });   // 幅 200 の 1/4
  behavior.release(1); behavior.drag(1, { x: 0, y: 50 }); mustFace({ turn: Math.PI / 4 });
  behavior.press(3, { x: 0, y: 0 }); behavior.stop(); behavior.start(); assert.equal(behavior.press(4, { x: 0, y: 0 }), true);   // 引いている間に外されても、次を受ける
});
