// 同じ土地について「もう取ってあるもの」を管理する、ただ 1 か所（分担は docs/DOMAIN.md §5）。
//
// 場所を渡すと、取得済みなら即返し、無ければ取得の層へ頼んで、取れたものを控える。取り方は知らない。
//   無いと、画面を移ったあとに、同じ座標の同じ答えをもう一度取ってしまう。
// DOM も地図も無いので、検査がブラウザを立てずに回せる。

// 版。控えた形が変わったら上げる。上げると前の版は読まれない（混ざらない）
import * as KonjakuAnswerType from "../domain/answer.js";
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuGeo from "../domain/point/geo.js";
import * as KonjakuPoint from "../domain/point/point.js";
import * as Konjaku from "./verify.js";

const V = "v2";
const PREFIX = "konjaku:land:" + V + ":";

// 小数 5 桁。URL の ll と同じ粒度と並び（lat,lon）。
const key = (point) => KonjakuPoint.formatPoint(point);

// sessionStorage は、使えないことがある（Safari のプライベート・容量超過・
// 埋め込み枠での遮断）。使えないだけで画面が壊れてはいけないので、
// 読み書きは必ずここを通す。落ちたら「控えが無い」として扱う。
const store = () => {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
};

// 壊れた控えは、無かったことにする。例外を投げない。
//   （古い版の残り・別のタブが書いた途中・手で書き換えられた、のどれでも同じ扱い）
const read = (k) => {
  const s = store();
  if (!s) return null;
  let raw = null;
  try { raw = s.getItem(PREFIX + k); } catch { return null; }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    // 形が違うものを信じない。オブジェクトでなければ控えとして扱わない
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
};

const write = (k, field, value) => {
  const s = store();
  if (!s) return;
  const now = read(k) ?? {};
  now[field] = value;
  // 容量が尽きたら、控えないだけ。画面は止めない
  try { s.setItem(PREFIX + k, JSON.stringify(now)); } catch { /* 控えないだけ */ }
};

// 取れなかったものを控えない。控えると、一度つながらなかった土地が、その先ずっと「取れない土地」になる。
// 「資料の範囲外」は控える。それは答えであって、失敗ではない。
const keepable = (v) => {
  if (!v || typeof v !== "object") return false;
  const UNREACHABLE = Konjaku.STATE?.UNREACHABLE ?? "unreachable";
  if (v.state === UNREACHABLE) return false;
  // 一部だけ読めた回も控えない。次に開いたとき、欠けたまま固まる
  if (v.state === "partial") return false;
  return true;
};

// 同じ画面のうちに同じものを 2 回頼まれたら、1 回にまとめる。
// 控えに入る前（取得中）にもう一度呼ばれることがある。ここが無いと、控えがあっても本数が減らない。
const inflight = new Map();

// 控える形。いま控えて在る物と同じ。くわしく画面が、標高を決まった形の答えで読むようになったら、版を上げて消す
const toKeptElevation = ({ state, value, evidence, errorCode }) => {
  const fact = { key: "elevation", label: "標高", method: "read", evidence: {}, caveat: null };
  if (state === "unreachable") return { ...fact, ok: false, state, value: null, errorCode };   // 読めなかったわけ。控えには入らない
  if (state !== "ok") return { ...fact, ok: false, state: "absent", value: null, note: "この地点の標高データが無い" };
  const { tile, pixel, raw, meshMeters } = evidence;
  return { ...fact, ok: true, state, value, evidence: { tile, pixel, raw, source: `${meshMeters}mメッシュ` } };
};

/** 標高を読む口を、控えの在る口に包む。 */
const createFindElevation = (findAt) => async (point) => {
  const k = key(point), cached = read(k);
  if (cached && cached.elevation !== undefined) return cached.elevation;

  const id = "elevation@" + k;
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const v = toKeptElevation(await findAt(point));
    if (keepable(v)) write(k, "elevation", v);
    return v;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
};

// ---- 明治期の「面」（この範囲で何がどれだけあったか）----
//
// 「点」とは別の入口・別のキー。混ぜない。
//   点の結果から面を推測しない。面を点の代用にしない。
//
const AREA_ZOOM = 16;   // 数える画素の細かさ。明治期の地図の 1 枚と同じ段
const areaKey = ({ northWest, southEast }, z) =>
  "area:" + z + ":" + [northWest.lon, southEast.lat, southEast.lon, northWest.lat].map((v) => v.toFixed(5)).join(",");

/** 明治期の地図を範囲で読む口を、範囲の中の画素を数える口に包む。数えられたら控える。 */
const createReadLandArea = (readWithin) => async (bounds) => {
  const id = areaKey(bounds, AREA_ZOOM);
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    // 1 画素も掛からない枚は頼まない。割合に効かないのに、読めないと割合を出せなくなる
    const { left, top, width, height } = KonjakuGeo.pixelsWithin(bounds, AREA_ZOOM), counts = new Uint32Array(256), tiles = { ok: 0, absent: 0, unreachable: 0 }, maps = [];
    await readWithin(KonjakuGeo.pixelCenters({ left, top, width, height }, AREA_ZOOM), { onMap: (map) => {
      const { state, value } = map;
      tiles[state]++; maps.push(map);
      if (state !== "ok") return;
      const { x, y } = KonjakuGeo.position(value.bounds.northWest, AREA_ZOOM);
      KonjakuSwale.countVisible(value.classes, { x0: Math.round(x) * 256 - left, y0: Math.round(y) * 256 - top, w: width, h: height }, counts);
    } });
    const area = { ...KonjakuSwale.tallyArea(counts), tiles, ...(tiles.unreachable && { errorCode: KonjakuAnswerType.summarizeReads(maps).errorCode }) };
    // 読めないタイルが 1 枚でもある回は控えない。
    //   控えると、一度つながらなかった範囲がその先ずっと「読めない範囲」や、欠けたままの数になる。
    if (tiles.ok > 0 && !tiles.unreachable) write(id, "summary", area);
    return area;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
};

export { V, PREFIX, key, areaKey, keepable, createFindElevation, createReadLandArea };
globalThis.KonjakuLand = { V, PREFIX, key, areaKey, keepable, createFindElevation, createReadLandArea };   // まだ globalThis から引いている側（画面の検査）のための橋
