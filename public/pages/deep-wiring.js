// くわしく画面をつなぐ所。外から読む口を受け取り、答えを組み立てる部品を作って、画面へ渡す。どこから読むかは知らない。
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import { createAnswerLandProfile } from "../application/land/land-profile-graph.js";
import { createNamePlace } from "../application/place/name-place.js";
import * as KonjakuFindNearby from "../application/nearby/find-nearby.js";
import { createReadTownScene } from "../application/town/read-town-scene.js";
import * as KonjakuBasemap from "../map/basemap.js";
import * as KonjakuDeep from "./deep.js";
import { watchTheme } from "./watch-page.js";
import { joinPlaceName } from "../text/words.js";

// 下地は 1 つで、覚えた枚を、読み物のどの地図も使う。使うときに作るので、場所が決まるまで読み始めない。画面の明暗が替わったら、出ている地図を描き直す
//   自前の描き方は、読み物のあとに届く。それまでは、描き手の無い下地を渡す。届くか、届かないと決まったら、描き手を入れて、出ている地図を描く
const createBaseLayer = (basemap) => {
  const showMaps = (act) => { for (const map of document.querySelectorAll("konjaku-map")) act(map); };
  let base = null, isWatching = false;
  const isSettled = () => !!globalThis.KonjakuBasemapVector || document.readyState === "complete";
  const fill = () => {
    if (!base || base.painters.length) return;
    base.painters.push(...KonjakuBasemap.createBase(basemap).painters);
    showMaps((map) => map.show({}));
  };
  return {
    layBase() {
      if (base) return base;
      base = { zoom: KonjakuBasemap.ZOOM, painters: [] };
      if (isSettled()) base.painters.push(...KonjakuBasemap.createBase(basemap).painters);
      if (isWatching) return base;
      isWatching = true;
      watchTheme(() => showMaps((map) => map.recolor()));
      if (!base.painters.length) { document.addEventListener("DOMContentLoaded", fill, { once: true }); addEventListener("load", fill, { once: true }); }   // 保存一覧では、片方が済んでいることがある
      return base;
    },
    renewBase() { if (base?.painters.length) base = null; },   // 読めなかった下地を、はじめから読み直す
  };
};

/**
 * landforms・landCovers・photos は、土地と写真を読むリポジトリ。keep は、答えを控えの在る口に包む関数。mergeRequests は、同じ頼みを 1 回にまとめる関数。
 * readSavedName は保存したときの名を、findPlaceName は町の名を聞く口。readMonuments は碑の一覧を、readLandArea は範囲の中の明治期の数を読む口。elevations は、線に沿った標高を読む口。basemap は、下地を読む口。town は、街の建物を読むリポジトリ。ほかは、そのまま画面へ渡す。
 */
const createDeepPage = ({ landforms, landCovers, photos, keep, mergeRequests, readMonuments, readLandArea, elevations, basemap, town, readSavedName, findPlaceName, ...parts }) => {
  const { answerPhotoHistory, answerBorder, answerLand } = KonjakuAnswerPoint.createLandAnswers({ landforms, landCovers, photos, keep, mergeRequests });
  const { layBase, renewBase } = createBaseLayer(basemap);
  return KonjakuDeep.createDeepPage({
    ...parts,
    answerPoint: answerLand,   // 写真は一緒に頼まない。見出しのあとに、画面が自分で頼む
    namePlace: createNamePlace({ readSavedName, findPlaceName, toName: joinPlaceName }),
    answerPhotoHistory,
    answerBorder,
    findNearbyMonuments: KonjakuFindNearby.createFindNearbyMonuments({ readMonuments }),
    answerLandArea: readLandArea,
    answerLandProfile: createAnswerLandProfile({ elevations, landforms }),
    findTownAt: town.findAt,
    readTownScene: createReadTownScene({ readTown: town.readWithin, readLandCovers: parts.readLandCovers }),
    createGroundPainter: (changed) => globalThis.KonjakuBasemapVector?.create({ readTile: basemap.readTile, changed }) ?? null,
    layBase,
    renewBase,
  });
};

export { createDeepPage };
globalThis.KonjakuDeepWiring = { createDeepPage };   // globalThis から引いている側（計算と静的の検査）のための橋
