// 1 本の線のグラフの、置き場所の計算と、描き直しの決まり。1 字の幅を 10 と決めて計る。本物の字の幅は、ブラウザで見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLineGraphBehavior, layGraph } from "../../../public/components/line-graph/line-graph.js";

const SIZE = { width: 400, fontSize: 10 }, widthOf = (_name, text) => text.length * 10;
const EMPTY = { range: { left: -100, right: 100, bottom: 0, top: 10 }, lines: [], gaps: [], ticks: [], ends: { left: "西", right: "東" }, here: null, bands: [], marks: [], label: "読み上げ" };
const lay = (given, size = SIZE) => layGraph({ ...EMPTY, ...given }, size, widthOf);
const pathOf = ({ paths }, name) => paths.filter((path) => path.name === name).map(({ d }) => d);
const textsOf = ({ texts }, name) => texts.filter((text) => text.name === name);
const spotsOf = (d) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const flat = (from, to, y = 8) => [{ x: from, y }, { x: to, y }];
const mustNotOverlap = ({ texts, width }) => {
  for (const a of texts) {
    assert.ok(a.x >= 0 && a.x + widthOf("", a.text) <= width, `枠の外: ${a.text}`);
    for (const b of texts) if (a !== b) assert.ok(Math.abs(a.y - b.y) >= 15 || a.x + widthOf("", a.text) <= b.x || b.x + widthOf("", b.text) <= a.x, `重なる: ${a.text}・${b.text}`);
  }
};

test("範囲を枠いっぱいに描く。線は 1 本ずつで、切れ目を結ばず、切れ目の下は塗らない", () => {
  const picture = lay({ lines: [[{ x: -100, y: 0 }, { x: -20, y: 10 }], [{ x: 20, y: 5 }, { x: 100, y: 5 }]] }), { left, right, top, bottom } = picture.plot;
  const at = (x) => left + ((x + 100) / 200) * (right - left), near = (d, expected) => spotsOf(d).forEach(([x, y], i) => assert.ok(Math.abs(x - expected[i][0]) < 0.01 && Math.abs(y - expected[i][1]) < 0.01, `${d}`));
  const [line] = pathOf(picture, "line"), [ground] = pathOf(picture, "ground"), strokes = line.split("M").slice(1), areas = ground.split("M").slice(1);
  assert.deepEqual([strokes.length, areas.length], [2, 2]);
  near(strokes[0], [[left, bottom], [at(-20), top]]); near(strokes[1], [[at(20), (top + bottom) / 2], [right, (top + bottom) / 2]]);
  assert.ok(Math.max(...spotsOf(areas[0]).map(([x]) => x)) < Math.min(...spotsOf(areas[1]).map(([x]) => x)));
  assert.equal(picture.label, "読み上げ");
});

test("横に長い幅では、線を描く所を高くする。字を大きくしたら、同じ幅でも低いまま", () => {
  const heightOf = (width, fontSize) => { const { plot } = lay({}, { width, fontSize }); return Math.round((plot.bottom - plot.top) / fontSize * 10) / 10; };
  assert.deepEqual([heightOf(340, 10), heightOf(700, 10), heightOf(700, 20)], [8.5, 13, 8.5]);
});

