// 外から読むリポジトリの作り物。検査が書いた土地（globalThis.fakeLand）を、本物の口と同じ形で返す。
//   持つのは、区分の番号、色、「無い」、取れなかったわけだけ。答えの文・見出し・割合は持たない。それを作る所は、本物が動く。
//   書いていない所を頼まれたら、「無い」にせず、わけを言って落とす。画面は例外を受け止めて「読めない」と描くので、投げた物は全部、走者が必ず見る控えへも出す。
import { createAnswer } from "../../../public/domain/answer.js";
import { ERROR_CODE } from "../../../public/domain/error-code.js";
import { UNKNOWN_COLOR, classifyPixel, createLandCoverMap } from "../../../public/domain/land/land-cover.js";
import { createLandformTable, findLandform } from "../../../public/domain/land/landform.js";
import { selectAddressCandidates } from "../../../public/domain/place/address-candidates.js";
import { containsPoint, createBounds } from "../../../public/domain/point/bounds.js";
import { findAt, add, takeOut, putBack, merge } from "../../../public/domain/saved/saved-places.js";
import { latitude, longitude, position, tilesWithin } from "../../../public/domain/point/geo.js";

const TILES = "https://cyberjapandata.gsi.go.jp/xyz", SIZE = 256;
const READ = { status: 200 };   // 読めたときに、本物が添える記録
const ZOOM = { detailed: 16, artificial: 16, coarse: 13 };

const stop = (message) => { throw new Error(message); };
// 走者の控え（印の付いた console）と、画面のエラーの両方へ。片方が聞かれていなくても残る
const tell = (message) => {
  const error = new Error(`作り物: ${message}`);
  console.error(error.message);
  globalThis.reportError?.(error);
  return error;
};
// いつ、どう届くか。決めるのは検査の側で、頼まれるたびに askDelivery へ聞く。検査が何も言わなければ、すぐ届く。
//   返りは { isHeld（放すまで返さない）, error（この 1 回は読めない）, tableError（地形の区分の表を読めない）, holdAfter・breakAfter（範囲の絵の、何枚目から）, isReversed }
// flying は、頼まれて、まだ返していない数。同じ頼みが重なったら、本物は 1 回にまとめるので、届き方も 1 回だけ聞いて分け合う
const replies = globalThis.fakeReplies = { flying: 0 }, asking = new Map();
const askDelivery = async (name, text) => await globalThis.askDelivery?.(name, text) ?? {};
const waitRelease = (name, text) => globalThis.waitRelease(name, text);
const deliver = (source, methods) => Object.fromEntries(Object.entries(methods).map(([method, read]) => [method, async (...given) => {
  const name = `${source}.${method}`, text = JSON.stringify(given), key = `${name} ${text}`, shared = asking.get(key) ?? { plan: askDelivery(name, text), count: 0 };
  asking.set(key, shared); shared.count++; replies.flying++;
  try {
    const plan = await shared.plan;
    if (plan.isHeld) await waitRelease(name, text);
    return await read(plan, ...given);
  } catch (error) { throw tell(`${name}: ${error.message}`); } finally { replies.flying--; if (!--shared.count) asking.delete(key); }
}]));
const placesNow = () => globalThis.fakeLand?.places ?? stop("土地を渡していない");
const placeAt = (point) => placesNow().find(({ bounds }) => containsPoint(bounds, point)) ?? stop(`${point.lat},${point.lon} の土地を書いていない`);
const readField = (owner, name, where) => owner?.[name] ?? stop(`${where} の ${name} を書いていない`);

