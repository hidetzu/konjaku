// 線に沿った高さの計算。標高と地形の区分から、線、区分の帯、地面の高さが変わる所を出す。
//   「無い」と「読めなかった」を分ける。読めなかった所が在れば、変わり目を選ばず、無いとも言わない（summary.key が "unknown"）。水でない所に標高が無いときも、同じ。
//   線の端まで続く変わり目は、選ばない（isCut）。その先で戻る、くぼみや土手かもしれない。ほかに無ければ、これも unknown。
//   坂とも段とも呼ばない。線が道に沿うとは限らず、標高だけでは道の坂か、がけか、岸かを見分けられない。
//   渡すのは 5m おきの標高だけ。10m おきのものは、同じ場所でも変わり目が合わない。
//   境の数は RULES の 1 か所。変えるときは、わけと一緒に変える。
//
// 環境: ブラウザと Node。import で読む

import { distanceBetween } from "../point/displacement.js";
import { tileWidthM } from "../point/geo.js";
import { createPoint } from "../point/point.js";

/** @typedef {import("../point/point.js").Point} Point */

const HALF_WIDTH = 700, STEP = 5;   // m。標高のタイル（5m メッシュ）の 1 画素が、日本では 3〜4m
const ABSENT = "absent", UNREACHABLE = "unreachable";

const RULES = {
  gradeWidth: 40,      // m。傾きを測る長さ。これより短いでこぼこは数えない
  grade: 0.05,         // 変わり目: 40m で 2m 以上の傾きが続き、
  rise: 4,             //   合わせて 4m 以上。3m だと、盛った土地の段まで拾う
  joinGap: 30,         // m。同じ向きの変わり目が、これより近ければ 1 つと数える
  pairWidth: 160,      // m。上ってすぐ下りる（土手）、下りてすぐ上る（掘割、谷）を 1 組と見る幅
  pairLevel: 0.4,      // 組の両側の高さの差が、低いほうの上り下りの 4 割まで
  restRise: 2,         // m。ここから上る側に、これだけ高さが残っていれば、上ると言う。上端に立つと、上る側はもう平ら。rise の半分なので、足りなければ、下る側にこれより多く残っている
  distanceUnit: 50,    // m。言う距離の刻み
  dryGap: 25,          // m。水でない所で、標高がこれより長く続けて無ければ、測り漏れと見る。岸の線は、2 つの資料で少しずれる
};

const isMeasured = (v) => typeof v === "number" && Number.isFinite(v);
const kindOf = (v) => (isMeasured(v) ? "ok" : v === UNREACHABLE ? UNREACHABLE : ABSENT);
const isMissing = (v) => v === ABSENT || v === UNREACHABLE;

/** 点を真ん中に、西の端から東の端までの線。 @param {Point} center @returns {{ start: Point, end: Point }} */
const createEastWestLine = ({ lon, lat }) => {
  const half = HALF_WIDTH / tileWidthM(lat, 0) * 360;
  return { start: createPoint({ lon: lon - half, lat }), end: createPoint({ lon: lon + half, lat }) };
};

/** 点を真ん中に、南の端から北の端までの線。長さは東西と同じ。 @param {Point} center @returns {{ start: Point, end: Point }} */
const createNorthSouthLine = ({ lon, lat }) => {
  const half = HALF_WIDTH / tileWidthM(0, 0) * 360;
  return { start: createPoint({ lon, lat: lat - half }), end: createPoint({ lon, lat: lat + half }) };
};

/**
 * 線の上の測る点。start から end まで、両端も入る。
 * @param {{ start: Point, end: Point }} line
 * @returns {{ x: number, point: Point }[]}  x は、start からの m。5 刻み（長さの端数は、点の間に均して入れる）
 */
const sampleLandProfile = ({ start, end }) => {
  const count = Math.max(1, Math.round(distanceBetween(start, end) / STEP)), between = (a, b, i) => a + (b - a) * i / count;
  return Array.from({ length: count + 1 }, (_, i) => ({ x: i * STEP, point: createPoint({ lon: between(start.lon, end.lon, i), lat: between(start.lat, end.lat, i) }) }));
};

// 続いて同じ所を 1 つにまとめる。[{ from, to, key }]（from・to は点の番号）
const groupRuns = (count, keyAt) => {
  const runs = [];
  for (let i = 0; i < count; i++) {
    const key = keyAt(i), last = runs[runs.length - 1];
    if (last && last.key === key) last.to = i;
    else runs.push({ from: i, to: i, key });
  }
  return runs;
};

