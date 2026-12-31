// 保存した場所の決まり。50m 以内は同じ場所とみなし、足す・外す・戻す・混ぜる。
//   一覧を受け取り、一覧を返す計算だけ。端末に書くことと、別の端末へ渡す字は知らない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuSavedPlaces

import * as KonjakuDisplacement from "../point/displacement.js";

// 同じ場所を二重に保存しない距離。
//   地図の中心は指で少し動くので、厳密に一致することはまず無い。
//   50m は「同じ交差点なら同じ場所」と読める幅。建物 1 棟より広く、街区より狭い。
const SAME_M = 50;

// いまの地点に一致する記録。50m 以内で、いちばん近いもの。無ければ null。
//   控えの行を、つなぎとして、そのまま点の代わりに渡している。行が point を持つ形にするまで。
//   保存した場所どうしは 50m より離れているが、その中ほどに立つと、2 件とも 50m 以内に入る。
function findAt(list, point) {
  let nearest = null, nearestM = SAME_M;
  for (const r of list) {
    const m = KonjakuDisplacement.distanceBetween(point, r);
    if (nearest ? m < nearestM : m <= SAME_M) { nearest = r; nearestM = m; }
  }
  return nearest;
}

// 足す。同じ場所が既に在れば、増やさずにそのまま返す。新しいものが先頭。
function add(list, rec) {
  if (findAt(list, rec)) return list;
  return [rec, ...list];
}

// 外す。一致するものだけ 1 件。
function remove(list, point) {
  const hit = findAt(list, point);
  return hit ? list.filter((r) => r !== hit) : list;
}

// 外して、元に戻すのに要る控え（undo）も返す。next は、外したもののすぐ後ろに在ったもの。
//   無ければ list はそのまま、undo は null（ほかのタブで、先に外されていた）。
//   地図の「★ 保存」と一覧の「削除」が使う。戻すのは putBack(list, undo.rec, undo.next)。
function takeOut(list, point) {
  const rec = findAt(list, point);
  return { list: remove(list, point), undo: rec && { rec, next: list[list.indexOf(rec) + 1] ?? null } };
}

// 外したものを、元の並びへ戻す。次 は、外したときにすぐ後ろに在ったもの（無ければ null）。
//   番号では覚えない。外しているあいだに、ほかのタブで上に足されると 1 つずれる。
//   次 も外されていたら、保存した時刻の順（新しいものが先頭）で入れる。
//   もう同じ場所が在るなら、増やさない。
function putBack(list, rec, next) {
  if (findAt(list, rec)) return list;
  let i = next ? list.findIndex((r) => r.lon === next.lon && r.lat === next.lat && r.at === next.at) : -1;
  if (next && i < 0) i = list.findIndex((r) => (r.at ?? 0) < (rec.at ?? 0));
  return i < 0 ? [...list, rec] : [...list.slice(0, i), rec, ...list.slice(i)];
}

// 受け取ったものを、いまの控えへ混ぜる。
//   足すだけ。消さない（片方で消したものが両方から消えるのを避ける）。
//   同じ場所は 50m で判定（保存のときと同じ道具）。
//   ぶつかったら、先に見つけたほう（at が古いほう）を残す。
//   name は在るほうを採る（取れなかったを「無い」にしない）。
function merge(current, received) {
  const out = [...current];
  let added = 0, duplicated = 0;
  for (const r of received) {
    const hit = findAt(out, r);
    if (!hit) { out.push({ ...r }); added++; continue; }
    duplicated++;
    if (r.at && (!hit.at || r.at < hit.at)) hit.at = r.at;
    if (!hit.name && r.name) hit.name = r.name;
    if (!hit.value && r.value) hit.value = r.value;
    if (!hit.meiji && r.meiji) hit.meiji = r.meiji;
  }
  out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));   // 新しいものが先頭
  return { list: out, added, duplicated };
}

export { SAME_M, findAt, add, remove, takeOut, putBack, merge };
globalThis.KonjakuSavedPlaces = { SAME_M, findAt, add, remove, takeOut, putBack, merge };   // 検査が、import を外して読むための橋
