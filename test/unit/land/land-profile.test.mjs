// 線に沿った高さの計算と、変わり目を言う 1 文。高さは作り物。

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLandProfile, createEastWestLine, createNorthSouthLine, sampleLandProfile } from "../../../public/domain/land/land-profile.js";
import { distanceBetween } from "../../../public/domain/point/displacement.js";
import { toLandChangeMessage, toLandProfileMessage } from "../../../public/text/land-profile-words.js";
import { formatMessage } from "../../../public/text/format-message.js";

const HERE = { lon: 136.6563, lat: 36.5613 }, MIDDLE = 700, points = sampleLandProfile(createEastWestLine(HERE));
const sentence = (summary) => { const message = toLandChangeMessage(summary, { start: "西", end: "東" }); return message && formatMessage(message, "ja"); };

// ここから下の x は、線の真ん中（ここ）からの m。東が正
// 折れ線 [[x, 高さ], …] を、点ごとの標高にする
const ground = (...corners) => points.map(({ x: fromStart }) => {
  const x = fromStart - MIDDLE;
  if (x <= corners[0][0]) return corners[0][1];
  const k = corners.findIndex(([cx]) => cx >= x);
  if (k < 0) return corners.at(-1)[1];
  const [ax, ah] = corners[k - 1], [bx, bh] = corners[k];
  return ah + (bh - ah) * (x - ax) / (bx - ax);
});
const replace = (values, from, to, value) => values.map((v, i) => (points[i].x - MIDDLE >= from && points[i].x - MIDDLE <= to ? value : v));
const all = (value) => points.map(() => value);
const WATER = "waterBody", LAND = "mountainSlope", isWater = (landform) => landform === WATER;
// 区分を省くと、標高の無い所を水とみなす。測り漏れの検査だけが、陸の区分を渡す
const profile = (heights, landforms = heights.map((h) => (h === "absent" ? WATER : LAND))) => buildLandProfile({ points, here: MIDDLE, heights, landforms, isWater });
const brief = (p) => p.changes.map(({ seen: { side, direction, distance } }) => [side, direction, distance]);

test("東西の線: ここを真ん中に 700m ずつ。測る点は 5m おきで、両端も入る", () => {
  assert.equal(points.length, 281);
  assert.deepEqual([points[0].x, points[140].x, points.at(-1).x], [0, 700, 1400]);
  assert.ok(Math.abs(points[140].point.lon - HERE.lon) < 1e-9);
  // 赤道の 1 度は 111,319.49m。緯度 36.5613 度では、その cos 倍
  const meters = (points.at(-1).point.lon - points[0].point.lon) * 111319.49 * Math.cos(36.5613 * Math.PI / 180);
  assert.ok(Math.abs(meters - 1400) < 0.01, String(meters));
});

test("測る点: どの向きの線でも、両端のあいだに 5m おき。点の数は、長さに比例する", () => {
  for (const [end, count] of [[{ lon: 136.6563, lat: 36.5703 }, 201], [{ lon: 136.6675, lat: 36.5703 }, 284], [{ lon: 136.6563, lat: 36.5613 }, 2]]) {
    const samples = sampleLandProfile({ start: HERE, end });
    assert.equal(samples.length, count);
    assert.deepEqual([samples[0].point, samples.at(-1).point, samples.at(-1).x], [HERE, end, (count - 1) * 5]);
    const middle = samples[count >> 1], ratio = (count >> 1) / (count - 1);
    for (const axis of ["lon", "lat"]) assert.ok(Math.abs(middle.point[axis] - (HERE[axis] + (end[axis] - HERE[axis]) * ratio)) < 1e-9, axis);
  }
});

