// 選んだ場所の近く。災害の碑・散歩道の目印・土地の境目を、それぞれ選び、並べるときだけ同じ形にそろえる。
//   並べる所は、何が・どこに・何 m 先かだけを見る。subject（元の物）の中は開かない。地形の地図も知らない。
//   碑があっても、ここが被災したとは言わない。碑の字を作る所は、必ずその断りを添える。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuNearby

import * as KonjakuBounds from "../point/bounds.js";
import * as KonjakuDisplacement from "../point/displacement.js";
import * as KonjakuPoint from "../point/point.js";

const { formatPoint } = KonjakuPoint, { distanceBetween, directionBetween } = KonjakuDisplacement, { createBounds, clampPoint } = KonjakuBounds;

/**
 * @typedef {object} NearbyItem
 * @property {"monument" | "landmark" | "border"} kind
 * @property {string} id  地図の印と、一覧の行を結ぶ
 * @property {import("../point/point.js").Point} point
 * @property {import("../point/displacement.js").Displacement} displacement  選んだ場所から見た隔たり
 * @property {object} subject  元の物。字を作る所だけが、kind を見て開く
 */

/** 歩いて寄れる近さ（m）。碑と散歩道を探す範囲と、「いちばん近い」と言ってよい範囲。 */
const NEARBY_RADIUS = 500;

/** 場所を持つ物（碑か目印）を、選んだ場所 from から見た形にする。 */
const createNearbyItem = (kind, subject, from) => Object.freeze({
  kind, id: subject.id, point: subject.point, subject,
  displacement: Object.freeze({ distance: distanceBetween(from, subject.point), direction: directionBetween(from, subject.point) }),
});

/** 土地の境目。隔たりは、見つけたときに測ってある物を使い、測り直さない。 */
const createBorderItem = (border) => Object.freeze({
  kind: "border", id: "border", point: border.point, displacement: border.displacement, subject: border,
});

/** 近い順。同じ距離なら、渡した順のまま。渡した並びは書き替えない。 */
const sortByDistance = (items) => [...items].sort((a, b) => a.displacement.distance - b.displacement.distance);

// ---- 災害の碑（自然災害伝承碑）

/**
 * @typedef {object} Monument
 * @property {string} id
 * @property {import("../point/point.js").Point} point
 * @property {string} name
 * @property {string} disasterKind
 * @property {string} disasterName  国土地理院の字のまま
 * @property {number | null} builtYear  碑を建てた年。災害の年ではない
 *
 * 碑を読む口の約束。場所は受け取らない。渡すと、見ている地方が配信元へ伝わる。
 * @typedef {object} MonumentRepository
 * @property {() => Promise<import("../answer.js").Answer<Monument[]>>} readAll  全国の碑
 *   unreachable: 読めない。1 つでも形が崩れていれば、全部。わけは errorCode
 *   empty と absent は無い。近くに無いことは、選ぶ側が言う
 */

/** 探す範囲（m）と、出す数。nearby は地図の「近く」、detail はくわしく画面。 */
const MONUMENT_RANGES = Object.freeze({
  nearby: Object.freeze({ radius: NEARBY_RADIUS, limit: 3 }),
  detail: Object.freeze({ radius: 5000, limit: 3 }),
});

/** 範囲の中の碑を、近い順に。範囲の端ちょうども中とする。1 つも無ければ、空の並び。
 *  @returns {NearbyItem[]} */
const selectNearestMonuments = (monuments, point, { radius, limit }) =>
  sortByDistance(monuments.filter((monument) => distanceBetween(point, monument.point) <= radius)
    .map((monument) => createNearbyItem("monument", monument, point))).slice(0, limit);

// ---- 散歩道。道の札（どの道の何番か、いちばん近い目印まで）は、これで書く

/**
 * @typedef {{ readonly id: string, readonly number: number, readonly name: string, readonly point: import("../point/point.js").Point }} Landmark
 * @typedef {{ readonly id: string, readonly name: string, readonly landmarks: readonly Landmark[] }} Walk  並びは番号の順
 *
 * @typedef {object} NearbyWalk
 * @property {Walk} walk
 * @property {Landmark} nearest
 * @property {import("../point/displacement.js").Displacement} displacement  選んだ場所から、いちばん近い目印まで
 * @property {number | null} currentNumber  選んだ場所が目印そのものなら、その番号
 *
 * 散歩道を読む口の約束。場所を受け取らないことも、答えの分け方も、碑と同じ。
 * @typedef {object} WalkRepository
 * @property {() => Promise<import("../answer.js").Answer<{ walks: Walk[], note: string }>>} readAll  note は出典の字
 */