// 書き方は 5 つ。"absent"（無い）／ { error: わけの名 }（読めない。番号を画面に出す所だけ、status も書く）／ { empty: わけ }（在るが、区分が無い）／ { unknown: 番号か色 }（在るが、表に無い）／ ほか（読めた値）
//   書き間違いは、検査が土地を書いたときに落ちている
const rawOf = (given) => given?.unknown ?? given;
const answerOf = (given, toValue, { evidence, emptyEvidence = evidence, absentEvidence = null, ...fields }) => {
  if (given === "absent") return createAnswer({ ...fields, errorCode: ERROR_CODE.notFound, evidence: absentEvidence });
  if (given.error) return createAnswer({ ...fields, errorCode: given.error, evidence: { status: given.status ?? null } });
  if (given.empty) return createAnswer({ ...fields, reason: given.empty, evidence: emptyEvidence });
  return createAnswer({ ...fields, value: toValue(given) ?? stop(`知らない値: ${JSON.stringify(given)}`), evidence });
};
const tileOf = (point, zoom) => {
  const { x, y } = position(point, zoom), tileX = Math.floor(x), tileY = Math.floor(y);
  return { path: `${zoom}/${tileX}/${tileY}`, pixel: [tileX, tileY, Math.floor((x - tileX) * SIZE), Math.floor((y - tileY) * SIZE)] };
};
const boundsOf = ({ x, y }, zoom, width = 1) => createBounds({ lon: longitude(x, zoom), lat: latitude(y, zoom) }, { lon: longitude(x + width, zoom), lat: latitude(y + width, zoom) });

// 1 枚に掛かる土地と、重なる四角。1 枚の隅まで、どれかの土地に入っていなければ落とす
const placesIn = (tile, name) => {
  const { northWest: a, southEast: b } = tile, near = 1e-7;
  for (const lon of [a.lon + near, b.lon - near]) for (const lat of [a.lat - near, b.lat + near]) placeAt({ lon, lat });
  return placesNow().map((place) => {
    const from = { lon: Math.max(a.lon, place.bounds.northWest.lon), lat: Math.min(a.lat, place.bounds.northWest.lat) };
    const to = { lon: Math.min(b.lon, place.bounds.southEast.lon), lat: Math.max(b.lat, place.bounds.southEast.lat) };
    return { area: from.lon < to.lon && from.lat > to.lat ? createBounds(from, to) : null, place };
  }).filter(({ area }) => area).map(({ area, place }) => ({ area, given: readField(place, name, place.name) }));
};
// 1 枚の答え。1 枚は、丸ごと届くか、丸ごと無いか、丸ごと読めない。掛かる土地で割れたら、本物で起きない組なので落とす
const mapOf = (tile, name, fields, toMap) => {
  const parts = placesIn(tile, name), whole = parts.find(({ given }) => given === "absent" || given.error)?.given;
  if (whole && parts.some(({ given }) => JSON.stringify(given) !== JSON.stringify(whole))) stop(`1 枚の中で、${name} の「無い」か「読めない」が割れている`);
  return answerOf(whole ?? parts, () => ({ bounds: tile, ...toMap(parts.filter(({ given }) => !given.empty).map(({ area, given }) => ({ area, given: rawOf(given) }))) }), fields);
};
// 1 枚の中で、土地の四角が占める画素
const pixelsOf = (tile, area) => {
  const across = (lon) => Math.round((lon - tile.northWest.lon) / (tile.southEast.lon - tile.northWest.lon) * SIZE);
  const down = (lat) => Math.round((lat - tile.northWest.lat) / (tile.southEast.lat - tile.northWest.lat) * SIZE);
  return { left: across(area.northWest.lon), right: across(area.southEast.lon), top: down(area.northWest.lat), bottom: down(area.southEast.lat) };
};
const readTiles = async (name, plan, tiles, { signal, onMap }, fields, read) => {
  for (const [i, tile] of (plan.isReversed ? tiles.toReversed() : tiles).entries()) {
    if (i === plan.holdAfter) await waitRelease(name); else await null;
    if (signal?.aborted) break;
    const error = plan.error ?? (i >= plan.breakAfter ? plan.breakError : null);
    onMap(error ? answerOf({ error }, null, fields) : read(tile));
  }
  return { state: "ok", errorCode: null };
};
// 1 点の答え。この 1 回だけ読めないと決まっていれば、土地に書いた値は使わない
const orBroken = (plan, given) => { const error = plan.tableError ?? plan.error; return error ? { error } : given; };

