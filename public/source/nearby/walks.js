// 散歩道（名前のある目印を、番号順につないだもの）が、選んだ場所の近くに在るかを答える。
//
// 「近く」を押したときだけ、番号と点線を出すために使う。どこに出すかは、画面が決める。
//
// データは data/walk.json。土地の答え（地形・明治期・境目）は入っていない。
//   入れると、地図の答えと食い違う日が来る。番号を押したら、ふつうの場所と同じように調べる。
//
// DOM・通信・画面の字は持たない（字は nearby-words.js、描くのは components/near-marks）。

import * as KonjakuBounds from "../../domain/bounds.js";
import * as KonjakuDisplacement from "../../domain/displacement.js";
import * as KonjakuNear from "../../domain/nearby/list.js";
import * as KonjakuPoint from "../../domain/point.js";

const storage = "./data/walk.json";

// 状態の字は domain/nearby/list.js と同じもの。
const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";

// 近さは碑と同じ値を使う。選んだ場所から、どれか 1 つの目印までの直線で測る。
//   点線までの距離では測らない。目印から遠い所で、線だけが出てしまう。
const limit = () => KonjakuNear.monumentRange.radiusM;

// 道の範囲（目印の全部を囲む四角。小数 4 桁で外側へ丸めたもの）。データを読む前に「近くか」を言うために持つ。
//   読めなかったと言うのは近くでだけ。遠くの土地で、関係のない断りを出さない。
//   data/walk.json とずれると、静的検査が落ちる。
//   作るのは、呼ばれてから。読み込んだ時点で bounds.js を使うと、それが届かなかったとき、ここも止まったまま残る（near-late.js）。
let boundsByWalk = null;
const getBoundsByWalk = () => boundsByWalk ??= {
  fukagawa: KonjakuBounds.createBounds({ lon: 139.7919, lat: 35.6986 }, { lon: 139.8083, lat: 35.672 }),
  kanazawa: KonjakuBounds.createBounds({ lon: 136.6478, lat: 36.5781 }, { lon: 136.6633, lat: 36.5554 }),
};

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const isLandmark = (s, i) => !!s && s.n === i + 1 && typeof s.name === "string" && !!s.name
  && isNumber(s.lat) && isNumber(s.lon);
const isPath = (w) => !!w && !!w.id && !!w.name && Array.isArray(w.stops) && w.stops.length >= 2
  && w.stops.every(isLandmark);

// 取る は KonjakuStatic.fetchFile（検査は偽物を渡せる）。
//   { state: "ok", walks, note }   読めた
//   { state: "unreachable" }       読めなかった。形が崩れているときも、ここ。
// 「散歩道が無い」は返さない。無いと言うのは 見分ける。
async function load(fetchFile) {
  const r = await fetchFile(storage).catch(() => null);
  const d = r && r.state === OK ? r.data : null;
  if (!d || !d.note || !Array.isArray(d.walks) || !d.walks.length || !d.walks.every(isPath))
    return { state: UNREACHABLE };
  return { state: OK, walks: d.walks, note: d.note };
}

// 範囲の四角までの距離で見るので、角では本当の近さより少し広い。
//   目印が近くに在る場所では、必ず真になる。
const isNearWalk = (point) => Object.values(getBoundsByWalk())
  .some((bounds) => KonjakuDisplacement.distanceBetween(point, KonjakuBounds.clampPoint(bounds, point)) <= limit());

// 番号を押すと、その目印が「選んだ場所」になる。どの番号かは、場所から引き直す。
//   別に覚えると、読み直したときや、一覧から戻ったときに食い違う。桁は URL と同じ 5 桁。
const isSamePlace = (a, b) => KonjakuPoint.formatPoint(a) === KonjakuPoint.formatPoint(b);

// d は 読む の返り。undefined は「まだ返っていない」、null は「失敗した」。
//   返り: { state, walk, n, m, note }。n はその場所そのものの番号（目印でなければ null）、m はいちばん近い目印まで。
//   道の範囲から遠ければ、データを読めなくても「無い」と言える。
function classify(d, point) {
  const NONE = { walk: null, n: null, m: null, note: null };
  if (!isNearWalk(point)) return { state: ABSENT, ...NONE };
  if (d === undefined) return { state: PENDING, ...NONE };
  if (d?.state !== OK) return { state: UNREACHABLE, ...NONE };
  const isNear = d.walks.map((walk) => ({ walk, m: Math.min(...walk.stops.map((s) => KonjakuDisplacement.distanceBetween(point, s))) }))
    .sort((a, b) => a.m - b.m)[0];
  if (isNear.m > limit()) return { state: ABSENT, ...NONE };
  return { state: OK, ...isNear, n: isNear.walk.stops.find((s) => isSamePlace(s, point))?.n ?? null, note: d.note };
}

// 地図に置く印。r は 見分ける の返り、近くの列 は KonjakuNear.arrange の返り。
//   px(point) は、地図を持つ側が渡す（器の左上からの [x, y]）。
//   近くに道が無ければ番号は 0 個で、碑と境目だけが残る。
//   ここ は、選んだ場所の [x, y]。印をずらすとき、ここから見た方角を保つ。
//   避ける は、印を重ねない所（「ここ」の印と札。器の左上からの { 左, 右, 上, 下 }。丸い印には 丸: true）。
const placeMarks = (r, nearbyList, px, here, avoid = []) => {
  const projectPoint = (point) => { const [x, y] = px(point); return { x, y }; };
  return {
    here, avoid, selection: r?.n ?? null,
    landmark: (r?.walk?.stops ?? []).map((s) => ({ n: s.n, name: s.name, lat: s.lat, lon: s.lon, ...projectPoint(s) })),
    nearby: nearbyList.filter((x) => x.point)
      .map(({ id, kind, point }) => ({ id, kind: kind, ...projectPoint(point) })),
  };
};

export { OK, ABSENT, UNREACHABLE, PENDING, storage, getBoundsByWalk, load, isNearWalk, classify, placeMarks as mark };
globalThis.KonjakuWalk = { OK, ABSENT, UNREACHABLE, PENDING, storage, getBoundsByWalk, load, isNearWalk, classify, mark: placeMarks };   // まだ globalThis から引いている側（画面の検査）のための橋
