// 国土地理院の住所検索に聞く、ただ 1 か所。住所（URL）も、ここだけが持つ。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuGsiAddressSearch

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuAddressCandidates from "../../domain/place/address-candidates.js";
import * as KonjakuPoint from "../../domain/point/point.js";

const { createAnswer } = KonjakuAnswerType, { selectAddressCandidates } = KonjakuAddressCandidates, { createPoint } = KonjakuPoint;

const API = "https://msearch.gsi.go.jp/address-search/AddressSearch?q=";
// 返事の dataSource。凡例は公開されていないので、返った中身を見て付けた。無い物は住所
const TYPES = { 1: "transport", 3: "facility", 4: "nature", 5: "block" };

const toPlace = (feature) => {
  const { title, dataSource, addressCode } = feature?.properties ?? {}, [lon, lat] = feature?.geometry?.coordinates ?? [];
  return { title: title ?? "", type: dataSource ? TYPES[dataSource] ?? "other" : "address", cityCode: addressCode || "", point: createPoint({ lon, lat }) };
};

// 位置のおかしい物は出さない。1 件も残らなければ、「見つからない」ではなく、返事を読めていない
const toPlaces = (reply) => {
  if (!Array.isArray(reply)) throw new TypeError("not a list");
  const places = reply.map(toPlace).filter(({ point }) => point);
  if (reply.length && !places.length) throw new TypeError("no position");
  return places;
};

/**
 * readOutside は外から読む口。読めた返事は覚えるので、同じ字をもう一度探しても、頼むのははじめの 1 回だけ。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/place/address-candidates.js").AddressRepository}
 */
const createGsiAddressSearch = ({ readOutside }) => {
  const searchAddress = async (query) => {
    const source = "addressSearch", found = await readOutside(API + encodeURIComponent(query), { source, parse: toPlaces });
    if (found.state !== "ok") return found;
    return createAnswer({ source, ...(found.value.length ? { value: selectAddressCandidates(found.value, query) } : { reason: "noMatch" }) });
  };

  return { searchAddress };
};

export { createGsiAddressSearch };
globalThis.KonjakuGsiAddressSearch = { createGsiAddressSearch };   // まだ globalThis から引いている側（検査）のための橋
