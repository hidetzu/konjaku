// 同じ土地について「もう取ってあるもの」を管理する、ただ 1 か所（分担は docs/DOMAIN.md §5）。
//
// 場所を渡すと、取得済みなら即返し、無ければ取得の層へ頼んで、取れたものを控える。取り方は知らない。
//   無いと、画面を移ったあとに、同じ座標の同じ答えをもう一度取ってしまう。
// DOM も地図も無いので、検査がブラウザを立てずに回せる。

// 版。控えた形が変わったら上げる。上げると前の版は読まれない（混ざらない）
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuPoint from "../domain/point.js";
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

// 取得の層のどれを呼ぶか。ここに取り方を書かない
const SOURCE = {
  elevation:  (point) => Konjaku.elevation(point),
  photos:     (point) => Konjaku.photos(point),
};

// 同じ画面のうちに同じものを 2 回頼まれたら、1 回にまとめる。
// 控えに入る前（取得中）にもう一度呼ばれることがある。ここが無いと、控えがあっても本数が減らない。
const inflight = new Map();

async function get(field, point) {
  if (!SOURCE[field]) throw new Error("知らない項目: " + field);
  const k = key(point);
  const cached = read(k);
  if (cached && cached[field] !== undefined) return cached[field];

  const id = field + "@" + k;
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const v = await SOURCE[field](point);
    if (keepable(v)) write(k, field, v);
    return v;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

const elevation  = (point) => get("elevation", point);
const photos     = (point) => get("photos", point);

// ---- 明治期の「面」（この範囲で何がどれだけあったか）----
//
// 「点」とは別の入口・別のキー。混ぜない。
//   点の結果から面を推測しない。面を点の代用にしない。
//
// 控えるのは集計だけ。mask は 1 地点で 1MB を超え、sessionStorage（約 5MB）がすぐ埋まる。
//   mask はメモリの中で画面へ渡すだけ。同じ画面のうちは inflight が効く。
const areaKey = ({ northWest, southEast }, z) =>
  "area:" + z + ":" + [northWest.lon, southEast.lat, southEast.lon, northWest.lat].map((v) => v.toFixed(5)).join(",");

// 控えてよい部分だけを取り出す。mask を含めない
const areaSummary = (a) => ({
  tw: a.tw, th: a.th, x0: a.x0, y0: a.y0, z: a.z, waterPx: a.waterPx,
  classCounts: a.classCounts, classifiedPixels: a.classifiedPixels,
  transparentPixels: a.transparentPixels, unknownPixels: a.unknownPixels,
  tiles: a.tiles, ratio: a.ratio,
});

async function meijiArea(bounds, z = 16) {
  const id = areaKey(bounds, z);
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const a = await Konjaku.swaleArea(bounds, z);
    // 読めないタイルが 1 枚でもある回は控えない。
    //   控えると、一度つながらなかった範囲がその先ずっと「読めない範囲」や、欠けたままの数になる。
    if (a && a.tiles && a.tiles.ok > 0 && !a.tiles.unreachable) write(id, "summary", areaSummary(a));
    return a;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

// 面の集計から、土地の区分だけを割合にする形へ直す。
//   線で描かれたもの（堤防）は、画素の数が線の太さで決まる。土地の広さではないので、分母にも入れない。
//   集計（控えるもの）は変えず、出すときに分ける。
//   返り: { 並び: [[区分, 画素数], …] 多い順, 分母: 並びの画素数の和, 線: 描かれている線の名前 }
const areaShares = (a) => {
  const present = Object.entries(a.classCounts).filter(([, n]) => n > 0);
  const isLine = ([name]) => KonjakuSwale.isLine(name);
  const rankedShares = present.filter((x) => !isLine(x)).sort((x, y) => y[1] - x[1]);
  return { items: rankedShares, denominator: rankedShares.reduce((s, [, n]) => s + n, 0),
    line: present.filter(isLine).map(([name]) => name) };
};

// 写真の残っている年代。読めて、この点が白紙でないもの。古い順のまま。f は photos の返り。
//   地図の帯も、読み物の見出しと絵も、これで数える。
const remainingEras = (f) => (Array.isArray(f?.eras) ? f.eras : []).filter((e) => e.state === "ok" && !e.blank);
// 読めなかった年代。「無い」（absent）は入れない。
const unreadableEras = (f) => (Array.isArray(f?.eras) ? f.eras : []).filter((e) => e.state !== "ok" && e.state !== "absent");

export { V, PREFIX, key, areaKey, keepable, elevation, photos, meijiArea, areaShares, remainingEras, unreadableEras };
globalThis.KonjakuLand = { V, PREFIX, key, areaKey, keepable, elevation, photos, meijiArea, areaShares, remainingEras, unreadableEras };   // まだ globalThis から引いている側（画面の検査）のための橋
