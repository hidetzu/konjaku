// くわしく画面の「明治期の一帯」は、タイルを 1 枚も見ていないとき、「色が付いていません」と言わない。
//   前の verify.js と新しい deep.js が混ざると、何も頼まずに 0 枚の答えが返る。
// 土地の境目は、まわりのタイルを読めないとき、「見えない」と数えない。
// 読み取りの記録は、写真だけが読めないときも、読めなかった物が在ると言う。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { measureLandCover } from "../../public/domain/land/land-cover.js";
import { QUICK_RETRY, loadScript } from "./lib.mjs";

// どう触っても落ちない物。入れた値は覚える
// 写真の絵の口。ここでは絵を見ないので、住所は何でもよい
const PHOTO_IMAGES = { of: (key) => ({ zoom: 16, urlAt: (z, x, y) => `https://example.test/${key}/${z}/${x}/${y}.png` }) };
const createStub = () => {
  const kept = {};
  return new Proxy(function () {}, {
    get: (_, key) => key in kept ? kept[key] : key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]()
      : key === "then" ? undefined : (kept[key] = createStub()),
    set: (_, key, value) => { kept[key] = value; return true; },
    apply: () => createStub(),
  });
};

const POINT = { lon: 139.7967, lat: 35.6553 };

// くわしく画面を、偽の器で描く。返すのは、器の中身。replies は資料を読む口の返事で、渡さない物は、どれも読めない
const openDeep = ({ replies = {}, landform, answerBorder, track = () => {} } = {}) => {
  const refuse = async () => { throw new Error("読めない"); };
  const elements = {}, counts = [], header = Object.assign(createStub(), { setSavedCount: (...given) => { counts.push(given); } }), $ = (selector) => selector === "#hazard" ? null : (elements[selector] ??= createStub());
  const page = loadScript(["domain/point/point.js", "domain/point/displacement.js", "domain/point/bounds.js", "text/words.js", "domain/point/geo.js", "text/answer.js", "application/land/answer-point.js", "map/map-range.js", "pages/deep/around.js", "pages/deep/near.js", "pages/deep/ground.js", "pages/deep/photos.js", "pages/deep/why.js", "pages/deep.js"], { navigator: {},
    URL, URLSearchParams, location: { href: "http://localhost/deep", search: "" }, document: Object.assign(createStub(), { getElementById: (id) => id === "doc" ? { ownerDocument: {}, clientWidth: 0, querySelector: $ } : createStub(), querySelector: () => header }), sessionStorage: { getItem: () => null, setItem() {} }, localStorage: {}, console, customElements: createStub(), addEventListener() {}, getComputedStyle: () => ({ fontSize: "16px" }), matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} },
    KonjakuPlaceArg: { mapUrl: () => "./", readPlace: () => ({ state: "ok", point: POINT }) },
    KonjakuStatic: { fetchFile: refuse },
  });
  const unread = async () => ({ state: "unreachable", value: null, reason: null }), answerPoint = () => ({ landform: landform ?? unread(), landCover: unread() });
  const draw = page.KonjakuDeep.createDeepPage({ answerPoint, answerPhotoHistory: async () => ({ eras: [] }), answerLandArea: replies.readLandArea ?? refuse, answerBorder: answerBorder ?? refuse, answerLandProfile: refuse, findTownAt: refuse, findNearbyMonuments: async () => ({ monuments: await unread(), radius: 5000 }), findElevation: refuse, findSoilAt: refuse, findForecastAt: refuse, readPlaceMemory: () => null, namePlace: async () => {}, readLandCoverLegend: refuse, photoImages: PHOTO_IMAGES, readImage: async () => ({ state: "unreachable" }), readLandCovers: refuse, layBase: () => ({}) });
  page.KonjakuDeep.start({ drawDeep: (...given) => draw(...given).catch(() => {}), track, savedPlaces: { load: () => ({ ok: true, list: [] }), watch() {} } });
  return { elements, page, counts };
};
const until = async (isDone) => { for (let i = 0; i < 100 && !isDone(); i++) await new Promise((done) => setTimeout(done, 5)); await new Promise((done) => setTimeout(done, 5)); };

// 一帯を数えた答えを渡して、「明治期の一帯」に出す字を返す
const sayAround = async (tiles) => {
  let asked = 0;
  const { elements } = openDeep({ replies: { readLandArea: async () => { asked++; return { tiles, ...measureLandCover([], { width: 1, height: 1 }) }; } } });
  await until(() => asked);
  assert.equal(asked, 1, "一帯を数えていない（この検査が何も見ていない）");
  return elements["#aroundMiss"].textContent;
};

test("くわしく画面は、始めると、保存した件数を上の帯へ渡す", () => {
  assert.deepEqual(openDeep().counts, [[0, "保存した場所 0 件"]]);
});

