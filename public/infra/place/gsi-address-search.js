// 国土地理院の住所検索に聞く、ただ 1 か所。住所（URL）も、ここだけが持つ。
//   1 回の検索で頼むのは 1 回。読めなければもう 1 回だけ頼む。時間切れのときは、待たせるだけなので頼み直さない。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuGsiAddressSearch

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuAddressCandidates from "../../domain/place/address-candidates.js";
import * as KonjakuPoint from "../../domain/point/point.js";

const { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode, { selectAddressCandidates } = KonjakuAddressCandidates, { createPoint } = KonjakuPoint;

const API = "https://msearch.gsi.go.jp/address-search/AddressSearch?q=";
// 返事の dataSource。凡例は公開されていないので、返った中身を見て付けた。無い物は住所
const TYPES = { 1: "transport", 3: "facility", 4: "nature", 5: "block" };

const toPlace = (feature) => {
  const { title, dataSource, addressCode } = feature?.properties ?? {}, [lon, lat] = feature?.geometry?.coordinates ?? [];
  return { title: title ?? "", type: dataSource ? TYPES[dataSource] ?? "other" : "address", cityCode: addressCode || "", point: createPoint({ lon, lat }) };
};

// 位置のおかしい物は、点が null のまま残す
const toPlaces = (reply) => {
  if (!Array.isArray(reply)) throw new TypeError("not a list");
  return reply.map(toPlace);
};

/**
 * readOutside は外から読む口。読めた返事は覚えるので、同じ字をもう一度探しても、頼むのははじめの 1 回だけ。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/place/address-candidates.js").AddressRepository}
 */
const createGsiAddressSearch = ({ readOutside }) => {
  const searchAddress = async (query) => {
    const request = () => readOutside(API + encodeURIComponent(query), { source: "addressSearch", parse: toPlaces });
    const answer = (fields) => createAnswer({ source: "addressSearch", ...fields });
    let found = await request();
    if (found.state !== "ok" && found.errorCode !== ERROR_CODE.timeout) found = await request();
    if (found.state !== "ok") return found;
    if (!found.value.length) return answer({ reason: "noMatch" });
    // 位置のおかしい物は出さない。1 件も残らなければ、「見つからない」ではなく、返事を読めていない
    const places = found.value.filter(({ point }) => point);
    return answer(places.length ? { value: selectAddressCandidates(places, query) } : { errorCode: ERROR_CODE.badResponse });
  };

  return { searchAddress };
};

export { createGsiAddressSearch };
globalThis.KonjakuGsiAddressSearch = { createGsiAddressSearch };   // まだ globalThis から引いている側（検査）のための橋