// 測れた続きの 1 本から、地面の高さが変わる所を拾う。
const changesInLine = (points, heights, line) => {
  const { from: first, to: last } = line;
  // 1 点だけの外れを消す。前後 1 点との平均
  const smooth = (i) => {
    const a = Math.max(first, i - 1), b = Math.min(last, i + 1);
    let sum = 0;
    for (let k = a; k <= b; k++) sum += heights[k];
    return sum / (b - a + 1);
  };
  const level = [];
  for (let i = first; i <= last; i++) level[i] = smooth(i);
  const gradeAround = (i, width) => {
    const reach = Math.max(1, Math.round(width / STEP / 2)), a = Math.max(first, i - reach), b = Math.min(last, i + reach);
    return b - a < reach ? 0 : (level[b] - level[a]) / (points[b].x - points[a].x);
  };
  const direction = (i) => { const v = gradeAround(i, RULES.gradeWidth); return v >= RULES.grade ? 1 : v <= -RULES.grade ? -1 : 0; };
  const joined = [];
  for (const run of groupRuns(last - first + 1, (k) => direction(first + k)).filter((r) => r.key)) {
    const before = joined[joined.length - 1];
    if (before && before.key === run.key && (run.from - before.to) * STEP <= RULES.joinGap) before.to = run.to;
    else joined.push({ ...run });
  }
  const reach = Math.round(RULES.gradeWidth / STEP / 2);
  return joined.map(({ from, to, key: sign }) => {
    // 傾きは前後を見て測るので、変わり目の端は、その前後のいちばん低い所と高い所
    let start = Math.max(first, first + from - reach), end = Math.min(last, first + to + reach);
    const range = [start, end], middle = (start + end) >> 1;
    for (let i = range[0]; i <= middle; i++) if (sign * (level[i] - level[start]) <= 0) start = i;
    for (let i = range[1]; i >= middle; i--) if (sign * (level[i] - level[end]) >= 0) end = i;
    return { from: points[start].x, to: points[end].x, uphill: sign > 0 ? "end" : "start",
      rise: sign * (level[end] - level[start]), levels: [level[start], level[end]], level };
  }).filter((s) => s.rise >= RULES.rise / 2);   // 組を見分けるまでは、低いほうも残す
};

// 下りてすぐ上る（くぼみ）、上ってすぐ下りる（土手）は、その先の地面が高くも低くもなっていない。変わり目と数えない。
//   組を分けてから、低いものを落とす。先に落とすと、くぼみの片側だけが残る。
const dropPairs = (changes) => {
  const kept = [];
  for (let i = 0; i < changes.length; i++) {
    const a = changes[i], b = changes[i + 1];
    const isPair = b && a.uphill !== b.uphill && b.to - a.from <= RULES.pairWidth
      && Math.abs(a.levels[0] - b.levels[1]) <= RULES.pairLevel * Math.min(a.rise, b.rise);
    if (isPair) i++;
    else if (a.rise >= RULES.rise) kept.push(a);
  }
  return kept;
};

// ここから見た言い方の材料。ここが変わり目の途中なら、上る側から言う。上る高さがあまり残っていなければ、下る側を言う。
const seeFrom = (here, points, { from, to, uphill, levels, level }) => {
  const isInside = from <= here && to >= here, downhill = uphill === "end" ? "start" : "end";
  const isHere = isInside && Math.max(...levels) - level[points.findIndex(({ x }) => x >= here)] >= RULES.restRise;
  const side = isHere ? uphill : isInside ? downhill : from > here ? "end" : "start";
  return { side, direction: side === uphill ? "up" : "down",
    distance: isHere ? 0 : Math.max(RULES.distanceUnit, Math.round(Math.min(Math.abs(from - here), Math.abs(to - here)) / RULES.distanceUnit) * RULES.distanceUnit) };
};

// 水でない所に、標高の無い所が続いているか。区分が無い・読めない所は、水と言えないので、水でない側に数える
const hasDryGap = (points, isAbsentAt, isWaterAt) =>
  groupRuns(points.length, (i) => isAbsentAt(i) && !isWaterAt(i)).some((r) => r.key && (r.to - r.from + 1) * STEP > RULES.dryGap);

