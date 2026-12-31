// 地図画面をつなぐ所。外から読む口を受け取り、答えを組み立てる部品を作って、画面へ渡す。どこから読むかは知らない。
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import "./saved-count.js";
import * as KonjakuTop from "./top.js";

/**
 * landforms・landCovers・photos は、土地と写真を読むリポジトリ。keep は、答えを控えの在る口に包む関数。mergeRequests は、同じ頼みを 1 回にまとめる関数。
 * ほかは、そのまま画面へ渡す。
 */
const start = ({ landforms, landCovers, photos, keep, mergeRequests, ...parts }) => {
  const { answerLandform, findLandCover, answerPhotoHistory, answerBorder, answerLand } = KonjakuAnswerPoint.createLandAnswers({ landforms, landCovers, photos, keep, mergeRequests });
  KonjakuTop.start({
    ...parts,
    answerPoint: KonjakuAnswerPoint.createAnswerPoint({ answerLandform, findLandCover, answerPhotoHistory, photosAfter: "landform" }),
    answerLand,   // 保存に書き足すとき。写真は使わないので、頼まない
    answerBorder,
    readLandforms: landforms.readWithin,
    readLandCovers: landCovers.readWithin,
  });
};

export { start };
globalThis.KonjakuMapWiring = { start };   // globalThis から引いている側（計算と静的の検査）のための橋