/** @returns {import("../../../public/domain/land/land-repository.js").LandformRepository} */
export const createFakeLandforms = (table) => {
  const FIELD = { detailed: "landform", coarse: "coarseLandform", artificial: "artificialLandform" }, find = createLandformTable(table.codes), source = "landform";
  // 区分の表を読めないときも、面は届く。どの面も、番号だけになる
  const toMap = (isTableRead) => (parts) => ({ faces: parts.map(({ area: { northWest: a, southEast: b }, given }) => {
    const landform = isTableRead ? find(given) : null;
    return { landform, unknownCode: landform ? null : String(given),
      shape: { type: "Polygon", coordinates: [[[a.lon, a.lat], [b.lon, a.lat], [b.lon, b.lat], [a.lon, b.lat], [a.lon, a.lat]]] } };
  }) });
  const readMap = (tile, detail, plan) => mapOf(tile, FIELD[detail], { source }, toMap(!plan.tableError));
  // 読めた表は、本物が覚えている。あとから読めなくはならない
  let hasTable = false;
  const checkTable = (plan) => { if (plan.tableError && hasTable) stop("区分の表は、もう読めている。読めない形は、画面を開く前に書く"); hasTable ||= !plan.tableError; };
  const readAt = (plan, point, detail) => {
    const place = placeAt(point), given = readField(place, FIELD[detail], place.name), raw = rawOf(given), code = typeof raw === "number" ? String(raw) : null;
    return answerOf(orBroken(plan, code && !find(code) ? { empty: "unknownCode" } : given), find, { source, evidence: { tile: `${TILES}/fake-${FIELD[detail]}/${tileOf(point, ZOOM[detail]).path}.geojson`, zoom: ZOOM[detail], code } });
  };
  return deliver("landform", {
    findAt: async (plan, point, detail) => { checkTable(plan); return readAt(plan, point, detail); },
    findAlong: async (plan, points, detail) => { checkTable(plan); return points.map((point) => readAt(plan, point, detail)); },
    readOrigin: async (plan, { key }) => {
      const [, { why, risk }] = Object.entries(table.classes).find(([name]) => findLandform(name)?.key === key);
      return { why, risk };
    },
    readAround: async (plan, point) => {
      checkTable(plan);
      const { x, y } = position(point, 16), left = Math.floor(x) - 1, top = Math.floor(y) - 1, steps = [0, 1, 2];
      const maps = steps.flatMap((right) => steps.map((down) => (plan.error || right * 3 + down >= plan.breakAfter ? answerOf({ error: plan.error ?? plan.breakError }, null, { source }) : readMap(boundsOf({ x: left + right, y: top + down }, 16), "detailed", plan))));
      return { bounds: boundsOf({ x: left, y: top }, 16, 3), maps, here: maps[4] };
    },
    readWithin: async (plan, bounds, detail, options) => {
      checkTable(plan);
      if (plan.tableError) return { state: "unreachable", errorCode: plan.tableError };   // 1 枚も渡さない
      return readTiles("landform.readWithin", plan, tilesWithin(bounds, ZOOM[detail]).map((tile) => boundsOf(tile, ZOOM[detail])), options, { source }, (tile) => readMap(tile, detail, plan));
    },
  });
};

/** createCanvas は、絵を描く紙を作る関数。
 *  @returns {import("../../../public/domain/land/land-repository.js").LandCoverRepository} */
export const createFakeLandCovers = (createCanvas) => {
  const fields = { source: "landCover", asOf: "meiji" };
  const toLandCover = (color) => classifyPixel([...color, 255]);
  const toPicture = (tile) => (parts) => {
    const image = createCanvas(SIZE), pen = image.getContext("2d"), rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (const { area, given } of parts) {
      const { left, right, top, bottom } = pixelsOf(tile, area);
      pen.fillStyle = `rgb(${given})`; pen.fillRect(left, top, right - left, bottom - top);
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) rgba.set([...given, 255], (y * SIZE + x) * 4);
    }
    return { image, map: createLandCoverMap(rgba, SIZE) };
  };
  return deliver("landCover", {
    findAt: async (plan, point) => {
      const place = placeAt(point), given = readField(place, "landCover", place.name), { path, pixel } = tileOf(point, 16), tile = `${TILES}/fake-landCover/${path}.png`;
      const color = rawOf(given), isUnknown = Array.isArray(color) && toLandCover(color) === UNKNOWN_COLOR;
      return answerOf(orBroken(plan, isUnknown ? { empty: "unknownColor" } : given), toLandCover, { ...fields, evidence: { tile, pixel }, absentEvidence: { tile } });
    },
    readWithin: (plan, bounds, options) => readTiles("landCover.readWithin", plan, tilesWithin(bounds, 16).map((tile) => boundsOf(tile, 16)), options, fields, (tile) => mapOf(tile, "landCover", fields, toPicture(tile))),
  });
};