test("ここが線の真ん中でなければ、そこから測る。線の上に無ければ、変わり目は選ぶが、ここからの話はしない", () => {
  const heights = ground([200, 10], [300, 18]), build = (here) => buildLandProfile({ points, here, heights, landforms: all(LAND), isWater }).summary;
  assert.deepEqual(build(MIDDLE - 400).change.seen, { side: "end", direction: "up", distance: 600 });
  assert.deepEqual(build(MIDDLE + 400).change.seen, { side: "start", direction: "down", distance: 100 });
  assert.equal(sentence(build(MIDDLE + 250)), "ここから東へ、地面が高くなっています");
  const { key, change } = build(null);
  assert.deepEqual([key, change.uphill, change.seen, sentence({ key, change })], ["change", "end", null, null]);
});

test("平ら: 変わり目は無い", () => {
  const p = profile(all(5));
  assert.deepEqual([p.state, p.changes, p.summary], ["ok", [], { key: "none", change: null }]);
  assert.deepEqual(p.range, { min: 5, max: 5 });
  assert.equal(p.lines.length, 1);
  assert.equal(p.lines[0].points.length, points.length);
});

test("変わり目 1 つ: 端と高さが、置いたとおり。東と西、高いと低いを取り違えない", () => {
  const p = profile(ground([200, 10], [300, 18]));
  assert.deepEqual(brief(p), [["end", "up", 200]]);
  const [c] = p.changes;
  assert.ok(Math.abs(c.from - MIDDLE - 200) <= 10 && Math.abs(c.to - MIDDLE - 300) <= 10, `${c.from}〜${c.to}`);
  assert.ok(Math.abs(c.rise - 8) < 0.2, String(c.rise));
  assert.deepEqual([p.summary.key, p.summary.change], ["change", c]);
  assert.deepEqual(brief(profile(ground([200, 18], [300, 10]))), [["end", "down", 200]]);
  assert.deepEqual(brief(profile(ground([-300, 18], [-200, 10]))), [["start", "up", 200]]);
  assert.deepEqual(brief(profile(ground([-300, 10], [-200, 18]))), [["start", "down", 200]]);
});

test("距離は、始まりまで。50m 刻み。近くても 0 とは言わず、ここが途中のときだけ 0。上る側から言う", () => {
  assert.deepEqual(brief(profile(ground([300, 10], [340, 18]))), [["end", "up", 300]]);
  assert.deepEqual(brief(profile(ground([340, 10], [380, 18]))), [["end", "up", 350]]);
  assert.deepEqual(brief(profile(ground([100, 10], [500, 50]))), [["end", "up", 100]]);     // 長くても、真ん中（300m）と言わない
  assert.deepEqual(brief(profile(ground([-500, 50], [-100, 10]))), [["start", "up", 100]]);
  assert.deepEqual(brief(profile(ground([10, 10], [30, 18]))), [["end", "up", 50]]);
  assert.deepEqual(brief(profile(ground([-50, 10], [50, 18]))), [["end", "up", 0]]);
  assert.deepEqual(brief(profile(ground([-50, 18], [50, 10]))), [["start", "up", 0]]);
});

test("両側に在るときは、高さの差が大きいほうを選ぶ。急なほうではない", () => {
  const p = profile(ground([-300, 25], [-150, 10], [200, 10], [230, 18]));   // 西は 10% で 15m、東は 27% で 8m
  assert.deepEqual(p.changes.map(({ seen }) => seen.side), ["start", "end"]);
  assert.equal(p.summary.change.seen.side, "start");
  assert.equal(profile(ground([-300, 18], [-200, 10], [200, 10], [300, 25])).summary.change.seen.side, "end");
});

