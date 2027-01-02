// 国土地理院の地形分類を読む、ただ 1 か所。住所、拡大率、タイルと区分の表の使い回しは、ここだけが持つ。
//   「ベクトルタイル提供実験」なので、予告なく止まりうる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiLandform

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuBounds from "../../domain/point/bounds.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import * as KonjakuLandform from "../../domain/land/landform.js";

const { createAnswer } = KonjakuAnswerType, { createLandformTable, findLandform } = KonjakuLandform;
const { position: positionOf, longitude: lonAt, latitude: latAt, tilesWithin, isInsidePolygon: isInside } = KonjakuGeo;

const TILES = "https://maps.gsi.go.jp/xyz";
// 詳しい地図（z14〜16）は主な平野だけ。広い地図（z5〜13）は全国
const NATURAL = "experimental_landformclassification1", ARTIFICIAL = "experimental_landformclassification2";
const DETAILED_ZOOM = 16, COARSE_ZOOM = 13;
const MAPS = {
  detailed: { layer: NATURAL, zoom: DETAILED_ZOOM },
  coarse: { layer: NATURAL, zoom: COARSE_ZOOM },
  artificial: { layer: ARTIFICIAL, zoom: DETAILED_ZOOM },
};

// 200 でも、面の並びが無いか、面でない物が 1 つでも混じれば、地図として読めていない。並びが空なら、地図は在って、面が無い
//   面の形が null なのは、決まりどおりの書き方（RFC 7946 の 3.2）
const isMap = (json) => Array.isArray(json?.features) && json.features.every((feature) => feature && typeof feature === "object" && !Array.isArray(feature));

// 「無い」と読んでよいのは 404 だけ。403 は、見せてもらえなかっただけ
const isNotFound = ({ status }) => status === 404;
const toFeatures = (json) => {
  if (!isMap(json)) throw new TypeError("not a feature collection");
  return json.features;
};
// 番号と区分名の対が無ければ createLandformTable が、区分の説明が無ければ Object.entries が投げる
const toTable = ({ codes, classes }) => ({ findLandform: createLandformTable(codes), classes: Object.entries(classes) });

/**
 * 画面に 1 つだけ作る。2 つ作ると、同じタイルを 2 回読む。
 * readOutside は外から読む口。同じ住所は 1 回だけ読み、読めなかったことは覚えない。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/land/land-repository.js").LandformRepository}
 */
const createGsiLandform = ({ readOutside }) => {
  const readTile = (url) => readOutside(url, { source: "landform", parse: toFeatures, isNotFound });
  const urlOf = (layer, z, x, y) => `${TILES}/${layer}/${z}/${x}/${y}.geojson`;

  /** 区分の表（data/landform.json）。 */
  const readLandformTable = () => readOutside("./data/landform.json", { source: "landform", parse: toTable });

  const answer = (fields) => createAnswer({ source: "landform", ...fields });
  const answerPoint = (point, { url, zoom, tile, table }) => {
    if (tile.state !== "ok") return answer({ errorCode: tile.errorCode, evidence: tile.state === "unreachable" ? tile.evidence : null });

    const face = tile.value.find(({ geometry }) => isInside(point, geometry));
    const code = String(face?.properties?.code ?? ""), evidence = { tile: url, zoom, code: code || null };
    const value = table.value.findLandform(code);
    return value ? answer({ value, evidence }) : answer({ reason: code ? "unknownCode" : "noClass", evidence });
  };

  // 読めなかった枚も、この 1 回のあいだは覚えておく。点ごとに頼むと、断られた相手へ、点の数だけ頼み直す
  const findAlong = async (points, detail) => {
    const table = await readLandformTable();
    if (table.state !== "ok") return points.map(() => answer({ errorCode: table.errorCode, evidence: table.evidence }));
    const { layer, zoom } = MAPS[detail], tiles = new Map();
    const places = points.map((point) => { const { x, y } = positionOf(point, zoom); return { point, url: urlOf(layer, zoom, Math.floor(x), Math.floor(y)) }; });
    for (const { url } of places) if (!tiles.has(url)) tiles.set(url, await readTile(url));   // 1 枚ずつ頼む
    return places.map(({ point, url }) => answerPoint(point, { url, zoom, tile: tiles.get(url), table }));
  };
  const findAt = async (point, detail) => (await findAlong([point], detail))[0];

  const readOrigin = async ({ key }) => {
    const { value: table } = await readLandformTable();
    const [, { why, risk }] = table.classes.find(([name]) => findLandform(name)?.key === key);
    return { why, risk };
  };

  // タイルの番号の範囲（from 以上、to 未満）
  const boundsOf = (zoom, fromX, fromY, toX, toY) =>
    KonjakuBounds.createBounds({ lon: lonAt(fromX, zoom), lat: latAt(fromY, zoom) }, { lon: lonAt(toX, zoom), lat: latAt(toY, zoom) });

  // 1 枚の返事を、約束した答えの形にする。表を読めていないときは、どの面も区分が null
  const toMap = (table, zoom, { x, y, tile }) => tile.state !== "ok" ? tile : createAnswer({
    source: "landform",
    value: {
      bounds: boundsOf(zoom, x, y, x + 1, y + 1),
      faces: tile.value.filter((feature) => feature.geometry && String(feature.properties?.code ?? "")).map(({ properties, geometry }) => {
        const code = String(properties.code), landform = table.value?.findLandform(code) ?? null;
        return { landform, unknownCode: landform ? null : code, shape: geometry };
      }),
    },
  });

  const readAround = async (point) => {
    const { layer, zoom } = MAPS.detailed, position = positionOf(point, zoom);
    const centerX = Math.floor(position.x), centerY = Math.floor(position.y), tiles = [];
    // 1 枚ずつ頼む。面の並びも、この順で決まる
    for (const x of [centerX - 1, centerX, centerX + 1]) for (const y of [centerY - 1, centerY, centerY + 1])
      tiles.push({ x, y, tile: await readTile(urlOf(layer, zoom, x, y)) });
    const table = await readLandformTable(), maps = tiles.map((tile) => toMap(table, zoom, tile));
    return { bounds: boundsOf(zoom, centerX - 1, centerY - 1, centerX + 2, centerY + 2), maps, here: maps[4] };
  };

  const readWithin = async (bounds, detail, { signal, onMap }) => {
    const table = await readLandformTable();
    if (table.state !== "ok") return { state: table.state, errorCode: table.errorCode };
    const { layer, zoom } = MAPS[detail];
    // 1 枚ずつ頼み、届いた順に渡す。重なる面は、この順で上に来る
    for (const { x, y } of tilesWithin(bounds, zoom)) {
      if (signal?.aborted) break;
      const tile = await readTile(urlOf(layer, zoom, x, y));
      if (!signal?.aborted) onMap(toMap(table, zoom, { x, y, tile }));
    }
    return { state: "ok", errorCode: null };
  };

  return { findAt, findAlong, readOrigin, readAround, readWithin };
};

export { createGsiLandform };
globalThis.KonjakuGsiLandform = { createGsiLandform };   // まだ globalThis から引いている側（画面の検査）のための橋
