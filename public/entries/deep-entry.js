// くわしく画面の始まり。部品を作り、画面へ渡して、動かす。1 つでも届かなければ、どれも動かない（HTML に書いた知らせが出る）。
//   書いてよいのは、import・部品を作る行・start を 1 回呼ぶ行・export だけ。infra を読んでよいのも、入口だけ
import * as KonjakuDeep from "../pages/deep.js";
import * as KonjakuDeepWiring from "../pages/deep-wiring.js";
import * as KonjakuLand from "../infra/land.js";
import { createGsiBasemap } from "../infra/basemap/gsi-basemap.js";
import * as KonjakuGround from "../infra/land/ground.js";
import * as KonjakuGsiElevation from "../infra/land/gsi-elevation.js";
import * as KonjakuGsiLandCover from "../infra/land/gsi-land-cover.js";
import * as KonjakuTelemetry from "../infra/measure/measure-send.js";
import * as KonjakuMonument from "../infra/nearby/monuments.js";
import * as KonjakuGsiPhotos from "../infra/past/gsi-photos.js";
import * as KonjakuGsiPlaceName from "../infra/place/gsi-place-name.js";
import * as KonjakuPlaceMemory from "../infra/place/place-memory.js";
import * as KonjakuSaved from "../infra/saved/saved-places.js";
import { writeTheme } from "../infra/theme-memory.js";
import * as KonjakuStatic from "../infra/static-json.js";
import { createTownFiles } from "../infra/town/town-files.js";
import * as KonjakuTabCache from "../infra/tab-cache.js";
import * as Konjaku from "../infra/verify.js";

const { GSI, readImage, readPixels, landforms, readOutside, swaleLegend: readLandCoverLegend } = Konjaku, { track } = KonjakuTelemetry, { readPlaceMemory } = KonjakuPlaceMemory;
const { createTabCache, mergeRequests } = KonjakuTabCache, keep = createTabCache(() => sessionStorage);
const basemap = createGsiBasemap();
const landCovers = KonjakuGsiLandCover.createGsiLandCover({ tilesUrl: GSI, readImage, readPixels });
const photoImages = KonjakuGsiPhotos.createGsiPhotoImages(), photos = KonjakuGsiPhotos.createGsiPhotos({ images: photoImages, readImage, readPixels });
const { readAll: readMonuments } = KonjakuMonument.createMonuments({ readOutside });
const elevations = KonjakuGsiElevation.createGsiElevation({ readOutside, readImage, readPixels }), findElevation = KonjakuLand.createFindElevation(elevations.findAt);
const { readWithin: readLandCovers } = landCovers, readLandArea = KonjakuLand.createReadLandArea(readLandCovers);
const { findSoilAt, findForecastAt } = KonjakuGround.createGround({ readOutside });
const { findAt: findPlaceName } = KonjakuGsiPlaceName.createGsiPlaceName({ readOutside });
const town = createTownFiles({ readOutside });
const loadTownView = KonjakuStatic.createLateSource("./components/town-view/town-view.js", "defineTownView");
const readSavedName = KonjakuSaved.createReadSavedName(() => localStorage), savedPlaces = KonjakuSaved.openSavedPlaces(() => localStorage);
const drawDeep = KonjakuDeepWiring.createDeepPage({ landforms, landCovers, photos, keep, mergeRequests, readMonuments, readLandArea, elevations, findElevation, findSoilAt, findForecastAt, readPlaceMemory, readSavedName, findPlaceName, readLandCoverLegend, photoImages, readImage, readLandCovers, basemap, town, loadTownView });
KonjakuDeep.start({ drawDeep, track, savedPlaces, writeTheme });

export { drawDeep };   // 広い幅の保存一覧画面が受け取る
document.documentElement.dataset.started = "";   // 最後まで動いた印