test("変わり目の途中に居るとき: 上る高さが残っていれば上る側、上端の近くなら下る側を言う。東と西を入れ替えても同じ", () => {
  const said = (here, ...corners) => sentence(buildLandProfile({ points, here: MIDDLE + here, heights: ground(...corners), landforms: all(LAND), isWater }).summary);
  const east = [[0, 10], [80, 18]], west = [[-80, 18], [0, 10]];   // 10% で 8m
  for (const inside of [0, 5, 10]) {
    assert.equal(said(inside, ...east), "ここから東へ、地面が高くなっています", `下端から ${inside}m`);
    assert.equal(said(-inside, ...west), "ここから西へ、地面が高くなっています", `下端から ${inside}m`);
    assert.equal(said(80 - inside, ...east), "西へ 50m ほどで、地面が低くなります", `上端から ${inside}m`);
    assert.equal(said(inside - 80, ...west), "東へ 50m ほどで、地面が低くなります", `上端から ${inside}m`);
  }
  // 残りが 2m の前と後
  assert.equal(said(55, ...east), "ここから東へ、地面が高くなっています");
  assert.equal(said(65, ...east), "西へ 50m ほどで、地面が低くなります");
});

test("境: 4m に届かない段、長くて緩い上りは、変わり目としない", () => {
  assert.equal(profile(ground([200, 10], [250, 13.5])).summary.key, "none");
  assert.equal(profile(ground([200, 10], [250, 14.5])).summary.key, "change");
  assert.equal(profile(ground([-600, 0], [600, 48])).summary.key, "none");      // 4%
  assert.equal(profile(ground([-600, 0], [600, 72])).summary.key, "change");    // 6%
});

test("1 点だけの外れは、変わり目にしない", () => {
  assert.deepEqual(profile(replace(all(5), 200, 200, 9)).changes, []);
  // 足りない段の上に、1 点だけ高い所が在っても、足して 4m にしない
  assert.deepEqual(profile(replace(ground([200, 10], [250, 13.2]), 265, 265, 15)).changes, []);
});

test("端で切れる変わり目は、返すが、選ばない。ほかに在れば、そちらを選ぶ", () => {
  for (const corners of [[[620, 10], [720, 20]], [[-720, 20], [-620, 10]], [[-720, 10], [-620, 20]]]) {
    const p = profile(ground(...corners));
    assert.deepEqual([p.changes.length, p.changes[0].isCut, p.summary.key], [1, true, "unknown"], String(corners));
  }
  const both = profile(ground([200, 10], [250, 16], [620, 16], [720, 40]));
  assert.deepEqual([both.changes.map((c) => c.isCut), both.summary.change.seen.distance], [[false, true], 200]);
  assert.equal(profile(ground([600, 10], [680, 18])).summary.key, "change");   // 端の手前で終わっていれば、選ぶ
});

test("土手と掘割は、その先が高くも低くもならないので、変わり目としない", () => {
  assert.deepEqual(profile(ground([200, 5], [230, 12], [240, 12], [270, 5])).changes, []);
  assert.deepEqual(profile(ground([200, 12], [230, 5], [240, 5], [270, 12])).changes, []);
  // 片側だけが 4m に足りなくても、残りを変わり目にしない
  assert.deepEqual(profile(ground([200, 12], [230, 7.5], [240, 7.5], [270, 11])).changes, []);
  // 離れていれば、別のもの
  assert.equal(profile(ground([200, 5], [250, 12], [450, 12], [500, 5])).changes.length, 2);
});

test("標高が一部無い: 線はそこで切れ、またいで変わり目を作らない", () => {
  const p = profile(replace(ground([200, 5], [260, 20]), 195, 265, "absent"));
  assert.deepEqual(p.lines.map((l) => [l.state, l.from - MIDDLE, l.to - MIDDLE]), [["ok", -700, 190], ["absent", 195, 265], ["ok", 270, 700]]);
  assert.deepEqual([p.changes, p.isComplete.heights], [[], true]);
});