test("一帯のタイルを 1 枚も見ていなければ、何も言わない。見て色が無ければ、そう言う", async () => {
  assert.equal(await sayAround({ ok: 0, absent: 0, unreachable: 0 }), "");
  assert.equal(await sayAround({ ok: 9, absent: 0, unreachable: 0 }), "この地図では、この場所に色が付いていません");
  assert.match(await sayAround({ ok: 0, absent: 9, unreachable: 0 }), /範囲の外です/);
  assert.match(await sayAround({ ok: 8, absent: 0, unreachable: 1 }), /うまく読み込めませんでした/);
  assert.equal(await sayAround({ ok: 0, absent: 0, unreachable: 9 }), "", "ここも読めていないので、ここの分だけを言う");
});

// 境目を探す計算は本物。足元の 1 枚は読めて、区分が 1 つだけ在る。まわりの 8 枚の返事を、status にする。返すのは、計測へ渡した名と、断りを出したか
const judgeBorder = async (status) => {
  const table = JSON.parse(readFileSync(new URL("../../public/data/landform.json", import.meta.url), "utf8")), [[code]] = Object.entries(table.codes);
  const natural = { key: "mountainSlope", displayKey: "mountainSlope" }, landform = { state: "ok", value: { natural, artificial: null, isCoarse: false, origins: {} } };
  const everywhere = { features: [{ properties: { code }, geometry: { type: "Polygon", coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] } }] };
  let first = null;
  const { Konjaku, KonjakuAnswerPoint } = loadScript(["infra/verify.js", "application/land/answer-point.js"], { ...QUICK_RETRY, AbortSignal, fetch: async (url) => {
    if (url === "./data/landform.json") return { ok: true, status: 200, json: async () => table };
    first ??= url;
    const answered = url === first ? 200 : status;
    return { ok: answered === 200, status: answered, json: async () => everywhere };
  } });
  const counted = [];
  const { elements, page } = openDeep({ landform, answerBorder: KonjakuAnswerPoint.createAnswerBorder(Konjaku.landforms), track: (type, metadata) => { if (type === "border_judged") counted.push(metadata.border); } });
  await until(() => counted.length);
  return { counted, isSaid: elements["#borderNote"].textContent === page.KonjakuAnswer.BORDER.failed };
};

test("まわりのタイルを読めなければ、境目は「読めなかった」と数えて、そう言う。読めて境目が無ければ「見えない」と数えて、黙る", async () => {
  assert.deepEqual(await judgeBorder(500), { counted: ["読めなかった"], isSaid: true });
  assert.deepEqual(await judgeBorder(200), { counted: ["見えない"], isSaid: false });
});

// 写真のほかは、どれも読めたことにする。返すのは、畳んだ「読み取りの記録」の見出しに出す断り
const sayUnreadIn = async (stateOf) => {
  const natural = { key: "mountainSlope", displayKey: "mountainSlope" }, absent = { state: "absent", value: null, reason: null };
  const landform = { state: "ok", value: { natural, artificial: null, isCoarse: false, origins: {} } };
  const eras = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"].map((key) => ({ key, answer: { state: stateOf(key), value: null, reason: null } }));
  const { page } = openDeep(), elements = {};
  // ここで見ない資料を答える関数は、何を聞いても落ちない物でよい
  const parts = Object.assign(createStub(), { answerPoint: () => ({ landform, landCover: absent }), findElevation: async () => absent, answerPhotoHistory: async () => ({ eras }),
    answerBorder: async () => { throw new Error("読めない"); }, answerLandProfile: async () => { throw new Error("読めない"); }, photoImages: PHOTO_IMAGES, readImage: async () => ({ state: "unreachable" }), readLandCovers: async () => ({ tiles: {} }), layBase: () => ({}) });
  page.KonjakuDeep.createDeepPage(parts)({ ownerDocument: {}, clientWidth: 0, querySelector: (selector) => (elements[selector] ??= createStub()) }, { state: "ok", point: POINT });
  await until(() => elements["#readSec"].hidden === false);
  assert.equal(elements["#readSec"].hidden, false, "読み取りの記録が出ていない（この検査が何も見ていない）");
  return elements["#readMiss"].textContent;
};

test("写真だけが読めないときも、読めなかった物が在ると言う。写真がどれも無いだけなら、言わない", async () => {
  assert.equal(await sayUnreadIn((key) => (key === "1974" ? "unreachable" : "absent")), "うまく読み込めなかったものがあります");
  assert.equal(await sayUnreadIn(() => "unreachable"), "うまく読み込めなかったものがあります");
  assert.equal(await sayUnreadIn(() => "absent"), "");
});
