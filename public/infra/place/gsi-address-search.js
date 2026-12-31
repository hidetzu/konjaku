// 国土地理院の住所検索に聞く、ただ 1 か所。住所（URL）も、ここだけが持つ。
//   1 回の検索で頼むのは 1 回。読めなければもう 1 回だけ頼む。時間切れのときは、待たせるだけなので頼み直さない。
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

/** @returns {import("../../domain/place/address-candidates.js").AddressRepository} */
const createGsiAddressSearch = ({ fetch = (...request) => globalThis.fetch(...request), timeoutMs }) => {
  // 無いまま頼むと、1 度も届かないのに「通信できません」になる
  if (!(timeoutMs > 0)) throw new TypeError("timeoutMs is required");

  /** 読めたら { list }、読めなければ { reason }。 */
  const request = async (query) => {
    try {
      const response = await fetch(API + encodeURIComponent(query), { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) return { reason: "serverError", evidence: { status: response.status } };
      const list = await response.json();
      return Array.isArray(list) ? { list } : { reason: "badResponse" };
    } catch (error) {
      return { reason: error?.name === "TimeoutError" ? "timeout" : "noConnection" };
    }
  };

  const searchAddress = async (query) => {
    const answer = (fields) => createAnswer({ source: "gsiAddressSearch", ...fields });
    let result = await request(query);
    if (result.reason && result.reason !== "timeout") result = await request(query);
    const { list, reason, evidence } = result;
    if (!list) return answer({ state: "unreachable", reason, evidence });
    if (!list.length) return answer({ state: "empty" });
    // 位置のおかしい物は出さない。1 件も残らなければ、「見つからない」ではなく、返事を読めていない
    const places = list.map(toPlace).filter(({ point }) => point);
    return places.length ? answer({ state: "ok", value: selectAddressCandidates(places, query) }) : answer({ state: "unreachable", reason: "badResponse" });
  };

  return { searchAddress };
};

export { createGsiAddressSearch };
globalThis.KonjakuGsiAddressSearch = { createGsiAddressSearch };   // まだ globalThis から引いている側（検査）のための橋
