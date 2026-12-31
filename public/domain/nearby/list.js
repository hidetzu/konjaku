// 「近く」（災害の碑と、土地の境目）が、選んだ場所に在るかを答える。
//
// 資料は 2 つある。どちらかが在れば「在る」。
//   在るものが無く、どちらかを読めなければ「読めない」。
//   「無い」と言うのは、両方とも無いと確かめたときだけ。
//   詳しい地形の地図が配られていない土地では、境目が在るか無いかは「分からない」。無いとも、読めなかったとも言わない。
//
// ここで計算し直さない。碑は配っている束、境目は境目の判定が
//   返したものを渡してもらう。DOM・通信・画面の字は持たない。
//
// 環境:
//   ブラウザ  import で読む。橋は globalThis.KonjakuNear
//   Node      await import("../public/domain/nearby/list.js") → globalThis.KonjakuNear

// 状態の字は、地図の見かた（modes.js）と同じもの。
import * as KonjakuPoint from "../point.js";
import * as KonjakuMonument from "../../source/nearby/monuments.js";

const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";
const UNKNOWN = "unknown";   // ここだけの状態。帯が席を外すのは ABSENT だけなので、席は残る

// 地図で碑を探す範囲。歩いて寄れる近さに絞るので、読み物（5km）より狭い。
const monumentRange = Object.freeze({ radiusM: 500, limit: 3 });

// 探す範囲を 1 か所で決めるための口。画面の字も同じ範囲を言うので、別の値で引かせない。
//   束 は source/nearby/monuments.js の 束を読む の返り。undefined は「まだ返っていない」のまま返す。
const findMonuments = (bundle, point) => (bundle?.state === OK
  ? { state: OK, items: KonjakuMonument.byDistance(bundle.items, point, monumentRange.radiusM, monumentRange.limit) }
  : bundle === undefined ? undefined : { state: UNREACHABLE, items: [] });

// undefined は「まだ返っていない」、null は「失敗した」。知らない形は「読めない」にする。

// v は 碑を引く の返り。範囲に 1 つも無いときは、ok で 0 件が返る。
const classifyMonuments = (v) => {
  if (v === undefined) return { state: PENDING, items: [] };
  if (v?.state === OK && Array.isArray(v.items))
    return v.items.length ? { state: OK, items: v.items } : { state: ABSENT, items: [] };
  return { state: v?.state === ABSENT ? ABSENT : UNREACHABLE, items: [] };
};

// v は境目の答え。どこまで見えたかは、答えのわけで分かれている。
//   ok（全部読めた）のときだけ、「いちばん近い」を信じる。partial は、読めない枚に、もっと近い物が在りうる。
//   「無い」と言えるのは、下の 2 つの empty だけ。足元に区分が無い所（noLandformHere）と、途中までしか見えない所（partial）は「分からない」。
const classifyBorder = (v) => {
  if (v === undefined) return { state: PENDING, item: null };
  if (v?.value) return { state: OK, item: v.value, isAllLoaded: v.state === OK };
  if (v?.state === "empty" && (v.reason === "borderBeyondLimit" || v.reason === "noBorderWithin")) return { state: ABSENT, item: null, reason: v.reason };
  if (v?.reason && ["empty", ABSENT, "partial"].includes(v.state)) return { state: UNKNOWN, item: null, reason: v.reason };
  return { state: UNREACHABLE, item: null };
};

// 帯に「近く」を残すかも、これで決める（碑と境目の答えに、散歩道の答えを足して渡す）。
const combine = (...s) =>
  [OK, PENDING, UNREACHABLE, UNKNOWN].find((x) => s.includes(x)) ?? ABSENT;

// 渡すのは { monument, border }。まだ返っていないものは、渡さなくてよい。
const classify = ({ monument, border } = {}) => {
  const m = classifyMonuments(monument), b = classifyBorder(border);
  return { state: combine(m.state, b.state), monument: m, border: b };
};

// 近い順に 1 列へ並べる。id は、地図の印と行を結ぶのに使う。
const arrange = (r) => [
  ...r.monument.items.map((it) => ({ id: it.id, kind: "monument", m: it.distM, point: KonjakuPoint.createPoint(it), original: it })),
  ...(r.border.item ? [{ id: "border", kind: "border", m: r.border.item.displacement.distance, point: r.border.item.point, original: r.border.item }] : []),
].sort((a, b) => a.m - b.m);

// 先頭を「いちばん近い」と言い切れるか。
//   読めていないタイルや、読んだ範囲の外に、もっと近いものが在りうるときは言わない。
const isConclusive = (r) => {
  const head = arrange(r)[0];
  if (!head || head.m > monumentRange.radiusM) return false;
  if (r.monument.state !== OK && r.monument.state !== ABSENT) return false;
  return r.border.state === OK ? r.border.isAllLoaded
    : r.border.state === ABSENT && r.border.reason === "borderBeyondLimit";
};

export { OK, ABSENT, UNREACHABLE, PENDING, UNKNOWN, monumentRange, findMonuments, combine, classify, arrange, isConclusive };
globalThis.KonjakuNear = { OK, ABSENT, UNREACHABLE, PENDING, UNKNOWN, monumentRange, findMonuments, combine, classify, arrange, isConclusive };   // まだ globalThis から引いている側（画面の検査）のための橋
