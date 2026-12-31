// 自然災害伝承碑を、近い順に引く。DOM も地図も持たない。Node から呼べる。
//
// 決めたこと（2026-08-31。Owner 判断）:
//   自然災害伝承碑は全国に存在するが、散歩中の現在地点に対して提示できるほど
//   高密度ではなかった。だからスマホの 1 画面目には載せず、
//   PC / Deep における「周辺に残る歴史資料」として扱う。
//
//   実測（分母 = 15 地点。全国の話ではない）:
//     半径 1000m で 0 / 15、2000m で 3 / 15、5000m で 8 / 15。
//     いちばん近い碑まで 春日部 1118m ／ 豊洲 1520m ／ 軽井沢 4809m ／ 関宿 24675m。
//
// 言えること:
//   碑があることと、その地点が被災したことは別。
//   言えるのは「この近くに、その災害を伝える碑が残っている」まで。
//
// 「無い」と「取れなかった」を分ける（docs/adr/0056）:
//   束は全国の全部なので、読めて範囲に 1 つも無ければ「無い」。読めなければ「取れなかった」

import * as KonjakuDisplacement from "../../domain/displacement.js";

const RADIUS_M = 5000;          // 深掘りで出す範囲。5000m で 8 / 15 の地点に届く
const limit = 3;              // 出す件数。深掘りでも一覧にはしない

const { distanceBetween } = KonjakuDisplacement;

const byDistance = (monument, point, m, n) => monument
  .map((it) => ({ ...it, distM: distanceBetween(point, it) }))
  .filter((it) => it.distM <= m)
  .sort((a, b) => a.distM - b.distM)
  .slice(0, n);

// 全国を 1 つにした束（作るのは scripts/ingest-monuments.mjs）。
//   地方ごとに分けると、見ている地方が配信元へ伝わる。どこを見ていても、読むのはこの 1 つだけ。
const bundlePath = "./data/monument/all.json";
// 列の長さが 1 つでも合わなければ null。別の碑の名前が付くより、読めないほうがよい。
const unpackBundle = (d) => {
  const nameEntries = ["name", "disasterName", "disasterKind", "builtYear"];
  if (!d?.count || !["id", "lon", "lat", ...nameEntries].every((k) => Array.isArray(d[k]) && d[k].length === d.count)) return null;
  let lon = 0, lat = 0;
  const monumentList = d.id.map((id, i) => {
    lon += d.lon[i]; lat += d.lat[i];
    return { id, lon: lon / 1e6, lat: lat / 1e6, ...Object.fromEntries(nameEntries.map((k) => [k, d[k][i]])) };
  });
  return Number.isFinite(lon) && Number.isFinite(lat) ? monumentList : null;
};
// 取る は KonjakuStatic.fetchFile。返りは { state: "ok", items } か { state: "unreachable", items: [] }。
const loadBundle = async (fetchFile) => {
  const r = await fetchFile(bundlePath).catch(() => null);
  const items = r?.state === "ok" ? unpackBundle(r.data) : null;
  return items ? { state: "ok", items } : { state: "unreachable", items: [] };
};

// 近い順に返す（読み物）。
//   fetchJson は呼ぶ側が渡し、読めなければ拒む（検査がブラウザ抜きで回せる）。
//   返す形:
//     { state: "ok", items: [...] }        碑が見つかった
//     { state: "absent", items: [] }       その範囲に碑が 1 つも無い
//     { state: "unreachable", items: [] }  取れなかった
const nearby = async (point, fetchJson, opt) => {
  const bundle = await loadBundle(async (p) => ({ state: "ok", data: await fetchJson(p) }));
  if (bundle.state !== "ok") return bundle;
  const items = byDistance(bundle.items, point, opt?.radiusM ?? RADIUS_M, opt?.limit ?? limit);
  return { state: items.length ? "ok" : "absent", items };
};

export { RADIUS_M, limit, nearby, byDistance, unpackBundle, loadBundle };
globalThis.KonjakuMonument = { RADIUS_M, limit, nearby, byDistance, unpackBundle, loadBundle };   // まだ globalThis から引いている側（画面の検査）のための橋
