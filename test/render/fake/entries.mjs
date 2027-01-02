// 検査だけが使う、画面の入口。つなぐ所は本番と同じ物を呼び、外から読む物だけを作り物にして渡す。
//   関数は、字のまま画面へ配られて、画面の中で動く。使えるのは、受け取った物だけ。
//   入口の中では待たない。待つと、画面が「読み込めませんでした」と言い、部品を頼み直す
import { readFileSync } from "node:fs";

// 町名だけは本物の部品が読む。返事は、検査が書いた町名（townName）を、外へ出る手前で返す
const openMap = ({ Fake, table, wiring, basemap, send, memory, cache, saved, theme, placeName, outside }) => wiring.start({
  landforms: Fake.createFakeLandforms(table), landCovers: Fake.createFakeLandCovers((size) => new OffscreenCanvas(size, size)), photos: Fake.createFakePhotos(), photoImages: Fake.createFakePhotoImages(),
  basemap: basemap.createGsiBasemap(),   // 下地だけは本物の部品が読む。返事は、外へ出る手前で返す
  keep: cache.createTabCache(() => sessionStorage), mergeRequests: cache.mergeRequests,
  loadReadMonuments: async () => Fake.createFakeList("monuments"), loadReadWalks: async () => Fake.createFakeList("walks"), loadElevation: async () => Fake.createFakeElevation(),
  searchAddress: Fake.createFakeAddresses().searchAddress, findPlaceName: placeName.createGsiPlaceName({ readOutside: outside.readOutside }).findAt,
  savedPlaces: Fake.openSavedPlaces(() => saved.openSavedPlaces(() => localStorage)),
  track: send.track, readPlaceMemory: memory.readPlaceMemory, writePlaceMemory: memory.writePlaceMemory, writeTheme: theme.writeTheme,
});

const openDeep = ({ Fake, table, wiring, deep, townView, land, basemap, send, memory, cache, saved, theme, placeName, outside }) => {
  const landCovers = Fake.createFakeLandCovers((size) => new OffscreenCanvas(size, size)), elevations = Fake.createFakeElevation();
  const drawDeep = wiring.createDeepPage({
    landforms: Fake.createFakeLandforms(table), landCovers, photos: Fake.createFakePhotos(),
    keep: cache.createTabCache(() => sessionStorage), mergeRequests: cache.mergeRequests,
    readMonuments: Fake.createFakeList("monuments").readAll, readLandArea: land.createReadLandArea(landCovers.readWithin),
    elevations, findElevation: land.createFindElevation(elevations.findAt), ...Fake.createFakeGround(), readPlaceMemory: memory.readPlaceMemory,
    readSavedName: saved.createReadSavedName(() => localStorage), findPlaceName: placeName.createGsiPlaceName({ readOutside: outside.readOutside }).findAt, readLandCoverLegend: outside.swaleLegend, photoImages: Fake.createFakePhotoImages(),
    readImage: outside.readImage, readLandCovers: landCovers.readWithin, basemap: basemap.createGsiBasemap(), town: Fake.createFakeTown(), loadTownView: async () => townView.defineTownView(),   // 帯の絵と下地は、本物の部品が読む。返事は、外へ出る手前で返す
  });
  deep.start({ drawDeep, track: send.track, savedPlaces: saved.openSavedPlaces(() => localStorage), writeTheme: theme.writeTheme });
  return drawDeep;
};

// 保存一覧と受け取り。作り物は控えだけ。合言葉の口は、本物が今昔のサーバーへ頼む（返すのは検査）
const openList = ({ Fake, page, readWide, share, text, handoff, received, fetching, send, saved, theme }) => {
  const { deposit } = handoff.createHandoffApi({ timeoutMs: fetching.HANDOFF_CODE_TIMEOUT_MS });
  page.start({ saved: Fake.openSavedPlaces(() => saved.openSavedPlaces(() => localStorage)), received: received.createReceivedMemory(() => sessionStorage),
    sharePlaces: share.createSharePlaces({ pack: text.packPlaces, deposit, origin: location.origin, onIssueError: (error) => console.warn("合言葉を出せない:", error) }), track: send.track, readWide, writeTheme: theme.writeTheme });
};
const openTake = ({ Fake, page, text, handoff, received, fetching, send, saved, theme }) => page.start({
  saved: Fake.openSavedPlaces(() => saved.openSavedPlaces(() => localStorage)), received: received.createReceivedMemory(() => sessionStorage),
  handoff: handoff.createHandoffApi({ timeoutMs: fetching.HANDOFF_CODE_TIMEOUT_MS }), unpackPlaces: text.unpackPlaces, track: send.track, writeTheme: theme.writeTheme,
});

const TABLE = readFileSync(new URL("../../../public/data/landform.json", import.meta.url), "utf8");
const createEntry = (open, parts, result = "") => [
  ...Object.entries(parts).map(([name, path]) => `import * as ${name} from "${path}";`),
  `const table = ${TABLE};`,
  `${result}(${open})({ table, ${Object.keys(parts).join(", ")} });`,
  'document.documentElement.dataset.started = "";',   // 最後まで動いた印
].join("\n");
const SHARED = { Fake: "/entries/fake-repositories.js", send: "/infra/measure/measure-send.js", memory: "/infra/place/place-memory.js", cache: "/infra/tab-cache.js", saved: "/infra/saved/saved-places.js", outside: "/infra/verify.js", theme: "/infra/theme-memory.js" };
const HANDOFF = { handoff: "/infra/saved/handoff-api.js", received: "/infra/saved/received-memory.js", text: "/infra/saved/places-text.js", fetching: "/infra/static-json.js" };
/** 本番の入口の住所 → 代わりに配る字。くわしく画面の入口は、広い幅の保存一覧画面が drawDeep を受け取る */
export const FAKE_ENTRIES = {
  "/entries/index-entry.js": createEntry(openMap, { wiring: "/pages/map-wiring.js", basemap: "/infra/basemap/gsi-basemap.js", placeName: "/infra/place/gsi-place-name.js", outside: "/infra/verify.js", ...SHARED }),
  "/entries/deep-entry.js": createEntry(openDeep, { wiring: "/pages/deep-wiring.js", deep: "/pages/deep.js", townView: "/components/town-view/town-view.js", land: "/infra/land.js", basemap: "/infra/basemap/gsi-basemap.js", placeName: "/infra/place/gsi-place-name.js", ...SHARED }, "export const drawDeep = "),
  "/entries/saved-entry.js": createEntry(openList, { page: "/pages/saved-page.js", readWide: "/pages/read-wide.js", share: "/application/saved/share-places.js", ...HANDOFF, ...SHARED }),
  "/entries/take-entry.js": createEntry(openTake, { page: "/pages/take.js", ...HANDOFF, ...SHARED }),
};