test("点が 0 個、1 つ、全部同じ高さ、幅の無い範囲でも、数でない値を出さない", () => {
  const level = { left: 0, right: 0, bottom: 3, top: 3 };
  const pictures = [lay({}), lay({ lines: [[]] }), lay({ lines: [[{ x: 0, y: 5 }]] }), lay({ lines: [flat(-100, 100, 3)], range: { ...EMPTY.range, bottom: 3, top: 3 } }), lay({ lines: [[{ x: 0, y: 3 }]], range: level, here: { x: 0, y: 3, label: "ここ" } })];
  for (const picture of pictures) assert.doesNotMatch(JSON.stringify(picture), /NaN|Infinity|null,"y|undefined/);
  assert.deepEqual(pictures.slice(0, 2).map((picture) => pathOf(picture, "line")), [[], []]);
  assert.match(pathOf(pictures[2], "line")[0], /^M[\d.]+ [\d.]+h0$/); assert.deepEqual(pathOf(pictures[2], "ground"), []);
  const { plot } = pictures[3]; assert.deepEqual(spotsOf(pathOf(pictures[3], "line")[0]).map(([, y]) => y), Array(2).fill((plot.top + plot.bottom) / 2));
});

test("目盛りは、範囲の中だけ。字が重なる高さなら、強い目盛りを残す。左の幅は、出す字に合わせる", () => {
  const ticks = [{ y: -1, label: "とても長い字" }, { y: 0.4, label: "1m" }, { y: 1, label: "0m", isStrong: true }, { y: 9, label: "10m" }, { y: 11, label: "とても長い字" }];
  const picture = lay({ ticks });
  assert.deepEqual([textsOf(picture, "tick").map(({ text }) => text), textsOf(picture, "tick-strong").map(({ text }) => text)], [["10m"], ["0m"]]);
  assert.deepEqual([pathOf(picture, "tick-line").length, pathOf(picture, "tick-strong-line").length, picture.plot.left], [1, 1, 35]);
  assert.equal(pathOf(lay({ ticks: [{ y: 11, label: "0m", isStrong: true }] }), "tick-strong-line").length, 0);
  mustNotOverlap(picture);
});

test("「ここ」は、縦の線と字と点。高さが無ければ点だけが無い。範囲の外なら、どれも出ない。端では、字を枠の中へ寄せる", () => {
  const shown = (here) => { const picture = lay({ here }); return [pathOf(picture, "here-line").length, textsOf(picture, "here").length, !!picture.dot]; };
  assert.deepEqual([{ x: 0, y: 5, label: "ここ" }, { x: 0, y: null, label: "ここ" }, { x: 101, y: 5, label: "ここ" }, null].map(shown), [[1, 1, true], [1, 1, false], [0, 0, false], [0, 0, false]]);
  const { dot, plot } = lay({ here: { x: 0, y: 5, label: "ここ" } }); assert.deepEqual([dot.x, dot.y], [(plot.left + plot.right) / 2, (plot.top + plot.bottom) / 2]);
  for (const x of [-100, 100]) mustNotOverlap(lay({ here: { x, y: 5, label: "ここ 3776.2m" } }));
});

test("変わり目の字は、「ここ」の字をよけて、そばに出す。遠くへずれるなら、行を足し、その分だけ高くなる", () => {
  const here = { x: 0, y: 5, label: "ここ 3.2m" }, draw = (label, from) => { const picture = lay({ here, marks: [{ from, to: from + 10, label }] }); mustNotOverlap(picture); return [picture, textsOf(picture, "here")[0], textsOf(picture, "mark")[0]]; };
  const [near, hereText, markText] = draw("高くなる", 15); assert.equal(hereText.y, markText.y); assert.ok(markText.x > hereText.x);
  const [far, hereBelow, markAbove] = draw("とても長い名の変わり目がここに在ることを言う字", 5); assert.ok(markAbove.y < hereBelow.y); assert.equal(far.height - near.height, 15);
  const [, , left] = draw("高くなる", -25); assert.ok(left.x < hereText.x);
  assert.equal(textsOf(lay({ marks: [{ from: 0, to: 9, label: "あ".repeat(41) }] }), "mark").length, 0);
  assert.equal(pathOf(near, "mark-area").length, 1);
});

test("切れ目と帯の字は、入るときだけ出し、「ここ」の線をまたがない", () => {
  const here = { x: 0, y: null, label: "ここ" }, label = "標高が無い";
  const seen = (gap, given = { here }) => { const picture = lay({ ...given, gaps: [{ ...gap, label }] }); mustNotOverlap(picture); assert.equal(pathOf(picture, "gap-area").length, 1); return textsOf(picture, "gap")[0]; };
  assert.equal(seen({ from: -5, to: 5 }), undefined);
  assert.equal(seen({ from: -15, to: 15 }), undefined, "線をまたいで出した"); assert.ok(seen({ from: -15, to: 15 }, {}));
  const { plot } = lay({}), middle = (plot.left + plot.right) / 2;
  assert.ok(seen({ from: -60, to: 20 }).x + 50 < middle); assert.ok(seen({ from: -20, to: 60 }).x > middle);
  assert.equal(lay({ gaps: [{ from: 200, to: 300, label }] }).paths.length, 0, "範囲の外の切れ目を塗った");
});

test("帯は、渡した色で線の下だけを塗る。隣り合う帯は、同じ画素で接する。字は、上まで地面が在る所だけ", () => {
  const bands = [{ from: -100, to: -3, color: "red", label: "扇状地" }, { from: -3, to: 100, color: "blue", label: "台地" }], picture = lay({ lines: [flat(-100, 100)], bands });
  const [a, b] = picture.paths.filter(({ name }) => name === "band"), xs = ({ d }) => spotsOf(d).map(([x]) => x);
  assert.deepEqual([a.color, b.color, Math.max(...xs(a)) === Math.min(...xs(b)), Number.isInteger(Math.max(...xs(a)))], ["red", "blue", true, true]);
  assert.deepEqual(textsOf(picture, "band").map(({ text }) => text), ["扇状地", "台地"]); mustNotOverlap(picture);
  const wordsOf = (lines) => textsOf(lay({ lines, bands }), "band").map(({ text }) => text);
  assert.deepEqual(wordsOf([flat(-100, 0), flat(0, 100, 1)]), ["扇状地"], "低い地面に字を置いた");
  assert.deepEqual(wordsOf([flat(-100, -55), flat(-45, 100)]), ["台地"], "切れ目に字を置いた");
  assert.equal(lay({ bands }).paths.length, 0, "線の無い所を塗った");
});

test("両端の字が 1 行に入らなければ、右の字を次の行へ送る", () => {
  const ends = { left: "西 700m", right: "東 700m" }, wide = lay({ ends }), narrow = lay({ ends }, { width: 120, fontSize: 10 });
  const [[a, b], [c, d]] = [wide, narrow].map((picture) => textsOf(picture, "end")); assert.equal(a.y, b.y); assert.ok(d.y > c.y);
  for (const picture of [wide, narrow]) mustNotOverlap(picture);
});

test("点が 10 万でも、置く点は 1px に 4 つまで。山と谷は残る", () => {
  const spots = Array.from({ length: 100001 }, (_, i) => ({ x: -100 + i / 500, y: 5 + Math.sin(i) })); spots[33333].y = 10; spots[66666].y = 0;
  const picture = lay({ lines: [spots] }), ys = spotsOf(pathOf(picture, "line")[0]).map(([, y]) => y);
  assert.ok(ys.length <= 401 * 4, String(ys.length)); assert.deepEqual([Math.min(...ys), Math.max(...ys)], [picture.plot.top, picture.plot.bottom]);
});

test("幅か字の大きさが替わったときだけ描き直す。見えないあいだは描かず、見えたら描く。消したら、大きさが替わっても描かない", () => {
  let size = { width: 0, fontSize: 10 }; const drawn = [], graph = createLineGraphBehavior({ measure: () => size, widthOf, draw: (picture) => drawn.push(picture && [picture.width, picture.label].join()) });
  const resize = (next) => { size = { ...size, ...next }; graph.resize(); return drawn.splice(0); };
  graph.resize(); graph.show(EMPTY); assert.deepEqual(drawn, []);
  assert.deepEqual([resize({ width: 300 }), resize({ width: 300 }), resize({ width: 400 }), resize({ fontSize: 20 }), resize({ width: 0 }), resize({ width: 400 })], [["300,読み上げ"], [], ["400,読み上げ"], ["400,読み上げ"], [], []]);
  graph.show({ ...EMPTY, label: "次" }); assert.deepEqual(drawn.splice(0), ["400,次"]);
  graph.clear(); assert.deepEqual([drawn.splice(0), resize({ width: 500 })], [[null], []]);
});
