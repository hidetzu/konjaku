// 国土地理院の地形分類を読む、ただ 1 か所。住所、拡大率、タイルと区分の表の使い回しは、ここだけが持つ。
//   「ベクトルタイル提供実験」なので、予告なく止まりうる。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuGsiLandform

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuBounds from "../../domain/bounds.js";
import * as KonjakuGeo from "../../domain/geo.js";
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

// 同じ住所は 1 回だけ読む。読めなかったことは覚えない
const readOnce = (read) => {
  const results = new Map();
  return (url) => {
    if (!results.has(url)) results.set(url, read(url).then((result) => {
      if (result.state === "unreachable") results.delete(url);
      return result;
    }));
    return results.get(url);
  };
};

/**
 * 画面に 1 つだけ作る。2 つ作ると、同じタイルを 2 回読む。
 * readStatic は自分のサイトの物を読む口（static-json.js）。
 * @returns {import("../../domain/land/land-repository.js").LandformRepository}
 */
const createGsiLandform = ({ readStatic, fetch, timeoutMs }) => {
  const readTable = readOnce(async (url) => {
    const result = await readStatic(url);
    return result.state === "ok" ? { ...result, findLandform: createLandformTable(result.data.codes) } : result;
  });
  const readTile = readOnce(async (url) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      // 「無い」と読んでよいのは 404 だけ。403 は、見せてもらえなかっただけ
      if (response.status === 404) return { state: "absent", json: null };
      if (!response.ok) return { state: "unreachable", json: null };
      const json = await response.json();
      return isMap(json) ? { state: "ok", json } : { state: "unreachable", json: null };
    } catch {
      return { state: "unreachable", json: null };
    }
  });
  const urlOf = (layer, z, x, y) => `${TILES}/${layer}/${z}/${x}/${y}.geojson`;

  /** 区分の表（data/landform.json）。 */
  const readLandformTable = () => readTable("./data/landform.json");

  const findAt = async (point, detail) => {
    const answer = (fields) => createAnswer({ source: "landform", ...fields });
    const table = await readLandformTable();
    if (table.state !== "ok") return answer({ state: "unreachable", reason: "tableUnread" });
    const { layer, zoom } = MAPS[detail], { x, y } = positionOf(point, zoom);
    const url = urlOf(layer, zoom, Math.floor(x), Math.floor(y)), tile = await readTile(url);
    if (tile.state !== "ok") return answer({ state: tile.state, reason: tile.state === "unreachable" ? "tileUnread" : null });

    const face = tile.json.features.find(({ geometry }) => isInside(point, geometry));
    const code = String(face?.properties?.code ?? ""), evidence = { tile: url, zoom, code: code || null };
    const value = table.findLandform(code);
    return value ? answer({ state: "ok", value, evidence }) : answer({ state: "empty", reason: code ? "unknownCode" : "noClass", evidence });
  };

  const readOrigin = async ({ key }) => {
    const { data } = await readLandformTable();
    const [, { why, risk }] = Object.entries(data.classes).find(([name]) => findLandform(name)?.key === key);
    return { why, risk };
  };

  // タイルの番号の範囲（from 以上、to 未満）
  const boundsOf = (zoom, fromX, fromY, toX, toY) =>
    KonjakuBounds.createBounds({ lon: lonAt(fromX, zoom), lat: latAt(fromY, zoom) }, { lon: lonAt(toX, zoom), lat: latAt(toY, zoom) });

  // 1 枚の返事を、約束した答えの形にする。表を読めていないときは、どの面も区分が null
  const toMap = ({ findLandform = () => null }, zoom, { x, y, state, json }) => createAnswer({
    state, source: "landform", reason: state === "unreachable" ? "tileUnread" : null,
    value: state !== "ok" ? null : {
      bounds: boundsOf(zoom, x, y, x + 1, y + 1),
      faces: json.features.filter((feature) => feature.geometry && String(feature.properties?.code ?? "")).map(({ properties, geometry }) => {
        const code = String(properties.code), landform = findLandform(code);
        return { landform, unknownCode: landform ? null : code, shape: geometry };
      }),
    },
  });

  const readAround = async (point) => {
    const { layer, zoom } = MAPS.detailed, position = positionOf(point, zoom);
    const centerX = Math.floor(position.x), centerY = Math.floor(position.y), tiles = [];
    // 1 枚ずつ頼む。面の並びも、この順で決まる
    for (const x of [centerX - 1, centerX, centerX + 1]) for (const y of [centerY - 1, centerY, centerY + 1])
      tiles.push({ x, y, ...await readTile(urlOf(layer, zoom, x, y)) });
    const table = await readLandformTable(), maps = tiles.map((tile) => toMap(table, zoom, tile));
    return { bounds: boundsOf(zoom, centerX - 1, centerY - 1, centerX + 2, centerY + 2), maps, here: maps[4] };
  };

  const readWithin = async (bounds, detail, { signal, onMap }) => {
    const table = await readLandformTable();
    if (table.state !== "ok") return { state: "unreachable", reason: "tableUnread" };
    const { layer, zoom } = MAPS[detail];
    // 1 枚ずつ頼み、届いた順に渡す。重なる面は、この順で上に来る
    for (const { x, y } of tilesWithin(bounds, zoom)) {
      if (signal?.aborted) break;
      const tile = await readTile(urlOf(layer, zoom, x, y));
      if (!signal?.aborted) onMap(toMap(table, zoom, { x, y, ...tile }));
    }
    return { state: "ok", reason: null };
  };

  return { findAt, readOrigin, readAround, readWithin };
};

export { createGsiLandform };
globalThis.KonjakuGsiLandform = { createGsiLandform };   // まだ globalThis から引いている側（画面の検査）のための橋