/**
 * 写真の絵の口。絵は、作り物の置き場から届く。どこにでも在る。届かない・遅れるは、検査が replies の failPicture・holdPicture で書く。
 * @returns {import("../../../public/domain/past/photo-history.js").PhotoImages}
 */
export const createFakePhotoImages = () => ({ of: (key) => ({ zoom: 16, urlAt: (z, x, y) => `${TILES}/fake-photo-${key}/${z}/${x}/${y}.png` }) });

/** @returns {import("../../../public/domain/past/photo-history.js").PhotoRepository} */
export const createFakePhotos = () => deliver("photos", {
  findAt: async (plan, point, eraKey) => {
    const place = placeAt(point), given = readField(readField(place, "photos", place.name), eraKey, `${place.name}の写真`);
    return answerOf(orBroken(plan, given), (value) => (value === "ok" ? true : null), { source: "photos", evidence: { tile: `${TILES}/fake-photo-${eraKey}/${tileOf(point, 16).path}.png`, zoom: 16 } });
  },
});

const readHeight = (plan, point) => {
  const place = placeAt(point), given = readField(place, "elevation", place.name), { path, pixel } = tileOf(point, 15);
  return answerOf(orBroken(plan, given), (height) => (Number.isFinite(height) ? height : null), { source: "elevation", evidence: { tile: `${TILES}/fake-elevation/${path}.txt`, pixel, raw: String(given), meshMeters: 5 }, emptyEvidence: null });
};

/**
 * 標高。土地には、高さ（m）を書く。範囲で読む 1 枚は広いので、土地も、その隅まで続ける。
 * @returns {import("../../../public/domain/land/land-repository.js").ElevationRepository}
 */
export const createFakeElevation = () => deliver("elevation", {
  findAt: async (plan, point) => readHeight(plan, point),
  findAlong: async (plan, points) => points.map((point) => readHeight(plan, point)),
  readWithin: (plan, bounds, options) => {
    const zoom = Math.min(options.zoom, 14), fields = { source: "elevation" };
    return readTiles("elevation.readWithin", plan, tilesWithin(bounds, zoom).map((tile) => boundsOf(tile, zoom)), options, fields, (tile) => mapOf(tile, "elevation", fields, (parts) => {
      const heights = new Float32Array(SIZE * SIZE).fill(NaN);
      for (const { area, given } of parts) { const { left, right, top, bottom } = pixelsOf(tile, area); for (let y = top; y < bottom; y++) heights.fill(given, y * SIZE + left, y * SIZE + right); }
      return { heights };
    }));
  },
});

/**
 * 地盤と、揺れの見込み。土地には、口が返す形のまま書く（soil と forecast）。
 * @returns {import("../../../public/domain/land/ground.js").GroundRepository}
 */
export const createFakeGround = () => {
  const read = (name) => async (plan, point) => { const place = placeAt(point); return answerOf(orBroken(plan, readField(place, name, place.name)), (value) => value, { source: name, evidence: READ, absentEvidence: { status: 404 } }); };
  return deliver("ground", { findSoilAt: read("soil"), findForecastAt: read("forecast") });
};

/**
 * 街の建物。1 枚（縮尺 16）のまん中に、1 辺 60m の建物が 1 つ在る。土地に書いていなければ、どこにも無い。
 * @returns {import("../../../public/domain/town/town.js").TownRepository}
 */
