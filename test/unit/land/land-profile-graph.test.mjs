// ここを通る東西の高さを読む順と、グラフに渡す形。標高と区分は作り物。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerLandProfile, toLineGraph } from "../../../public/application/land/land-profile-graph.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { createLandProfileWords } from "../../../public/text/land-profile-words.js";

const POINT = { lon: 136.6563, lat: 36.5613 }, words = createLandProfileWords({ start: "西", end: "東" });
const ABSENT = { errorCode: "notFound" }, BROKEN = { errorCode: "serverError" }, SEA = { reason: "noValue" };
// x（ここからの m。東が正）から、高さか答えの欄、区分のキーか答えの欄を決める
const read = (heightAt, landformAt = () => "mountainSlope", options = {}) => {
  const log = [], xOf = ({ lon }) => Math.round((lon - POINT.lon) * 111319.49 * Math.cos(POINT.lat * Math.PI / 180)), toAnswer = (given, toValue) => createAnswer(typeof given === "object" ? given : { value: toValue(given) });
  const answer = createAnswerLandProfile({
    elevations: { findAlong: async (points) => { log.push("標高"); return points.map((point) => toAnswer(heightAt(xOf(point)), (height) => height)); } },
    landforms: { findAlong: async (points, detail) => { assert.equal(detail, "detailed"); log.push("区分"); return points.map((point) => toAnswer(landformAt(xOf(point)), (key) => ({ key, displayKey: key }))); } },
  })(POINT, options);
  return answer.then((found) => ({ found, log }));
};
const graphOf = async (...given) => toLineGraph((await read(...given)).found.value, words);
const slope = (x) => (x <= 200 ? 10 : x >= 300 ? 18 : 10 + (x - 200) * .08);

test("読む: 標高も区分も、線の全部を 1 度に聞く", async () => {
  const { found, log } = await read(slope);
  assert.deepEqual([found.state, found.value.here, found.value.profile.summary.key, log], ["ok", 700, "change", ["標高", "区分"]]);
});

test("読む: 標高が 1 点も無いわけを分ける。無いと分かったら、区分は頼まない", async () => {
  for (const [label, heightAt, state, reason] of [["資料の外", () => ABSENT, "absent", null], ["測っていない", () => SEA, "empty", "noValue"], ["読めない", () => BROKEN, "unreachable", null],
    ["外と、測っていない所", (x) => (x < 0 ? ABSENT : SEA), "empty", "noValue"], ["一部が読めず、ほかは資料の外", (x) => (x < 0 ? BROKEN : ABSENT), "unreachable", null]]) {
    const { found, log } = await read(heightAt);
    assert.deepEqual([found.state, found.reason, found.value, log], [state, reason, null, ["標高"]], label);
  }
  const { found } = await read((x) => (x < 0 ? BROKEN : 5));
  assert.deepEqual([found.state, found.errorCode, found.value.profile.summary.key], ["partial", "serverError", "unknown"]);
});

test("読む: 水面に標高が無いのは、測り漏れと数えない。区分が無い・読めない所は、水と言わない", async () => {
  const keyOf = async (landformAt) => (await read((x) => (x < -300 ? SEA : slope(x)), (x) => (x < -300 ? landformAt : "terrace"))).found.value.profile.summary.key;
  assert.equal(await keyOf("waterBody"), "change");
  for (const landform of ["terrace", "formerWater", ABSENT, BROKEN, { reason: "noClass" }]) assert.equal(await keyOf(landform), "unknown", JSON.stringify(landform));
});

test("読む: 標高だけで分かった分を、区分を頼む前に渡す。そこで言えた変わり目は、区分が届いても替わらない。言えなければ、まだ決まっていない印が付く", async () => {
  for (const [heightAt, before, after] of [[slope, "change", "change"], [(x) => (x < -300 ? SEA : slope(x)), "unknown", "change"]]) {
    const given = [], { found, log } = await read(heightAt, (x) => (x < -300 ? "waterBody" : "terrace"), { onHeights: (answer) => given.push(answer) });
    assert.equal(given.length, 1);
    const [early] = given;
    assert.deepEqual([early.value.isSettled, early.value.profile.summary.key, toLineGraph(early.value, words).bands], [false, before, []]);
    assert.deepEqual([found.value.isSettled, found.value.profile.summary.key, log], [true, after, ["標高", "区分"]]);
  }
  const given = []; await read(() => BROKEN, undefined, { onHeights: (answer) => given.push(answer) });
  assert.deepEqual(given, [], "値が 1 つも無いのに、先に渡した");
});

test("読む: 線を渡せば、その線の上を読む。渡さなければ東西", async () => {
  const asked = [], answer = createAnswerLandProfile({
    elevations: { findAlong: async (points) => { asked.push(points); return points.map(() => createAnswer({ value: 5 })); } },
    landforms: { findAlong: async (points) => points.map(() => createAnswer(ABSENT)) },
  });
  const northSouth = await answer(POINT, { direction: "northSouth" }); await answer(POINT);
  const isSame = (points, key) => points.every((point) => Math.abs(point[key] - POINT[key]) < 1e-9);
  assert.deepEqual(asked.map((points) => [isSame(points, "lon"), isSame(points, "lat")]), [[true, false], [false, true]]);
  assert.deepEqual([northSouth.value.here, northSouth.value.profile.isFlat], [700, true]);
});

