// 区分の名と、資料キーを引き合う。地形の名は地形の区分の表に在り、明治期の 14 の名はここに持つ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuLandNames

import { NO_CLASS } from "../domain/land/land-cover.js";
import * as KonjakuLandform from "../domain/land/landform.js";

const LAND_COVER_NAMES = {
  sandAndGravel: "砂礫地",
  muddyGround: "泥地",
  peatland: "泥炭地",
  wetland: "湿地",
  tidalFlatAndBeach: "干潟・砂浜",
  openWater: "河川・湖沼・海面",
  paddy: "田",
  deepPaddy: "深田",
  saltField: "塩田",
  grassland: "草地",
  uncultivatedLand: "荒地",
  reedBed: "ヨシ",
  thatchGrass: "茅",
  levee: "堤防",
};
const landformNames = new Map(KonjakuLandform.LANDFORMS.map(({ key, name }) => [key, name]));

/** 資料キーから、国土地理院の地形の区分名。知らないキーは null。 */
const findLandformName = (key) => landformNames.get(key) ?? null;
/** 資料キーから、明治期の区分名。知らないキーは null。 */
const findLandCoverName = (key) => Object.hasOwn(LAND_COVER_NAMES, key) ? LAND_COVER_NAMES[key] : null;

/**
 * 地形の答えを、区分名で書いた形にする。成り立ちの文（landStory）と、保存と、読んだ資料の欄が使う。
 * value が null のときは、state（absent か unreachable）だけが在る。地図は在って区分が無いときも absent。
 */
const toLandformView = ({ state, value, evidence }) => {
  if (!value) return { state: state === "empty" || state === "absent" ? "absent" : "unreachable", value: null };
  // 控えから、添え物（読んだ所の記録、成り立ちの文、盛土や埋立）だけが欠けていても、区分は答える
  const { natural, artificial, isCoarse, origins } = value, made = artificial?.value;
  return {
    state: "ok", value: findLandformName(natural.key), ...origins?.natural, isCoarse,
    evidence: { tile: evidence?.tile, code: evidence?.code, detail: isCoarse ? "広域版・地域版（z5〜13）" : "詳細版（z14〜16）",
      ...(made && { artificialTile: artificial.evidence?.tile, artificialCode: artificial.evidence?.code }) },
    ...(made && { artificial: findLandformName(made.key), artificialWhy: origins?.artificial?.why, artificialRisk: origins?.artificial?.risk }),
    artificialUnread: artificial?.state === "unreachable",
  };
};

/**
 * 明治期の答えを、区分名で書いた形にする。reason は、MEIJI_NONE の名。
 *   area: 面の区分。見出しで言い切れるのはこれだけ ／ structure: 線で描かれた物 ／ none: 言えない
 */
const toLandCoverView = ({ state, value, reason }) => {
  const name = state === "ok" && value ? findLandCoverName(value.key) : null;
  if (name) return { kind: value.isLine ? "structure" : "area", value: name };
  // 知らない形は「読めない」。くわしく画面は、控えをそのまま渡してくることがある
  return { kind: "none", reason: state === "absent" ? state : state !== "empty" ? "unreachable" : { unknownColor: "unmatched", noClass: "noClass" }[reason] ?? "unreachable" };
};

// 画面に出す割合。0% に丸まる区分は出さない。出すと「在るのに 0」に見える。省いた数も返す
const MIN_PERCENT = 0.5;
// 100% と言うのは、本当に全部のときだけ。ほかの区分が 1 画素でも在れば、99% まで
const toPercent = (ratio) => (ratio === 1 ? 100 : Math.min(99, Math.round(ratio * 100)));
/** 一帯の明治期の割合を、区分名と、丸めた % の行にする。shares には、色の付いていない所（NO_CLASS）が入ってよい。blank は、その所を出したか、省いたか。無ければ null */
const toAreaView = ({ shares }) => {
  const isShown = ({ ratio }) => ratio >= MIN_PERCENT / 100, blank = shares.find(({ landCover }) => landCover === NO_CLASS);
  return {
    rows: shares.filter(isShown).map(({ landCover, ratio }) => ({ landCover, name: landCover === NO_CLASS ? "色の付いていない所" : findLandCoverName(landCover.key), percent: toPercent(ratio) })),
    omittedCount: shares.filter((share) => share !== blank && !isShown(share)).length, blank: blank ? (isShown(blank) ? "shown" : "omitted") : null, minPercent: MIN_PERCENT,
  };
};

export { findLandformName, findLandCoverName, toLandformView, toLandCoverView, toAreaView };
globalThis.KonjakuLandNames = { findLandformName, findLandCoverName, toLandformView, toLandCoverView, toAreaView };   // globalThis から引いている側（検査）のための橋
