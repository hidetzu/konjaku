// 今昔 — 自然災害伝承碑を、全国で 1 つの束の形にする。外へも、ファイルへも触らない（使うのは ingest-monuments.mjs）。
//
// なぜ 1 つか: 地方ごとに分けると、見ている地方が配信元へ伝わる。
//   どこを見ていても同じファイルを読めば、伝わらない（docs/SPEC.md）。
//
// 災害名・種別は出典の字のまま。<br> も、複合の種別（地震・津波）も、「不明」「ほか」も、丸めも落としもしない。
// 項目ごとの列に並べ、位置は小数 6 桁の整数にして、前の碑との差で持つ（圧縮後で約 8% 小さい）。
//   戻すのは source/nearby/monuments.js の 束を解く。住所と伝承内容は、どの画面も出さないので入れない。
const difference = (v) => v.map((x, i) => x - (i ? v[i - 1] : 0));

// 国土地理院の GeoJSON の 1 件を、今昔の形にする。番号か位置が無ければ null。
export function toMonument({ properties: p, geometry }) {
  const c = geometry?.coordinates;
  if (!p?.ID || !Array.isArray(c) || c.length !== 2) return null;
  return {
    id: p.ID, lon: Number(c[0].toFixed(6)), lat: Number(c[1].toFixed(6)),
    name: String(p.LoreName ?? ""),
    disasterName: String(p.DisasterName ?? ""),
    disasterKind: String(p.DisasterKind ?? ""),
    builtYear: /^\d{4}$/.test(String(p.LoreYear ?? "")) ? Number(p.LoreYear) : null,   // 碑の建立年。災害の年ではない
  };
}

export function createBundle(at, monument) {
  const listItems = [...monument].sort((a, b) => (a.id < b.id ? -1 : 1));
  const toMicrodegreeDeltas = (k) => difference(listItems.map((m) => Math.round(m[k] * 1e6)));
  return {
    note: "国土地理院 自然災害伝承碑。タイルと同じ中身を、項目ごとに並べ直したもの。碑があることと、その地点が被災したことは別。",
    at, count: listItems.length,
    id: listItems.map((m) => m.id), lon: toMicrodegreeDeltas("lon"), lat: toMicrodegreeDeltas("lat"),
    ...Object.fromEntries(["name", "disasterName", "disasterKind", "builtYear"].map((k) => [k, listItems.map((m) => m[k])])),
  };
}
