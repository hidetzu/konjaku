// 自然災害伝承碑を、全国の分まとめて読む。近い物を選ぶのは、使う側。DOM も地図も持たない。Node から呼べる。
//
// 碑は全国に在るが、散歩中の地点に出せるほど高密度ではない（15 地点で、半径 1000m に 0、5000m に 8）。
//   だから地図の 1 画面目には載せず、「周辺に残る歴史資料」として扱う。
//
// 言えること:
//   碑があることと、その地点が被災したことは別。
//   言えるのは「この近くに、その災害を伝える碑が残っている」まで。
//
// 「無い」と「取れなかった」を分ける（docs/adr/0056）:
//   束は全国の全部なので、読めて範囲に 1 つも無ければ「無い」（選ぶ側が言う）。読めなければ「取れなかった」（ここが返す）
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuMonument

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuPoint from "../../domain/point/point.js";

const { createAnswer } = KonjakuAnswerType, { createPoint } = KonjakuPoint;

/** @typedef {import("../../domain/nearby/nearby.js").Monument} Monument */

// 全国を 1 つにした束（作るのは、碑を取り込む道具）。
//   地方ごとに分けると、見ている地方が配信元へ伝わる。どこを見ていても、読むのはこの 1 つだけ。
const bundlePath = "./data/monument/all.json";
/** 列の長さが 1 つでも合わないか、場所のおかしい碑が在れば null。別の碑の名前が付くより、読めないほうがよい。
 *  @returns {Monument[] | null} */
const unpackBundle = (d) => {
  const nameEntries = ["name", "disasterName", "disasterKind", "builtYear"];
  if (!d?.count || !["id", "lon", "lat", ...nameEntries].every((k) => Array.isArray(d[k]) && d[k].length === d.count)) return null;
  let lon = 0, lat = 0;
  const monuments = d.id.map((id, i) => {
    lon += d.lon[i]; lat += d.lat[i];
    return { id, point: createPoint({ lon: lon / 1e6, lat: lat / 1e6 }), ...Object.fromEntries(nameEntries.map((k) => [k, d[k][i]])) };
  });
  return monuments.every(({ point }) => point) ? monuments : null;
};

// 取り込んだ日（at）。「無い」と言うときに要るので、日付でなければ、束ごと読めないことにする
const isDate = (text) => typeof text === "string" && /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(text);
const toDatedMonuments = (bundle) => {
  const monuments = unpackBundle(bundle);
  return monuments && isDate(bundle.at) ? { monuments, asOf: bundle.at } : null;
};

/**
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/nearby/nearby.js").MonumentRepository}
 */
const createMonuments = ({ readOutside }) => ({
  readAll: async () => {
    const found = await readOutside(bundlePath, { source: "monuments", parse: toDatedMonuments });
    return found.value ? createAnswer({ source: "monuments", value: found.value.monuments, asOf: found.value.asOf, evidence: found.evidence }) : found;
  },
});

export { createMonuments, unpackBundle };
globalThis.KonjakuMonument = { createMonuments, unpackBundle };   // globalThis から引いている側（検査）のための橋
