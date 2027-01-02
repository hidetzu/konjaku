// くわしく画面をつなぐ所。外から読む口を受け取り、答えを組み立てる部品を作って、画面へ渡す。どこから読むかは知らない。
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import { createAnswerLandProfile } from "../application/land/land-profile-graph.js";
import * as KonjakuFindNearby from "../application/nearby/find-nearby.js";
import * as KonjakuBasemap from "../map/basemap.js";
import * as KonjakuDeep from "./deep.js";
import { watchTheme } from "./watch-page.js";

// 下地は 1 つで、覚えた枚を、読み物のどの地図も使う。使うときに作るので、場所が決まるまで読み始めない。画面の明暗が替わったら、出ている地図を描き直す
const createLayBase = (basemap) => {
  let base = null;
  return () => {
    if (base) return base;
    watchTheme(() => { for (const map of document.querySelectorAll("konjaku-map")) map.recolor(); });
    return (base = KonjakuBasemap.createBase(basemap));
  };
};

/**
 * landforms・landCovers・photos は、土地と写真を読むリポジトリ。keep は、答えを控えの在る口に包む関数。mergeRequests は、同じ頼みを 1 回にまとめる関数。
 * readMonuments は碑の一覧を、readLandArea は範囲の中の明治期の数を読む口。elevations は、線に沿った標高を読む口。basemap は、下地を読む口。ほかは、そのまま画面へ渡す。
 */
const createDeepPage = ({ landforms, landCovers, photos, keep, mergeRequests, readMonuments, readLandArea, elevations, basemap, ...parts }) => {
  const { answerPhotoHistory, answerBorder, answerLand } = KonjakuAnswerPoint.createLandAnswers({ landforms, landCovers, photos, keep, mergeRequests });
  return KonjakuDeep.createDeepPage({
    ...parts,
    answerPoint: answerLand,   // 写真は一緒に頼まない。見出しのあとに、画面が自分で頼む
    answerPhotoHistory,
    answerBorder,
    findNearbyMonuments: KonjakuFindNearby.createFindNearbyMonuments({ readMonuments }),
    answerLandArea: readLandArea,
    answerLandProfile: createAnswerLandProfile({ elevations, landforms }),
    layBase: createLayBase(basemap),
  });
};

export { createDeepPage };
globalThis.KonjakuDeepWiring = { createDeepPage };   // globalThis から引いている側（計算と静的の検査）のための橋