test("水でない所に標高が無ければ、変わり目を選ばず、無いとも言わない", () => {
  const land = all(LAND), slope = ground([200, 10], [300, 18]);
  const key = (heights, landforms = land) => profile(heights, landforms).summary.key;
  assert.equal(key(replace(slope, -700, -300, "absent")), "unknown");
  assert.equal(key(replace(slope, -700, -300, "absent"), replace(land, -700, -300, WATER)), "change");
  assert.equal(key(replace(all(5), -400, -300, "absent")), "unknown");
  // 区分が無い・読めない所は、水と言えない
  for (const why of ["absent", "unreachable"]) assert.equal(key(replace(slope, -400, -300, "absent"), replace(land, -400, -300, why)), "unknown", why);
  // 岸の線のずれは 25m（5 点）まで
  assert.equal(key(replace(slope, -400, -300, "absent"), replace(land, -375, -300, WATER)), "change");
  assert.equal(key(replace(slope, -400, -300, "absent"), replace(land, -370, -300, WATER)), "unknown");
});

test("端の崖だけが見えているとき、変わり目が無いとは言わない", () => {
  assert.deepEqual(profile(ground([660, 10], [700, 70])).summary, { key: "unknown", change: null });
});

test("川や、陸で抜けた所を挟んで、両岸の高さが 4m 以上違えば、変わり目が無いとは言わない", () => {
  const over = (from, to, height, landform) => profile(replace(points.map(({ x }) => (x - MIDDLE < from ? 5 : height)), from, to, "absent"), replace(all(LAND), from, to, landform)).summary;
  for (const [from, to, landform] of [[200, 300, WATER], [200, 220, LAND]]) {
    assert.deepEqual(over(from, to, 20, landform), { key: "unknown", change: null }, landform);
    for (const [height, key] of [[-10, "unknown"], [9, "unknown"], [8.9, "none"]]) assert.equal(over(from, to, height, landform).key, key, `${landform} ${height}`);
  }
});

test("海や川: 標高は無い。岸で低くなることは言える", () => {
  const p = profile(replace(ground([200, 8], [250, 2]), 255, 700, "absent"));
  assert.deepEqual(brief(p), [["end", "down", 200]]);
  assert.deepEqual(profile(all("absent"), all("absent")).bands, [{ state: "absent", landform: null, from: 0, to: 1400 }]);
});

test("無いと、読めなかったを分ける", () => {
  assert.equal(profile(all("absent")).summary.key, "absent");
  assert.equal(profile(all("unreachable")).summary.key, "unreachable");
  assert.equal(profile(replace(all("absent"), 0, 100, "unreachable")).summary.key, "unreachable");
  assert.equal(profile(all("absent")).range, null);
  // 一部でも読めなければ、1 つを選ばず、無いとも言わない。読めた所の変わり目は返す
  const flat = profile(replace(all(5), 300, 700, "unreachable"));
  assert.deepEqual([flat.summary, flat.isComplete.heights], [{ key: "unknown", change: null }, false]);
  const west = profile(replace(ground([-300, 18], [-200, 10]), 300, 700, "unreachable"));
  assert.deepEqual([west.summary, west.changes.length], [{ key: "unknown", change: null }, 1]);
});

test("高さ 0 と、海面より低い所は、無いと取り違えない", () => {
  assert.deepEqual(profile(all(0)).range, { min: 0, max: 0 });
  assert.equal(profile(all(-1.5)).summary.key, "none");
  assert.equal(profile(all(NaN)).summary.key, "absent");
});

test("区分の帯: 続きを 1 つに。変わり目の両端の区分も返す", () => {
  const landforms = points.map(({ x }) => (x - MIDDLE < 250 ? "floodAndCoastalPlain" : "terrace"));
  const p = profile(ground([200, 10], [300, 18]), landforms);
  assert.deepEqual(p.bands, [{ state: "ok", landform: "floodAndCoastalPlain", from: 0, to: 945 }, { state: "ok", landform: "terrace", from: 950, to: 1400 }]);
  assert.deepEqual(p.changes[0].landforms, { from: "floodAndCoastalPlain", to: "terrace" });
});