/** 道ごとの、目印の全部を囲む範囲（小数 4 桁で外側へ丸めた物）。データを読む前に「近くか」を言うために持つ。データとずれると、検査が落ちる。 */
const WALK_BOUNDS = Object.freeze({
  fukagawa: createBounds({ lon: 139.7919, lat: 35.6986 }, { lon: 139.8083, lat: 35.672 }),
  kanazawa: createBounds({ lon: 136.6478, lat: 36.5781 }, { lon: 136.6633, lat: 36.5554 }),
});

/**
 * どれかの道の近くか。遠ければ、データを読まずに「無い」と言える。読めなかったと言うのも、近くでだけ。
 *   四角までの距離で見るので、角では本当の近さより少し広い。目印が近くに在る場所では、必ず真になる。
 */
const isNearAnyWalk = (point) => Object.values(WALK_BOUNDS)
  .some((bounds) => distanceBetween(point, clampPoint(bounds, point)) <= NEARBY_RADIUS);

const isSamePlace = (a, b) => formatPoint(a) === formatPoint(b);   // URL と同じ 5 桁。読み直しても、同じ番号になる

/** 近くを通る道のうち、目印がいちばん近い道。点線までではなく、目印までの直線で測る。近くに無ければ null。
 *  @returns {NearbyWalk | null} */
const findNearbyWalk = (walks, point) => {
  const [nearest] = sortByDistance(walks.flatMap((walk) => walk.landmarks
    .map((landmark) => ({ walk, ...createNearbyItem("landmark", landmark, point) }))));
  if (!nearest || nearest.displacement.distance > NEARBY_RADIUS) return null;
  const { walk, subject, displacement } = nearest;
  return { walk, nearest: subject, displacement, currentNumber: walk.landmarks.find((landmark) => isSamePlace(landmark.point, point))?.number ?? null };
};

// ---- 在る・無い・分からないのまとめ

/** @typedef {"found" | "pending" | "unreachable" | "unknown" | "none"} NearbyState */

const hasValue = (answer) => ["ok", "partial"].includes(answer?.state) && (answer.value ?? null) !== null;

// 知らない形は「読めない」。「無い」と言うのは、無いと確かめたときだけ
const stateOf = (answer) => !answer ? "pending" : hasValue(answer) ? "found"
  : answer.state === "empty" || answer.state === "absent" ? "none" : "unreachable";

// 境目が「無い」と言い切れるわけ。足元に区分が無いときと、途中までしか見えないときは「分からない」
const NO_BORDER_REASONS = ["noBorderWithin", "borderBeyondLimit"];
const borderStateOf = (border) => {
  if (!border || hasValue(border)) return stateOf(border);
  if (border.state === "empty" && NO_BORDER_REASONS.includes(border.reason)) return "none";
  return border.state === "empty" && border.reason ? "unknown" : "unreachable";
};

/**
 * 資料ごとに、見せる物が在るか。3 つとも答えの形で、まだ返っていなければ null。
 *   found: 在る ／ pending: まだ分からない ／ unreachable: 読めない ／ unknown: 境目が在るか無いかを言えない ／ none: 無いと確かめた
 * @returns {{ monuments: NearbyState, border: NearbyState, walk: NearbyState }}
 */
const statesOf = ({ monuments, border, walk }) => ({ monuments: stateOf(monuments), border: borderStateOf(border), walk: stateOf(walk) });

/** いくつかの資料を合わせて、見せる物が在るか。1 つでも在れば found。「ありません」と言ってよいのは、全部 none のときだけ。
 *  @returns {NearbyState} */
const combineStates = (...states) => ["found", "pending", "unreachable", "unknown"].find((state) => states.includes(state)) ?? "none";

/** 3 つとも合わせて、「近く」に見せる物が在るか。 */
const summarizeNearby = (answers) => combineStates(...Object.values(statesOf(answers)));

/**
 * 近い順の先頭を「いちばん近い」と言い切れるか。
 *   読めていない所や、見えた範囲の外に、もっと近い物が在りうるときは言わない。
 */
const isNearestCertain = ({ monuments, border }, [nearest]) => {
  if (!nearest || nearest.displacement.distance > NEARBY_RADIUS) return false;
  if (!["found", "none"].includes(stateOf(monuments))) return false;
  return border?.state === "ok" || (border?.state === "empty" && border.reason === "borderBeyondLimit");
};

export {
  NEARBY_RADIUS, createNearbyItem, createBorderItem, sortByDistance, statesOf, combineStates, summarizeNearby, isNearestCertain,
  MONUMENT_RANGES, selectNearestMonuments, WALK_BOUNDS, isNearAnyWalk, findNearbyWalk,
};
globalThis.KonjakuNearby = {
  NEARBY_RADIUS, createNearbyItem, createBorderItem, sortByDistance, statesOf, combineStates, summarizeNearby, isNearestCertain,
  MONUMENT_RANGES, selectNearestMonuments, WALK_BOUNDS, isNearAnyWalk, findNearbyWalk,
};   // globalThis から引いている側（検査）のための橋