export const createFakeTown = () => {
  const source = "town", sources = [{ name: "偽物町の資料", provider: "偽物省", year: 2001, pageUrl: "https://town.example/" }], HALF = 60 / 490 / 2;
  const give = (plan, given = "absent", toValue) => answerOf(orBroken(plan, given), toValue, { source, evidence: null });
  return deliver(source, {
    findAt: async (plan, point) => give(plan, placeAt(point).town, () => sources),
    readWithin: (plan, bounds, options) => readTiles("town.readWithin", plan, tilesWithin(bounds, 16), options, { source }, ({ x, y }) => {
      const at = (right, down) => ({ lon: longitude(x + .5 + right * HALF, 16), lat: latitude(y + .5 + down * HALF, 16) });
      return give({}, placeAt(at(0, 0)).town, (height) => ({ bounds: boundsOf({ x, y }, 16), buildings: [{ height, rings: [[at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]] }], sources }));
    }),
  });
};

/**
 * 碑と散歩道。場所は受け取らない。
 * @returns {import("../../../public/domain/nearby/nearby.js").MonumentRepository | import("../../../public/domain/nearby/nearby.js").WalkRepository}
 */
// 取り込んだ日。配っている控えの日とは、わざと違える
const AS_OF = { monuments: "2001-02-03" };
export const createFakeList = (name) => deliver(name, { readAll: async (plan) => {
  const answer = answerOf(orBroken(plan, readField(globalThis.fakeLand, name, "検査")), (value) => value, { source: name, evidence: READ });
  return answer.state === "ok" ? { ...answer, asOf: AS_OF[name] ?? null } : answer;
} });

/** @returns {import("../../../public/domain/place/address-candidates.js").AddressRepository} */
export const createFakeAddresses = () => deliver("addresses", {
  searchAddress: async (plan, query) => {
    const given = readField(readField(globalThis.fakeLand, "addresses", "検査"), query, "住所検索");
    return answerOf(orBroken(plan, given.length === 0 ? { empty: "noMatch" } : given), (places) => selectAddressCandidates(places, query), { source: "addressSearch" });
  },
});

/**
 * 保存した場所の控え。本物（端末の置き場を結んだ物）と同じ口。中身はこのページの中だけに在り、開き直すと、はじめの places に戻る。
 *   書く順番を待つのは、止めた返事で表す。待っているあいだも、ほかのタブは変えられる。順番が来たら、そのときの中身に当てる
 */
export const createFakeSavedPlaces = (places) => {
  let text = JSON.stringify(places);   // 字で持つ。渡した並びをあとから書き替えても、中身は替わらない
  const listeners = [], read = () => JSON.parse(text);
  const write = (changeList) => {
    const before = read(), list = changeList(before);
    if (list !== before) text = JSON.stringify(list);
    return { ok: true, list };
  };
  return {
    canUse: true,
    load: () => ({ ok: true, canWrite: true, list: read(), unreadableRows: [] }),
    // 重なった頼みも、1 回にまとめない。どれも、別の書き込み
    change: async (changeList) => {
      replies.flying++;
      try {
        const plan = await askDelivery("savedPlaces", "");
        if (plan.isHeld) await waitRelease("savedPlaces");
        return plan.error ? { ok: false, list: [] } : write(changeList);
      } finally { replies.flying--; }
    },
    watch: (onChange) => { listeners.push(onChange); },
    findAt, add, takeOut, putBack, merge,
    /** ほかのタブが変えた。isTold が false なら、知らせがまだ届いていない形。 */
    changeFromOtherTab: (changeList, { isTold = true } = {}) => { write(changeList); if (isTold) for (const tell of listeners) tell(); },
  };
};

/** 画面へ渡す控え。検査が中身（savedPlaces）を書いたときだけ、作り物。書かなければ、本物を開く。 */
export const openSavedPlaces = (openReal) => {
  const given = globalThis.fakeLand.savedPlaces;
  return given ? globalThis.fakeSavedPlaces = createFakeSavedPlaces(given) : openReal();
};