test("読む: 区分を読めない所が在れば、そう言う。地図の無い所は、読めないと混ぜない", async () => {
  for (const [landform, isComplete] of [[BROKEN, false], [ABSENT, true]]) {
    const { profile } = (await read(slope, (x) => (x > 500 ? landform : "terrace"))).found.value;
    assert.deepEqual([profile.isComplete, profile.bands.at(-1).state], [{ heights: true, landforms: isComplete }, isComplete ? "absent" : "unreachable"]);
  }
});

test("グラフ: 線、ここ、両端、変わり目、区分の帯。帯は、すき間なく続く", async () => {
  const graph = await graphOf(slope, (x) => (x < 250 ? "alluvialFan" : "terrace"));
  assert.deepEqual([graph.lines.length, graph.lines[0].length, graph.lines[0][0], graph.gaps], [1, 281, { x: 0, y: 10 }, []]);
  assert.deepEqual([graph.here, graph.ends], [{ x: 700, y: 10, label: "ここ" }, { left: "西 700m", right: "東 700m" }]);
  assert.deepEqual(graph.bands, [{ from: 0, to: 950, color: "#f8ec4a", label: "扇状地" }, { from: 950, to: 1400, color: "#df830a", label: "台地･段丘" }]);
  assert.deepEqual(graph.marks.map(({ label }) => label), ["高くなる"]);
  assert.ok(Math.abs(graph.marks[0].from - 900) <= 10 && Math.abs(graph.marks[0].to - 1000) <= 10);
  assert.equal(graph.label, "ここを通る、西から東への 1400m の高さ。西の端は 10m。ここは 10m。東の端は 18m。東へ 200m ほどで、地面が高くなります");
});

test("グラフ: 大きな変わり目が無ければ、帯も印も出さない", async () => {
  const { bands, marks } = await graphOf(() => 5, (x) => (x < 0 ? "alluvialFan" : "terrace"));
  assert.deepEqual([bands, marks], [[], []]);
});

test("グラフ: 区分の無い所は、帯を渡さない", async () => {
  const { bands } = await graphOf(slope, (x) => (x < 0 ? "terrace" : x < 100 ? ABSENT : x < 200 ? BROKEN : "alluvialFan"));
  assert.deepEqual(bands.map(({ from, to, label }) => [from, to, label]), [[0, 700, "台地･段丘"], [900, 1400, "扇状地"]]);
});

test("グラフ: 切れ目は、両どなりの線の端まで。無いと読めないで、字が違う", async () => {
  const graph = await graphOf((x) => (x < -600 ? ABSENT : x >= 100 && x <= 200 ? SEA : x > 600 ? BROKEN : 3));
  assert.deepEqual(graph.gaps, [{ state: "absent", from: 0, to: 100, label: "標高が無い" }, { state: "absent", from: 795, to: 905, label: "標高が無い" }, { state: "unreachable", from: 1300, to: 1400, label: "標高を読めない" }]);
  assert.equal(graph.lines.length, 2);
  assert.equal(graph.label, "ここを通る、西から東への 1400m の高さ。ここは 3m。西 700m から 西 600m までは、標高がありません。東 95m から 東 205m までは、標高がありません。東 600m から 東 700m までは、標高を読み込めませんでした");
  const many = await graphOf((x) => (x % 100 === 0 && x ? SEA : 3));
  assert.match(many.label, /西 495m までは、標高がありません。ほかに 11 か所で、線が切れています$/);
});

test("グラフ: ここの標高だけが無ければ、点を打たず、値を言わない", async () => {
  const { here, label } = await graphOf((x) => (x === 0 ? SEA : 3));
  assert.deepEqual([here, /ここは/.test(label)], [{ x: 700, y: null, label: "ここ" }, false]);
});

test("枠と目盛り: 0m は、枠に入るときだけ目立たせる。平らな所は 10m の幅で描く。目盛りは 4 本まで", async () => {
  const frameOf = async (low, high) => { const { range: { bottom, top }, ticks } = await graphOf((x) => (x < 0 ? low : high)); return [bottom, top, ticks.map(({ label, isStrong }) => label + (isStrong ? " 強" : ""))]; };
  assert.deepEqual(await frameOf(5, 5), [0, 10, ["0m 強", "5m", "10m"]]);
  assert.deepEqual(await frameOf(1003, 1003), [998, 1008, ["1000m", "1005m"]]);
  assert.deepEqual(await frameOf(-2, 3), [-4.5, 5.5, ["0m 強", "5m"]]);
  const [bottom, top, ticks] = await frameOf(0, 100);
  assert.deepEqual([Math.round(bottom), Math.round(top), ticks], [-15, 115, ["0m 強", "50m", "100m"]]);
  for (const high of [1, 7, 12, 23, 38, 77, 160, 420, 900]) { const { ticks: marks } = await graphOf((x) => (x < 0 ? 0 : high)); assert.ok(marks.length >= 2 && marks.length <= 4, `${high}: ${marks.length}`); }
});

test("高さの字: 読み上げの「ここ」は書いてあった値のまま。グラフの「ここ」には値を書かない、両端は 0.1m まで。「-0」と書かない", async () => {
  const { here, label } = await graphOf((x) => (x < 0 ? -.04 : x === 0 ? -1.84 : 5.96));
  assert.deepEqual([here.y, here.label], [-1.84, "ここ"]);
  assert.match(label, /西の端は 0m。ここは -1.84m。東の端は 6m/);
});