test("区分だけ無い・読めない: 線と変わり目は、そのまま返す", () => {
  const heights = ground([200, 10], [300, 18]), whole = profile(heights);
  for (const why of ["absent", "unreachable"]) {
    const p = profile(heights, all(why));
    assert.deepEqual(p.lines, whole.lines);
    assert.equal(p.summary.key, "change");
    assert.deepEqual(p.bands.map((b) => [b.state, b.landform]), [[why, null]]);
    assert.deepEqual(p.changes[0].landforms, { from: null, to: null });
    assert.deepEqual(p.isComplete, { heights: true, landforms: why === "absent" });
  }
});

test("画面の 1 文: 向きと高低。途中に居るときは、上る側から言う", () => {
  const said = (...corners) => sentence(profile(ground(...corners)).summary);
  assert.equal(said([350, 10], [390, 18]), "東へ 350m ほどで、地面が高くなります");
  assert.equal(said([350, 18], [390, 10]), "東へ 350m ほどで、地面が低くなります");
  assert.equal(said([-390, 18], [-350, 10]), "西へ 350m ほどで、地面が高くなります");
  assert.equal(said([-390, 10], [-350, 18]), "西へ 350m ほどで、地面が低くなります");
  assert.equal(said([-50, 18], [50, 10]), "ここから西へ、地面が高くなっています");
  assert.equal(said([-50, 10], [50, 18]), "ここから東へ、地面が高くなっています");
});

test("画面の 1 文: 変わり目を 1 つに決められなければ、何も言わない", () => {
  for (const heights of [all(5), all("absent"), all("unreachable"), replace(ground([200, 10], [300, 18]), 600, 700, "unreachable")])
    assert.equal(sentence(profile(heights).summary), null);
});

const keyOf = (...corners) => profile(ground(...corners)).summary.key;
const countOf = (...corners) => profile(ground(...corners)).changes.length;

test("境の傾き: 4.7% は言わず、5.3% は言う", () => {
  assert.equal(keyOf([-300, 0], [300, 28.2]), "none");
  assert.equal(keyOf([-300, 0], [300, 31.8]), "change");
});

test("境の高さ: 3.8m は言わず、4.2m は言う", () => {
  assert.equal(keyOf([200, 10], [250, 13.8]), "none");
  assert.equal(keyOf([200, 10], [250, 14.2]), "change");
});

test("短い高まり: 幅 15m のこぶは、7m でも変わり目にしない", () => {
  assert.deepEqual([...profile(ground([200, 5], [207, 12], [208, 12], [215, 5])).changes], []);
});

test("同じ向きの 2 段: あいだの平らが短ければ 1 つ、長ければ別々", () => {
  assert.equal(countOf([200, 10], [250, 15], [275, 15], [325, 20]), 1);
  assert.equal(countOf([200, 10], [250, 15], [350, 15], [400, 20]), 2);
});

test("上って下りる組: 幅 140m までは 1 組、220m 離れれば別のもの", () => {
  assert.equal(countOf([200, 5], [230, 12], [310, 12], [340, 5]), 0);
  assert.equal(countOf([200, 5], [230, 12], [390, 12], [420, 5]), 2);
});

test("谷の向こう岸がはっきり高ければ、組にしないで、高いほうを言う", () => {
  const p = profile(ground([200, 10], [230, 5], [240, 5], [280, 14]));
  assert.deepEqual([p.summary.change.seen.side, p.summary.change.seen.direction, p.changes.length], ["end", "up", 2]);
});

test("高さの差が同じなら、近いほうを選ぶ。西と東を入れ替えても同じ", () => {
  assert.equal(profile(ground([-500, 18], [-400, 10], [200, 10], [300, 18])).summary.change.seen.side, "end");
  assert.equal(profile(ground([-300, 18], [-200, 10], [400, 10], [500, 18])).summary.change.seen.side, "start");
});

test("川をはさむ谷: 水面の標高が無くても、両岸が同じ高さなら言わない。対岸が高ければ言う", () => {
  const river = (east) => profile(replace(ground([200, 12], [230, 5], [260, 5], [290, east]), 232, 258, "absent"));
  assert.equal(river(12).summary.key, "none");
  assert.deepEqual([river(25).summary.change.seen.side, river(25).summary.change.seen.direction], ["end", "up"]);
});

