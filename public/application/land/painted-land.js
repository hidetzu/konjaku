// 地図に塗った土地の色を、区分ごとに量る。塗る面を読み、映っている所の区分の広さと、読めなかった所が在るかを返し、色の意味の行に並べる。
//   塗ることと、区分の名と、言い方は、画面が持つ。
//
// 環境: ブラウザと Node。import で読む

import { landCoverAt, measureLandCover } from "../../domain/land/land-cover.js";
import { findLandformColor } from "../../domain/land/landform.js";
import { select } from "../../domain/land/legend.js";
import { findNearestWater } from "../../domain/land/nearest-water.js";
import { directionBetween } from "../../domain/point/displacement.js";
import * as KonjakuGeo from "../../domain/point/geo.js";
import { toCssColor } from "../place/map-screen.js";
import { createNearestWater } from "./answer-point.js";

const TILE = 256;

/**
 * @typedef {{ key: string, color: string, geometry: object }} LandShape  塗る 1 面
 * @typedef {{ key: string, color: string, area: number }} PaintedArea  映っている区分。area は広さを比べるためだけの数で、画面には出さない
 * @typedef {"part" | "all" | null} Unread  塗っている資料で、映る範囲に読めなかった所が在るか
 * @typedef {{ areas: PaintedArea[], unread: Unread }} PaintedLand
 * @typedef {import("../../map/konjaku-map.js").ColorsArrive} ColorsArrive
 */

const toUnread = (isUnread, hasAny) => (!isUnread ? null : hasAny ? "part" : "all");
// 世界の端をまたぐ所では、1 枚も読まない。無いとも読めないとも言わない
const hasNoReply = ({ loaded, absent, failed }) => !loaded && !absent && !failed;

/** 自然の地形の面を読む口と、読んだ面を量る口。人工の地形は塗らない。上に重なっていて、豊洲では画面の全部がその色になり、「ここは旧水部」と言う答えと食い違う。
 *  @param {import("../../domain/land/land-repository.js").LandformRepository["readWithin"]} readLandforms */
const createPaintedLandforms = (readLandforms) => {
  let isTableRead = false;   // 区分の表を読めたか。読めなければ、1 枚も塗れない
  // 区分の無い面は塗らない
  const toShapes = (answer) => (answer.state !== "ok" ? answer : { ...answer, value: { bounds: answer.value.bounds,
    shapes: answer.value.faces.filter(({ landform }) => landform).map(({ landform: { key }, shape }) => ({ key, color: findLandformColor(key), geometry: shape })) } });
  return {
    /** 1 枚ずつ、{ bounds, shapes } を値に持つ答えで渡す。 */
    async readWithin(bounds, { signal, onMap }) {
      let hasShape = false;
      const read = (detail) => readLandforms(bounds, detail, { signal, onMap: (answer) => {
        const picture = toShapes(answer);
        hasShape ||= !!picture.value?.shapes.length;
        onMap(picture);
      } });
      const result = await read("detailed");
      if (signal.aborted) return result;   // 止めた読みの返りは、地図の部品が捨てる
      isTableRead = result.state === "ok";
      // 細かい地図に 1 面も無ければ、広い地図で塗る。塗らないと、答えは区分を言うのに、地図が白いままになる
      return isTableRead && !hasShape ? read("coarse") : result;
    },
    /** 塗った面を量る。1 枚も読んでいなければ null。 @param {ColorsArrive} arrival  pictures の map は LandShape の並び @returns {PaintedLand & { shapes: LandShape[] } | null} */
    measure(arrival) {
      if (!isTableRead || hasNoReply(arrival)) return null;
      const shapes = arrival.pictures.flatMap(({ map }) => map), areas = new Map();
      for (const { key, color, geometry } of shapes) areas.set(key, { key, color, area: (areas.get(key)?.area ?? 0) + KonjakuGeo.relativeArea(geometry) });
      return { areas: [...areas.values()], unread: toUnread(arrival.failed, areas.size), shapes };
    },
  };
};

/**
 * 塗った明治期の画素を量る。1 枚も読んでいなければ null。
 * @param {ColorsArrive} arrival  pictures の map は、区分の地図
 * @returns {PaintedLand & { waterArea: object } | null}  waterArea は、読んだタイル。findOldWater に渡す
 */
const measurePaintedLandCovers = (arrival) => {
  if (hasNoReply(arrival)) return null;
  const { pictures, loaded, failed, left, top, width, height, zoom } = arrival, { shares, lines } = measureLandCover(pictures, { width, height });
  const [x0, y0, x1, y1] = [left, top, left + width, top + height].map((value) => Math.floor(value / TILE));
  return {
    areas: [...shares, ...lines].map(({ landCover: { key, color }, pixelCount }) => ({ key, color: toCssColor(color), area: pixelCount })), unread: toUnread(failed, loaded),
    waterArea: { zoom, x0, y0, x1, y1, tiles: new Map(pictures.map(({ map, x, y }) => [`${x},${y}`, map])), hasUnread: failed > 0 },
  };
};
/** 1 枚の中の、その画素の区分。区分でなければ、その印の字。 */
const landCoverKeyAt = (map, spot) => landCoverAt(map, spot).key;

/** 「ここ」に明治期の色が無いとき、いちばん近い昔の水面を、もう塗ったタイルの中だけで探す。言えないときと、もう見つけてあるときは null。
 *  @param {{ point: import("../../domain/point/point.js").Point, landCover?: object, nearestWater?: object | null }} found  板に出す答え */
const findOldWater = ({ point, landCover, nearestWater }, waterArea) => {
  if (!waterArea || nearestWater || landCover?.state !== "empty" || landCover.reason !== "noClass") return null;
  const { zoom } = waterArea, water = findNearestWater({ x: KonjakuGeo.x(point.lon, zoom) * TILE, y: KonjakuGeo.y(point.lat, zoom) * TILE }, waterArea);
  return water && createNearestWater({
    direction: directionBetween(point, { lon: KonjakuGeo.longitude(water.x / TILE, zoom), lat: KonjakuGeo.latitude(water.y / TILE, zoom) }),
    distance: water.px * KonjakuGeo.tileWidthM(point.lat, zoom) / TILE,
  });
};

/**
 * 色の意味の行。いまいる所の区分を先頭に、残りを広い順に limit 種まで選び、同じ色を 1 行にまとめる。同じ色の中の違いは、地図では見分けられない。
 * @param {PaintedArea[]} areas
 * @param {{ currentKey: string | null, limit?: number }} options
 * @returns {{ rows: { color: string, keys: string[] }[], restCount: number }}  restCount は、入らなかった区分の数
 */
const arrangeColorRows = (areas, { currentKey, limit }) => {
  const colorByKey = new Map(areas.map(({ key, color }) => [key, color])), { show, rest } = select(areas.map(({ key, area }) => [key, area]), currentKey, limit), keysByColor = new Map();
  for (const key of show) keysByColor.set(colorByKey.get(key), [...(keysByColor.get(colorByKey.get(key)) ?? []), key]);
  return { rows: [...keysByColor].map(([color, keys]) => ({ color, keys })), restCount: rest };
};

export { createPaintedLandforms, measurePaintedLandCovers, landCoverKeyAt, findOldWater, arrangeColorRows };
