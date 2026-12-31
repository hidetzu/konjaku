// 国土地理院に、その点の市区町村と町名を聞く、ただ 1 か所。住所（URL）も、ここだけが持つ。
//   読めなくても、頼み直さない。
//
// 環境: ブラウザと Node。import で読む

import * as KonjakuAnswerType from "../../domain/answer.js";

const { createAnswer } = KonjakuAnswerType;

const API = "https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress";
const CITY_TABLE = "./data/muni.json";   // 市区町村の番号から名を引く表
const NO_TOWN = "-";   // 町名が無いときに、返事に入っている字

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
// 海の上では、中身が空で返る
const toPlace = (body) => {
  const place = isRecord(body) ? body.results ?? {} : null;
  return isRecord(place) ? place : null;
};
const toCities = (body) => (isRecord(body?.muni) ? body.muni : null);

/**
 * readOutside は外から読む口。読めた返事は覚えるので、同じ点と表を頼むのは、はじめの 1 回だけ。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/place/place-name.js").PlaceNameRepository}
 */
const createGsiPlaceName = ({ readOutside }) => {
  const source = "placeName";

  const findAt = async ({ lon, lat }) => {
    const found = await readOutside(`${API}?lat=${lat}&lon=${lon}`, { source, parse: toPlace });
    if (found.state !== "ok") return found;
    const { lv01Nm, muniCd: cityCode } = found.value, town = typeof lv01Nm === "string" && lv01Nm !== NO_TOWN && lv01Nm || null;
    const table = cityCode ? await readOutside(CITY_TABLE, { source, parse: toCities }) : null;
    const municipality = table?.value?.[String(cityCode)] || null;
    if (municipality || town) return createAnswer({ source, value: { municipality, town }, errorCode: table?.errorCode ?? null });
    return table && table.state !== "ok" ? table : createAnswer({ source, reason: "noName" });
  };

  return { findAt };
};

export { createGsiPlaceName };
globalThis.KonjakuGsiPlaceName = { createGsiPlaceName };   // globalThis から引いている側（検査）のための橋