/**
 * @typedef {"absent" | "unreachable"} Missing  無い、読めなかった
 * @typedef {object} LandChange  地面の高さが変わる所 1 つ
 * @property {number} from  始まりの x（m）。線の start に近いほう
 * @property {number} to    終わりの x
 * @property {"start" | "end"} uphill  線のどちらの端へ上るか
 * @property {number} rise  高さの差（m）
 * @property {{ side: "start" | "end", direction: "up" | "down", distance: number } | null} seen  ここから見て、どちらに在り、その先が高いか低いか
 *   distance は、変わり目の始まりまで（m。50 刻み）。ここが途中で、まだ上るなら 0。線の上に「ここ」が無ければ、seen が null
 * @property {boolean} isCut  線の端まで続いているか
 * @property {{ from: string | null, to: string | null }} landforms  両端の区分。無い・読めないは null
 *
 * @typedef {object} LandProfile
 * @property {"ok" | Missing} state  標高が 1 点でも在れば ok
 * @property {{ heights: boolean, landforms: boolean }} isComplete  読めなかった所が無いか
 * @property {{ min: number, max: number } | null} range  高さの範囲（m）
 * @property {{ state: "ok" | Missing, from: number, to: number, points: { x: number, height: number }[] }[]} lines  start から順
 * @property {{ state: "ok" | Missing, landform: string | null, from: number, to: number }[]} bands  start から順
 * @property {LandChange[]} changes
 * @property {{ key: "change" | "none" | "unknown" | Missing, change: LandChange | null }} summary  文にする 1 つ
 *   none は、変わり目が無いと言ってよいとき。小さな土手や掘割は数えないので、none でも平らとは言えない
 *   unknown は、在るとも無いとも言い切れないとき
 * @property {boolean} isFlat  線の全部が、ほぼ平らと言ってよいか。変わり目が無く、いちばん高い所と低い所の差も、変わり目と数える高さまで。
 *   1 点だけの落ち込みも、差に入れる。標高の無い所が多ければ（川や海も）、そこの高さが分からないので、言わない
 */
/**
 * @param {object} given
 * @param {{ x: number }[]} given.points  sampleLandProfile が返した点
 * @param {(number | Missing)[]} given.heights  点ごとの標高（m）
 * @param {(string | Missing)[]} given.landforms  点ごとの区分のキー
 * @param {number | null} given.here  「ここ」の x。線の上に無ければ null
 * @param {(landform: string | Missing) => boolean} given.isWater  いまの水面か。水面に標高が無いのは、測り漏れではない。無い・読めないには false
 * @returns {LandProfile}
 */
const buildLandProfile = ({ points, here, heights, landforms, isWater }) => {
  const kinds = heights.map(kindOf), parts = groupRuns(points.length, (i) => kinds[i]);
  const measured = parts.filter((p) => p.key === "ok"), values = heights.filter(isMeasured);
  const lines = parts.map(({ from, to, key }) => ({ state: key, from: points[from].x, to: points[to].x,
    points: key === "ok" ? points.slice(from, to + 1).map((p, k) => ({ x: p.x, height: heights[from + k] })) : [] }));
  const bands = groupRuns(points.length, (i) => landforms[i] ?? ABSENT).map(({ from, to, key }) => {
    const state = isMissing(key) ? key : "ok";
    return { state, landform: state === "ok" ? key : null, from: points[from].x, to: points[to].x };
  });
  const landformAt = (x) => { const v = landforms[points.findIndex((p) => p.x === x)] ?? ABSENT; return isMissing(v) ? null : v; };
  // 変わり目の両端の区分。違えば、高さと一緒に土地の成り立ちも変わる。無い・読めないは null（どちらかは bands が持つ）
  const changes = dropPairs(measured.flatMap((line) => changesInLine(points, heights, line)))
    .map(({ levels, level, ...change }) => ({ ...change, seen: here === null ? null : seeFrom(here, points, { ...change, levels, level }),
      isCut: change.from <= points[1].x || change.to >= points[points.length - 2].x, landforms: { from: landformAt(change.from), to: landformAt(change.to) } }));
  const state = ["ok", UNREACHABLE].find((kind) => kinds.includes(kind)) ?? ABSENT;
  const isComplete = { heights: !kinds.includes(UNREACHABLE), landforms: !landforms.includes(UNREACHABLE) };
  // 文にする 1 つ。高さの差がいちばん大きいもの。同じなら近いほう。
  //   読めなかった所が在れば選ばない。もっと大きいものが在るかもしれず、変わり目が無いとも言えない。
  //   水でない所に標高が無いときも、選ばない。端で切れたものは、選ぶ相手に入れない。
  const isMeasuredEnough = isComplete.heights
    && !hasDryGap(points, (i) => kinds[i] === ABSENT, (i) => isWater(landforms[i]));
  const largest = changes.filter((c) => !c.isCut).reduce((a, b) => (!a || b.rise > a.rise || (b.rise === a.rise && b.seen?.distance < a.seen?.distance) ? b : a), null);
  // 選ぶ物が無くても、端で切れた変わり目や、標高の無い所を挟んだ高さの差が在れば、無いとは言わない
  const hasHiddenRise = measured.slice(1).some((line, i) => Math.abs(heights[line.from] - heights[measured[i].to]) >= RULES.rise);
  const key = state !== "ok" ? state : !isMeasuredEnough ? "unknown" : largest ? "change" : changes.length || hasHiddenRise ? "unknown" : "none";
  const range = values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
  const isFlat = key === "none" && range.max - range.min <= RULES.rise && (heights.length - values.length) * STEP <= RULES.dryGap;
  return { state, isComplete, range, isFlat,
    lines, bands, changes, summary: { key, change: key === "change" ? largest : null } };
};

export { createEastWestLine, createNorthSouthLine, sampleLandProfile, buildLandProfile };
