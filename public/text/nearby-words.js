// 「近く」と「散歩道」の、画面に出す字。状態を渡すと、描くものが返る。
//
// 出典の文（災害名・種別・区分名）は、そのまま渡す。こちらで言い換えない。
//   すでに answer.js に在る字は、そこから借りる。
//
// DOM は持たない。

import * as KonjakuNearby from "../domain/nearby/nearby.js";
import * as KonjakuAnswer from "./answer.js";
import * as KonjakuLandNames from "./land-names.js";

const readingText = "この場所を調べています";
const { MONUMENT_RANGES: { nearby: monumentRange }, combineStates } = KonjakuNearby;
const { retry, monumentsUnreadable } = KonjakuAnswer.MAP;   // 部品を読めなかったとき（near-late.js）と同じ字

const { findLandformName } = KonjakuLandNames;
const { isTooClose, roundDistance, roundRange, toward } = KonjakuAnswer;

const nearbyText = {
  heading: "近くにあるもの",
  // 何が近いのかまで言う。鍵は、並べる物の kind。渡すのは、方角（キー）と距離（m）
  closest: {
    border: ({ bearing, m }) => isTooClose(m)
      ? "いちばん近い土地の境目は、すぐそば"
      : `いちばん近い土地の境目は、${toward(bearing)}${roundDistance(m)} 先`,
    monument: ({ m }) => isTooClose(m)
      ? "いちばん近い災害の碑は、すぐそば"
      : `いちばん近い災害の碑は、${roundDistance(m)} 先`,
  },
  closestLoaded: {
    border: ({ bearing, m }) => isTooClose(m)
      ? "読めた中で近い土地の境目は、すぐそば"
      : `読めた中で近い土地の境目は、${toward(bearing)}${roundDistance(m)} 先`,
    monument: ({ m }) => isTooClose(m)
      ? "読めた中で近い災害の碑は、すぐそば"
      : `読めた中で近い災害の碑は、${roundDistance(m)} 先`,
  },
  monument: "災害の碑",
  border: "土地の境目",
  howToShow: ({ rangeM, count }) => `${roundRange(rangeM)}以内の碑を、近い順に ${count} つまで`,
};

// found は「近く」の知らせ（NearbyFound）。碑も境目も無いときは null（帯から「近く」を外すので、無いとも言わない）。
const nearby = ({ states: { monuments, border }, answers, items: found, isNearestCertain }) => {
  const A = KonjakuAnswer, W = nearbyText, state = combineStates(monuments, border);
  if (state === "none") return null;
  const items = found.map(({ id, kind, displacement: { distance: m, direction: bearing }, subject }) => kind === "border"
    ? { id, mark: kind, kind: W.border, name: A.BORDER.sentence(findLandformName(subject.from.key), findLandformName(subject.to.key)),
        distanceText: A.BORDER.directionText({ bearing, m }), explanation: [A.BORDER.note] }
    : { id, mark: kind, kind: `${W.monument} ［${subject.disasterKind}］`, name: subject.name, distanceText: A.formatDistance(m),
        explanation: A.MONUMENT.description(subject) });

  // 読めなかったものは、ほかが在っても黙らない。
  const notice = [];
  if (monuments === "pending" || border === "pending") notice.push(readingText);
  if (monuments === "unreachable") notice.push(monumentsUnreadable);
  // 境目が分からない土地では、分かっている碑のことだけを、答えの段で言う。境目には触れない
  const saysNoMonument = state === "unknown", [nearest] = found;
  if (border === "unreachable") notice.push(A.BORDER.failed);
  return {
    heading: W.heading,
    shortNote: nearest ? (isNearestCertain ? W.closest : W.closestLoaded)[nearest.kind]({ bearing: nearest.displacement.direction, m: nearest.displacement.distance })
      : saysNoMonument ? A.MONUMENT.absent({ rangeM: monumentRange.radius, asOf: answers.monuments.asOf }) : null,
    note: monuments === "found" ? [A.MONUMENT_NOTE] : [],
    items,
    remark: monuments === "found" ? W.howToShow({ rangeM: monumentRange.radius, count: monumentRange.limit }) : null,
    notice,
    retry: monuments === "unreachable" || border === "unreachable" ? retry : null,
    credit: [...(monuments === "found" || saysNoMonument ? [A.MONUMENT.credit] : []),
      ...(border === "found" ? [A.BORDER.credit] : [])],
  };
};

const walkText = {
  // 点線は、歩ける道に見える。順番でしかないことを、番号を出すときに必ず言い、道でないことは説明の中で言う。
  sequence: "点線は、散歩道の順番です",
  notWalkable: "点線は、歩く道を示すものではありません。",
  failed: "散歩道を、うまく読み込めませんでした",
  landmarks: "散歩道の目印",
  // 番号が画面に 1 つも入らないとき
  farLandmark: ({ name, bearing, m }) => isTooClose(m)
    ? `いちばん近い目印は、${name}（すぐそば）`
    : `いちばん近い目印は、${name}（${toward(bearing)}${roundDistance(m)}）`,
  landmarksOnly: "この近くに、散歩道の目印があります",
};

// 散歩道の分。近くに無いときと、まだ返っていないときは null。
//   返す形は 近く と同じ。描くのも同じ components/near-list。
const walk = ({ states, answers }) => {
  const W = walkText, isAvailable = states.walk === "found";
  if (!isAvailable && states.walk !== "unreachable") return null;
  return {
    heading: W.landmarks, shortNote: null, items: [], remark: null,
    note: isAvailable ? [W.notWalkable] : [],
    notice: isAvailable ? [] : [W.failed],
    retry: isAvailable ? null : retry,
    credit: isAvailable ? [answers.walk.value.note] : [],
  };
};

// 「近く」の画面に出す 1 つ。碑と境目に、散歩道を足す。何も無ければ null。
//   頭 は答えの段の字。「点線は、散歩道の順番です」は、点線と同じ時に出し消しするので、ここには入れない（near-mode.js）。
//   調べ直す口は 1 つにまとめる。目印の出典は、いちばん最後。
const fit = (found) => {
  const { monuments, border, walk: walkState } = found.states;
  // 目印が在れば、「碑は無い」より、在るもののほうを言う
  const a = combineStates(monuments, border) === "unknown" && walkState === "found" ? null : nearby(found), b = walk(found);
  if (!a && !b) return null;
  const notice = [...(a?.notice ?? []), ...(b?.notice ?? [])];
  return {
    heading: nearbyText.heading, lead: a?.shortNote ?? notice[0] ?? walkText.landmarksOnly,
    note: [...(b?.note ?? []), ...(a?.note ?? [])], items: a?.items ?? [], remark: a?.remark ?? null, notice,
    retry: a?.retry ?? b?.retry ?? null,
    credit: [...(a?.credit ?? []), ...(b?.credit ?? [])],
  };
};

// 土地の高さの色の説明。色を出す部品（components/near-height）へ渡す
const heightText = { name: "土地の高さ", lowLabel: "低い", highLabel: "高い" };

export { nearby, nearbyText, walk, walkText, heightText, fit };
globalThis.KonjakuNearbyWords = { nearby, nearbyText, walk, walkText, heightText, fit };   // まだ globalThis から引いている側（画面の検査）のための橋
