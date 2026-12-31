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

import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuDisplacement from "../../domain/displacement.js";
import * as KonjakuPoint from "../../domain/point.js";

const { createAnswer } = KonjakuAnswerType, { distanceBetween } = KonjakuDisplacement, { createPoint } = KonjakuPoint;

const byDistance = (monument, point, m, n) => monument
  .map((it) => ({ ...it, distM: distanceBetween(point, it) }))
  .filter((it) => it.distM <= m)
  .sort((a, b) => a.distM - b.distM)
  .slice(0, n);

// 全国を 1 つにした束（作るのは、碑を取り込む道具）。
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

/** @typedef {import("../../domain/nearby/nearby.js").Monument} Monument */

/**
 * 場所は受け取らない。渡さなければ、見ている地方が配信元へ伝わりようがない。いまはくわしく画面だけが使う。
 * @param {{ fetchFile: (path: string) => Promise<{ state: string, data?: unknown }> }} ports
 * @returns {() => Promise<import("../../domain/answer.js").Answer<Monument[]>>}
 */
const createReadMonuments = ({ fetchFile }) => async () => {
  const { state, items } = await loadBundle(fetchFile), value = items.map(({ lon, lat, ...rest }) => ({ ...rest, point: createPoint({ lon, lat }) }));
  return createAnswer(state === "ok" && value.every(({ point }) => point) ? { state: "ok", value } : { state: "unreachable" });
};

export { createReadMonuments, byDistance, unpackBundle, loadBundle };
globalThis.KonjakuMonument = { createReadMonuments, byDistance, unpackBundle, loadBundle };   // まだ globalThis から引いている側（画面の検査）のための橋
