// 散歩道（名前のある目印を、番号順につないだもの）を読む。近くに在るかを決めるのは、使う側。
//
// データは散歩道の束。土地の答え（地形・明治期・境目）は入っていない。
//   入れると、地図の答えと食い違う日が来る。番号を押したら、ふつうの場所と同じように調べる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuWalk

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuPoint from "../../domain/point/point.js";

const { createAnswer } = KonjakuAnswerType, { createPoint } = KonjakuPoint;

const walksPath = "./data/walk.json";

const isLandmark = (stop, i) => stop?.n === i + 1 && typeof stop.name === "string" && !!stop.name && !!createPoint(stop);
const isWalk = (walk) => !!walk?.id && !!walk.name && Array.isArray(walk.stops) && walk.stops.length >= 2 && walk.stops.every(isLandmark);
const toWalk = ({ id, name, stops }) => ({ id, name, landmarks: stops.map((stop) => ({ id: `${id}-${stop.n}`, number: stop.n, name: stop.name, point: createPoint(stop) })) });

/**
 * 場所は受け取らない。形が 1 か所でも崩れていれば、全部を「読めない」にする。
 * @param {{ fetchFile: (path: string) => Promise<{ state: string, data?: unknown }> }} ports
 * @returns {() => Promise<import("../../domain/answer.js").Answer<{ walks: import("../../domain/nearby/nearby.js").Walk[], note: string }>>}  note は出典の字
 */
const createReadWalks = ({ fetchFile }) => async () => {
  const file = await fetchFile(walksPath).catch(() => null), data = file?.state === "ok" ? file.data : null;
  if (!data?.note || !Array.isArray(data.walks) || !data.walks.length || !data.walks.every(isWalk)) return createAnswer({ state: "unreachable" });
  return createAnswer({ state: "ok", value: { walks: data.walks.map(toWalk), note: data.note } });
};

export { createReadWalks };
globalThis.KonjakuWalk = { createReadWalks };   // globalThis から引いている側（検査）のための橋
