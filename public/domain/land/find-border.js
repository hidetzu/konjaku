// 足元の区分が、どこで別の区分に変わるか。読んだ地図を受け取り、いちばん近い境目を答える。
//   境目は区分の面の縁。現地の見た目が変わるとは限らない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuFindBorder

import * as KonjakuAnswerType from "../answer.js";
import * as KonjakuErrorCode from "../error-code.js";
import * as KonjakuDisplacement from "../point/displacement.js";
import * as KonjakuGeo from "../point/geo.js";
import * as KonjakuPoint from "../point/point.js";

const { createPoint } = KonjakuPoint, { EARTH_RADIUS, directionBetween } = KonjakuDisplacement, { createAnswer, summarizeReads } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode;
const { position: positionOf, tileWidthM: widthAt, isInsidePolygon: isInside, polygons: polygonsOf } = KonjakuGeo;

/**
 * @typedef {import("../point/point.js").Point} Point
 * @typedef {import("./land-repository.js").Landform} Landform
 * @typedef {import("./land-repository.js").LandformFace} LandformFace
 * @typedef {import("./land-repository.js").LandformSurroundings} LandformSurroundings
 *
 * @typedef {object} LandBorder
 * @property {Point} point  境目の線の上で、選んだ点にいちばん近い所
 * @property {import("../point/displacement.js").Displacement} displacement  選んだ点から point まで。distance は 1m に丸めた数
 * @property {Landform} from  足元の区分
 * @property {Landform} to    向こう側の区分
 */

/** これより遠い境目は出さない（m）。測って出した数ではなく、決めた数。 */
const BORDER_LIMIT = 600;
/** ここまで全部見えていれば「無い」と言える（m）。災害の碑を探す範囲と同じ。 */
const REQUIRED_VIEW = 500;

// 表に無い番号は、番号どうしで比べる。同じ区分の面の継ぎ目は、境目ではない
const isSameClass = (a, b) => a.landform && b.landform ? a.landform.key === b.landform.key : a.unknownCode === b.unknownCode;

// 1km くらいまでの近さで使う、その場かぎりの平面（m）
const createPlane = (lat) => {
  const radian = Math.PI / 180, eastWest = EARTH_RADIUS * radian * Math.cos(lat * radian), northSouth = EARTH_RADIUS * radian;
  return { flatten: ([lon, lat]) => [lon * eastWest, lat * northSouth], restore: ([x, y]) => createPoint({ lon: x / eastWest, lat: y / northSouth }) };
};

// 線分の上で、いちばん近い所
const closestOnSegment = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, squared = dx * dx + dy * dy;
  if (squared === 0) return [ax, ay];
  const ratio = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / squared));
  return [ax + ratio * dx, ay + ratio * dy];
};

// 足元と違う区分の面の、いちばん近い縁。無ければ null
const findNearestEdge = (faces, here, point) => {
  const plane = createPlane(point.lat), origin = plane.flatten([point.lon, point.lat]);
  let nearest = { distance: Infinity };
  for (const face of faces) {
    if (isSameClass(face, here)) continue;
    for (const ring of polygonsOf(face.shape).flat()) ring.forEach((end, i) => {
      const [x, y] = closestOnSegment(origin, plane.flatten(ring.at(i - 1)), plane.flatten(end));
      const distance = Math.hypot(x - origin[0], y - origin[1]);
      if (distance < nearest.distance) nearest = { distance, face, position: [x, y] };
    });
  }
  return nearest.face ? { face: nearest.face, distance: Math.round(nearest.distance), point: plane.restore(nearest.position) } : null;
};

// 読んだ範囲の、いちばん近い端まで（m）。地図の上の長さを、選んだ点の緯度の縮尺で m に直す
const visibleDistanceFrom = (point, { northWest, southEast }) => {
  const { x, y } = positionOf(point, 0), from = positionOf(northWest, 0), to = positionOf(southEast, 0);
  return Math.min(x - from.x, to.x - x, y - from.y, to.y - y) * widthAt(point.lat, 0);
};

/**
 * 上から順に見て、当たった所で決まる。
 *   ok: 見つかった ／ partial で value が在る: 見つかったが、読めない枚に、もっと近い物が在りうる。わけは errorCode
 *   unreachable: 読めない枚が在って見つからない。わけは errorCode。見つかったが区分が分からないときは badResponse
 *   empty: わけは reason
 *     「無い」: noBorderWithin。遠くには在れば borderBeyondLimit
 *     「無い」とは言えない: 途中までしか見えない notFullySeen、そのうち遠くには在る borderBeyondView、足元に区分が無い noLandformHere
 * @param {LandformSurroundings} surroundings
 * @param {Point} point
 * @returns {import("../answer.js").Answer<LandBorder>}
 */
const findBorder = ({ bounds, maps }, point) => {
  const answer = (found) => createAnswer({ source: "landform", ...found });
  // 読めない枚だけをまとめ、わけを 1 つ選ぶ。404 の枚まで渡すと、9 枚とも 404 のときに、わけが「無い」になってしまう
  const errorCode = summarizeReads(maps.filter(({ state }) => state === "unreachable"))?.errorCode ?? null;
  const faces = maps.flatMap((map) => map.value?.faces ?? []);
  const here = faces.find(({ shape }) => isInside(point, shape));
  const edge = here ? findNearestEdge(faces, here, point) : null;
  const visible = here ? visibleDistanceFrom(point, bounds) : 0;

  if (edge && edge.distance <= BORDER_LIMIT && edge.distance <= visible) {
    const from = here.landform, to = edge.face.landform;
    if (!from || !to) return answer({ errorCode: ERROR_CODE.badResponse });
    const displacement = { distance: edge.distance, direction: directionBetween(point, edge.point) };
    return answer({ value: { point: edge.point, displacement, from, to }, errorCode });
  }
  if (errorCode) return answer({ errorCode });
  if (!here) return answer({ reason: "noLandformHere" });
  const isFullySeen = maps.every(({ state }) => state !== "absent") && visible >= REQUIRED_VIEW;
  if (edge && edge.distance > BORDER_LIMIT) return answer({ reason: isFullySeen ? "borderBeyondLimit" : "borderBeyondView" });
  return answer({ reason: isFullySeen ? "noBorderWithin" : "notFullySeen" });
};

export { findBorder, BORDER_LIMIT, REQUIRED_VIEW };
globalThis.KonjakuFindBorder = { findBorder, BORDER_LIMIT, REQUIRED_VIEW };   // globalThis から引いている側（検査）のための橋
