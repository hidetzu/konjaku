// 散歩道（名前のある目印を、番号順につないだもの）を読む。近くに在るかを決めるのは、使う側。
//
// データは散歩道の束。土地の答え（地形・明治期・境目）は入っていない。
//   入れると、地図の答えと食い違う日が来る。番号を押したら、ふつうの場所と同じように調べる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuWalk

import * as KonjakuPoint from "../../domain/point/point.js";

const { createPoint } = KonjakuPoint;

const walksPath = "./data/walk.json";

const isLandmark = (stop, i) => stop?.n === i + 1 && typeof stop.name === "string" && !!stop.name && !!createPoint(stop);
const isWalk = (walk) => !!walk?.id && !!walk.name && Array.isArray(walk.stops) && walk.stops.length >= 2 && walk.stops.every(isLandmark);
const toWalk = ({ id, name, stops }) => ({ id, name, landmarks: stops.map((stop) => ({ id: `${id}-${stop.n}`, number: stop.n, name: stop.name, point: createPoint(stop) })) });
const toWalks = ({ walks, note }) => (note && Array.isArray(walks) && walks.length && walks.every(isWalk) ? { walks: walks.map(toWalk), note } : null);

/**
 * 形が 1 か所でも崩れていれば、全部を「読めない」にする。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/nearby/nearby.js").WalkRepository}
 */
const createWalks = ({ readOutside }) => ({ readAll: () => readOutside(walksPath, { source: "walks", parse: toWalks }) });

export { createWalks };
globalThis.KonjakuWalk = { createWalks };   // globalThis から引いている側（検査）のための橋