test("測れた所が短い切れはしなら、急でも変わり目にしない", () => {
  const heights = replace(replace(ground([200, 5], [215, 13]), -700, 195, "absent"), 215, 700, "absent");
  assert.equal(profile(heights).summary.key, "none");
});

test("測れない所に接した変わり目も、見えている高さの差を減らさない", () => {
  const { changes } = profile(replace(ground([200, 12], [250, 2]), 255, 700, "absent"));
  assert.equal(changes.length, 1);
  assert.ok(changes[0].rise > 9, String(changes[0].rise));
});

test("東西を裏返すと、向きだけが裏返る。高さを一様に足しても、答えは同じ", () => {
  const heights = ground([-600, 3], [-520, 12], [-300, 10], [150, 11], [260, 24], [500, 24], [560, 15]);
  const view = (h) => profile(h).changes.map((c) => [c.seen.side, c.seen.direction, c.seen.distance, c.rise.toFixed(6)].join());
  const flip = (s) => s.replace(/start|end/, (w) => (w === "end" ? "start" : "end"));
  assert.ok(view(heights).length >= 3);
  assert.deepEqual([...view([...heights].reverse())].sort(), [...view(heights)].map(flip).sort());
  assert.deepEqual([...view(heights.map((h) => h - 30))], [...view(heights)]);
});

test("南北の線: 南から北へ、東西と同じ長さ。経度は替わらない", () => {
  for (const lat of [26, 36.5613, 45]) {
    const line = sampleLandProfile(createNorthSouthLine({ lon: HERE.lon, lat }));
    assert.deepEqual([line.length, line.at(-1).x, line[140].x], [281, 1400, 700]);
    assert.ok(line.every(({ point }) => point.lon === HERE.lon));
    assert.ok(line[0].point.lat < lat && line[280].point.lat > lat && Math.abs(line[140].point.lat - lat) < 1e-9);
    const width = distanceBetween(line[0].point, line[280].point);
    assert.ok(Math.abs(width - 1400) < 1, `${lat} 度で ${width}m`);
  }
});

test("線の 1 文: 変わり目、ほぼ平ら、の順。どちらも言えなければ、言わない", () => {
  const name = "東西", say = (heights, landforms) => { const message = toLandProfileMessage(profile(heights, landforms), { start: "西", end: "東", name }); return message && formatMessage(message, "ja"); };
  const FLAT = "東西 1.4km は、ほぼ平らです", slope = (height) => ground([-700, 5], [700, 5 + height]);
  assert.equal(say(all(5)), FLAT);
  assert.equal(say(slope(4)), FLAT);
  assert.equal(say(slope(4.1)), null);   // 離れた端どうしの差は言わない
  assert.equal(say(ground([200, 5], [250, 15])), "東へ 200m ほどで、地面が高くなります");
  // ここだけの落ち込みも、高さの差に入れる
  assert.equal(say(replace(all(3), 0, 10, -1)), FLAT);
  assert.equal(say(replace(all(3), 0, 10, -1.8)), null);
  // 標高の無い所は、水でも、合わせて 25m まで
  const sea = (to) => [replace(all(5), 400, to, "absent"), replace(all(LAND), 400, to, WATER)];
  assert.equal(say(...sea(420)), FLAT);
  assert.equal(say(...sea(425)), null);
  assert.equal(say(replace(...[sea(410)[0], 500, 515, "absent"]), replace(...[sea(410)[1], 500, 515, WATER])), null, "2 か所を足して 35m");
  // 読めなかった、端で切れた崖、標高が 1 点も無い
  assert.equal(say(replace(all(5), 400, 400, "unreachable")), null);
  assert.equal(say(ground([660, 5], [700, 65])), null);
  assert.equal(say(all("absent")), null);
});
