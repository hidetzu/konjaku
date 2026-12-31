// この一帯の地盤と、揺れの見込み。読む口の約束と、見込みを数で言わない境目を持つ。
//   微地形と揺れの見込みを、因果でつながない。揺れの見込みは、その土地の地盤だけで決まらない。
//
// 環境: ブラウザと Node。import で読む

/**
 * 2 つは別の資料で、片方だけ読めることがある。読めなかったほうだけ、頼み直せる。
 *   empty は無い ／ absent: 資料の範囲の外（海の上など） ／ unreachable: 読めないか、値がそろわない。わけは errorCode
 *   場所を外へ送る。答えの evidence に、場所も住所も入れない
 * @typedef {object} GroundRepository
 * @property {(point: { lon: number, lat: number }) => Promise<import("../answer.js").Answer<Soil>>} findSoilAt  地盤
 * @property {(point: { lon: number, lat: number }) => Promise<import("../answer.js").Answer<Forecast>>} findForecastAt  揺れの見込み
 *
 * @typedef {{ microLandform: string | null, amplification: number | null }} Soil  名と増幅率の、両方が null にはならない
 * @typedef {"lower5" | "upper5" | "lower6" | "upper6"} Intensity  震度 5 弱・5 強・6 弱・6 強
 * @typedef {{ intensity: Intensity, probability: number }[]} Forecast  今後 30 年に起きる見込み。弱い揺れから順に、いつも 4 つ
 */

// 丸めると 0% になる値がある（例: 0.000261 は、小数第 1 位で丸めると 0.0%）。
//   「0%」は「起きない」と読まれる。だから、この境目の外は数にしない。同じ理由で、99.5% 以上も「100%」にしない。
const NEGLIGIBLE = 0.005, NEARLY_CERTAIN = 0.995;

export { NEGLIGIBLE, NEARLY_CERTAIN };
globalThis.KonjakuGroundValue = { NEGLIGIBLE, NEARLY_CERTAIN };   // globalThis から引いている側（検査）のための橋
