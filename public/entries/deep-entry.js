// くわしく画面の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import * as KonjakuFindNearby from "../application/nearby/find-nearby.js";
import * as KonjakuDeep from "../pages/deep.js";
import "../pages/saved-count.js";
import "../pages/menu.js";
import * as KonjakuLand from "../infra/land.js";
import * as KonjakuGround from "../infra/land/ground.js";
import * as KonjakuGsiElevation from "../infra/land/gsi-elevation.js";
import * as KonjakuGsiLandCover from "../infra/land/gsi-land-cover.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuMonument from "../infra/nearby/monuments.js";
import * as KonjakuGsiPhotos from "../infra/past/gsi-photos.js";
import * as KonjakuPlaceMemory from "../infra/place/place-memory.js";
import * as KonjakuTabCache from "../infra/tab-cache.js";
import * as Konjaku from "../infra/verify.js";

const { GSI, readImage, readPixels, landforms, readOutside } = Konjaku, { track } = KonjakuTelemetry, { readPlaceMemory } = KonjakuPlaceMemory;
const keep = KonjakuTabCache.createTabCache(() => sessionStorage);
// landforms は、境目と同じ 1 つを使う。もう 1 つ作ると、同じタイルを 2 回読む
const answerLandform = keep("landform", KonjakuAnswerPoint.createAnswerLandform({ landforms }));
const landCovers = KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
const findLandCover = keep("landCover", landCovers.findAt);
const answerBorder = KonjakuAnswerPoint.createAnswerBorder(landforms);
const answerPhotoHistory = KonjakuTabCache.mergeRequests(keep("photoHistory", KonjakuAnswerPoint.createAnswerPhotoHistory({ photos: KonjakuGsiPhotos.createGsiPhotos({ tilesUrl: GSI, readImage, readPixels }) })));
// 写真は渡さない。明治期を読み直したあとに、画面が自分で頼む。読めなかった年代は、読み取りの記録でもう一度頼む
const answerPoint = KonjakuAnswerPoint.createAnswerPoint({ answerLandform, findLandCover });
const { readAll: readMonuments } = KonjakuMonument.createMonuments({ readOutside });
const findNearbyMonuments = KonjakuFindNearby.createFindNearbyMonuments({ readMonuments });
const findElevation = KonjakuLand.createFindElevation(KonjakuGsiElevation.createGsiElevation({ tilesUrl: GSI, readOutside }).findAt);
const answerLandArea = KonjakuAnswerPoint.createAnswerLandArea({ readLandArea: KonjakuLand.createReadLandArea(landCovers.readWithin) });
const { findSoilAt, findForecastAt } = KonjakuGround.createGround({ readOutside });
const drawDeep = KonjakuDeep.createDeepPage({ answerPoint, findLandCover, answerPhotoHistory, answerBorder, findNearbyMonuments, findElevation, answerLandArea, findSoilAt, findForecastAt, readPlaceMemory });
KonjakuDeep.start({ drawDeep, track });

export { drawDeep };   // 広い幅の保存一覧画面が受け取る
document.documentElement.dataset.started = "";   // 最後まで動いた印
