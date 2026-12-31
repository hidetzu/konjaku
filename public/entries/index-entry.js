// index.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。source を読んでよいのも、入口だけ
import * as KonjakuAnswerPoint from "../application/land/answer-point.js";
import "../pages/saved-count.js";
import * as KonjakuTop from "../pages/top.js";
import "../pages/menu.js";
import * as KonjakuGsiLandCover from "../source/land/gsi-land-cover.js";
import * as KonjakuTelemetry from "../source/measure/measure-send.js";
import * as KonjakuGsiPhotos from "../source/past/gsi-photos.js";
import * as KonjakuGsiAddressSearch from "../source/place/gsi-address-search.js";
import * as KonjakuPlaceMemory from "../source/place/place-memory.js";
import * as KonjakuStatic from "../source/static-json.js";
import * as KonjakuTabCache from "../source/tab-cache.js";
import * as Konjaku from "../source/verify.js";

const { GSI, loadImage: readImage, readPixels, landforms } = Konjaku, { track } = KonjakuTelemetry;
const { readPlaceMemory, writePlaceMemory } = KonjakuPlaceMemory;
const keep = KonjakuTabCache.createTabCache(() => sessionStorage);
// landforms は、境目と同じ 1 つを使う。もう 1 つ作ると、同じタイルを 2 回読む
const answerLandform = keep("landform", KonjakuAnswerPoint.createAnswerLandform({ landforms }));
const landCovers = KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
const findLandCover = keep("landCover", landCovers.findAt);
const readLandforms = landforms.readWithin, readLandCovers = landCovers.readWithin;
const answerBorder = KonjakuAnswerPoint.createAnswerBorder(landforms);
const answerPhotoHistory = KonjakuTabCache.mergeRequests(keep("photoHistory", KonjakuAnswerPoint.createAnswerPhotoHistory({ photos: KonjakuGsiPhotos.createGsiPhotos({ tilesUrl: GSI, readImage, readPixels }) })));
// 保存に書き足すとき。写真は使わないので、頼まない
const answerLand = KonjakuAnswerPoint.createAnswerPoint({ answerLandform, findLandCover });
const answerPoint = KonjakuAnswerPoint.createAnswerPoint({ answerLandform, findLandCover, answerPhotoHistory, photosAfter: "landform" });
// 碑と散歩道は、最初の答えのあとに読む。読む部品も、そのときまで読まない
const { createLateSource, fetchFile } = KonjakuStatic;
const loadReadMonuments = createLateSource("./source/nearby/monuments.js", "createReadMonuments", { fetchFile });
const loadReadWalks = createLateSource("./source/nearby/walks.js", "createReadWalks", { fetchFile });
const { searchAddress } = KonjakuGsiAddressSearch.createGsiAddressSearch({ timeoutMs: KonjakuStatic.TIMEOUT_MS });
KonjakuTop.start({ answerPoint, answerLand, answerBorder, readLandforms, readLandCovers, loadReadMonuments, loadReadWalks, track, searchAddress, readPlaceMemory, writePlaceMemory });

document.documentElement.dataset.started = "";   // 最後まで動いた印
