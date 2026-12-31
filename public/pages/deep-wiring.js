// くわしく画面をつなぐ所。外から読む口を受け取り、答えを組み立てる部品を作って、画面へ渡す。どこから読むかは知らない。
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import * as KonjakuFindNearby from "../application/nearby/find-nearby.js";
import * as KonjakuDeep from "./deep.js";

/**
 * landforms・landCovers・photos は、土地と写真を読むリポジトリ。keep は、答えを控えの在る口に包む関数。mergeRequests は、同じ頼みを 1 回にまとめる関数。
 * readMonuments は碑の一覧を、readLandArea は範囲の中の明治期の数を読む口。ほかは、そのまま画面へ渡す。
 */
const createDeepPage = ({ landforms, landCovers, photos, keep, mergeRequests, readMonuments, readLandArea, ...parts }) => {
  const { findLandCover, answerPhotoHistory, answerBorder, answerLand } = KonjakuAnswerPoint.createLandAnswers({ landforms, landCovers, photos, keep, mergeRequests });
  return KonjakuDeep.createDeepPage({
    ...parts,
    answerPoint: answerLand,   // 写真は一緒に頼まない。明治期を読み直したあとに、画面が自分で頼む。読めなかった年代は、読み取りの記録でもう一度頼む
    findLandCover,
    answerPhotoHistory,
    answerBorder,
    findNearbyMonuments: KonjakuFindNearby.createFindNearbyMonuments({ readMonuments }),
    answerLandArea: KonjakuAnswerPoint.createAnswerLandArea({ readLandArea }),
  });
};

export { createDeepPage };
globalThis.KonjakuDeepWiring = { createDeepPage };   // globalThis から引いている側（計算と静的の検査）のための橋
