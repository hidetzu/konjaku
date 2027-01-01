// index.html の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import * as KonjakuMapWiring from "../pages/map-wiring.js";
import { createGsiBasemap } from "../infra/basemap/gsi-basemap.js";
import * as KonjakuGsiLandCover from "../infra/land/gsi-land-cover.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuGsiPhotos from "../infra/past/gsi-photos.js";
import * as KonjakuGsiAddressSearch from "../infra/place/gsi-address-search.js";
import * as KonjakuGsiPlaceName from "../infra/place/gsi-place-name.js";
import * as KonjakuPlaceMemory from "../infra/place/place-memory.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import { writeTheme } from "../infra/theme-memory.js";
import * as KonjakuStatic from "../infra/static-json.js";
import * as KonjakuTabCache from "../infra/tab-cache.js";
import * as Konjaku from "../infra/verify.js";

const { GSI, readImage, readPixels, landforms, readOutside } = Konjaku, { track } = KonjakuTelemetry;
const { readPlaceMemory, writePlaceMemory } = KonjakuPlaceMemory;
const { createTabCache, mergeRequests } = KonjakuTabCache, keep = createTabCache(() => sessionStorage);
const basemap = createGsiBasemap();
const landCovers = KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
const photoImages = KonjakuGsiPhotos.createGsiPhotoImages(), photos = KonjakuGsiPhotos.createGsiPhotos({ images: photoImages, readImage, readPixels });
// 碑と散歩道は、最初の答えのあとに読む。読む部品も、そのときまで読まない
const { createLateSource } = KonjakuStatic;
const loadReadMonuments = createLateSource("./infra/nearby/monuments.js", "createMonuments", { readOutside });
const loadReadWalks = createLateSource("./infra/nearby/walks.js", "createWalks", { readOutside });
const loadElevation = createLateSource("./infra/land/gsi-elevation.js", "createGsiElevation", { readOutside, readImage, readPixels });
const { findAt: findPlaceName } = KonjakuGsiPlaceName.createGsiPlaceName({ readOutside });
const savedPlaces = KonjakuSaved.openSavedPlaces(() => localStorage);
const { searchAddress } = KonjakuGsiAddressSearch.createGsiAddressSearch({ readOutside });
KonjakuMapWiring.start({ landforms, landCovers, photos, photoImages, basemap, keep, mergeRequests, loadReadMonuments, loadReadWalks, loadElevation, track, searchAddress, findPlaceName, savedPlaces, readPlaceMemory, writePlaceMemory, writeTheme });

document.documentElement.dataset.started = "";   // 最後まで動いた印
