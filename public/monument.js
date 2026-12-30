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
(function (g) {
  "use strict";

  const 半径M = 5000;          // 深掘りで出す範囲。5000m で 8 / 15 の地点に届く
  const 上限 = 3;              // 出す件数。深掘りでも一覧にはしない

  // 2 点間の距離（m）。丸めない。呼ぶ側が表示のときに丸める
  const R = 6371000, rad = (d) => d * Math.PI / 180;
  const 距離 = (lat1, lon1, lat2, lon2) => {
    const dφ = rad(lat2 - lat1), dλ = rad(lon2 - lon1);
    const a = Math.sin(dφ / 2) ** 2
      + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dλ / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };

  const 近い順 = (碑, lon, lat, m, n) => 碑
    .map((it) => ({ ...it, distM: 距離(lat, lon, it.lat, it.lon) }))
    .filter((it) => it.distM <= m)
    .sort((a, b) => a.distM - b.distM)
    .slice(0, n);

  // 全国を 1 つにした束（作るのは scripts/ingest-monuments.mjs）。
  //   地方ごとに分けると、見ている地方が配信元へ伝わる。どこを見ていても、読むのはこの 1 つだけ。
  const 束の置き場 = "./data/monument/all.json";
  // 列の長さが 1 つでも合わなければ null。別の碑の名前が付くより、読めないほうがよい。
  const 束を解く = (d) => {
    const 名 = ["name", "disasterName", "disasterKind", "builtYear"];
    if (!d?.count || !["id", "lon", "lat", ...名].every((k) => Array.isArray(d[k]) && d[k].length === d.count)) return null;
    let lon = 0, lat = 0;
    const 碑 = d.id.map((id, i) => {
      lon += d.lon[i]; lat += d.lat[i];
      return { id, lon: lon / 1e6, lat: lat / 1e6, ...Object.fromEntries(名.map((k) => [k, d[k][i]])) };
    });
    return Number.isFinite(lon) && Number.isFinite(lat) ? 碑 : null;
  };
  // 取る は KonjakuStatic.取る。返りは { state: "ok", items } か { state: "unreachable", items: [] }。
  const 束を読む = async (取る) => {
    const r = await 取る(束の置き場).catch(() => null);
    const items = r?.state === "ok" ? 束を解く(r.data) : null;
    return items ? { state: "ok", items } : { state: "unreachable", items: [] };
  };

  // 近い順に返す（読み物）。
  //   fetchJson は呼ぶ側が渡し、読めなければ拒む（検査がブラウザ抜きで回せる）。
  //   返す形:
  //     { state: "ok", items: [...] }        碑が見つかった
  //     { state: "absent", items: [] }       その範囲に碑が 1 つも無い
  //     { state: "unreachable", items: [] }  取れなかった
  const nearby = async (lon, lat, fetchJson, opt) => {
    const 束 = await 束を読む(async (p) => ({ state: "ok", data: await fetchJson(p) }));
    if (束.state !== "ok") return 束;
    const items = 近い順(束.items, lon, lat, opt?.radiusM ?? 半径M, opt?.limit ?? 上限);
    return { state: items.length ? "ok" : "absent", items };
  };

  g.KonjakuMonument = { 半径M, 上限, 距離, nearby, 近い順, 束を解く, 束を読む };
})(typeof window === "undefined" ? globalThis : window);
