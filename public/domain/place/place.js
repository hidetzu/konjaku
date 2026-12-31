// 地図を開いたとき、どこから始めるか。その場所を、どこから来た場所だと名乗るか。
//
// 選んだ場所と、見かた、答えを出していたかを、このタブの中だけで覚える。一覧や読み物から戻ったとき、読み直したときに使う。
// 画面も、覚えの置き場も触らない。覚えの字を受け取り、覚える字を返す。置いて読むのは top.js。
//   名乗りの字は answer.js の WHERE。ここは、その鍵まで。
//
// import で読む。橋は globalThis.KonjakuWhere（domain/place/url.js と measure.js のあとに読む）

import * as KonjakuPlaceArg from "./url.js";
import * as KonjakuPoint from "../point.js";
import * as KonjakuMeasure from "../../source/measure/measure.js";

const TOYOSU = () => KonjakuPoint.createPoint({ lon: 139.7967, lat: 35.6553 });

// 覚えの字から、使ってよい場所を取り出す。使わないとき、壊れているときは null。
//   場所つきの URL を新しく開いたときは、URL の場所が勝つ。読み直しと「戻る」のときだけ、
//   その URL を開いたあとに選んだ場所を出す。
const recall = ({ remembered, place, ll, navigationType, modeNames }) => {
  try {
    const v = JSON.parse(remembered);
    const p = KonjakuPlaceArg.readPlace({ ll: `${v.lat},${v.lon}` });
    if (p.state !== "ok" || !KonjakuMeasure.ENTRIES.has(v.from)) return null;
    const isContinuing = v.ll === ll && (navigationType === "reload" || navigationType === "back_forward");
    if (place.state !== "none" && !isContinuing) return null;
    return { point: p.point, from: v.from, mode: modeNames.includes(v.mode) ? v.mode : "map",
      isAnswerOpen: v.open === true, isFromList: v.saved === true, isFromMemory: true };
  } catch { return null; }
};

// 始まりの場所。覚えていた場所、URL の場所、豊洲の順。
//   覚え       覚えの字。無ければ null
//   場所       URL の場所（domain/place/url.js の readPlace の答え）。ll は、その字のまま
//   開き方     ブラウザの言う navigate / reload / back_forward
//   見かたたち  いま選べる見かたの名
//   直前は一覧  保存の一覧から来たか
// 返り: { point, from, 見方, isAnswerOpen, 一覧から, 覚えから }
//   from は、選んだときの出どころ。計測の入口も同じものを名乗る。
//   共有リンクや、保存した場所から開いたときは、答えまで出す。戻ってきたときは、さっきのまま。
const initial = (provide) => recall(provide) ?? (provide.place.state === "ok"
  ? { point: provide.place.point, from: "link", mode: "map", isAnswerOpen: true, isFromList: provide.wasOnList, isFromMemory: false }
  : { point: TOYOSU(), from: "default", mode: "map", isAnswerOpen: false, isFromList: false, isFromMemory: false });

// 覚える字。ll は、開いた URL の場所の字。from は出どころのまま（名乗りの鍵を入れると、次に読めない）。
const serializeMemory = ({ point: { lat, lon }, from, ll, mode, isAnswerOpen, isFromList }) =>
  JSON.stringify({ lat, lon, from, ll, mode: mode, open: isAnswerOpen, saved: isFromList });

// 名乗りの鍵（answer.js の WHERE）。
//   現在地で選んだ場所は、あとから開いたときに「いまいる場所」と言えない。
//   保存の一覧から開いた場所は、同じ URL でも「共有リンクの場所」と言わない。
const sourceLabel = ({ from, isFromMemory, isFromList }) =>
  from === "here" && isFromMemory ? "kept" : from === "link" && isFromList ? "saved" : from;

export { initial, serializeMemory, sourceLabel };
globalThis.KonjakuWhere = { initial, serializeMemory, sourceLabel };   // まだ globalThis から引いている側（画面の検査）のための橋
