// 「近く」（災害の碑と、土地の境目）が、選んだ場所に在るかを答える。
//
// 資料は 2 つある。どちらかが在れば「在る」。
//   在るものが無く、どちらかを読めなければ「読めない」。
//   「無い」と言うのは、両方とも無いと確かめたときだけ。
//   詳しい地形の地図が配られていない土地では、境目が在るか無いかは「分からない」。無いとも、読めなかったとも言わない。
//
// ここで計算し直さない。碑は monument.js の束、境目は verify.js の border が
//   返したものを渡してもらう。DOM・通信・画面の字は持たない（字は nearby-words.js）。
//
// 環境:
//   ブラウザ  <script src="./near.js"></script> → globalThis.KonjakuNear
//   Node      await import("../public/near.js") → globalThis.KonjakuNear
(function (g) {
  "use strict";

  // 状態の字は、地図の見かた（modes.js）と同じもの。
  const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";
  const UNKNOWN = "unknown";   // ここだけの状態。帯が席を外すのは ABSENT だけなので、席は残る

  // 地図で碑を探す範囲。歩いて寄れる近さに絞るので、読み物（5km）より狭い。
  const 碑の範囲 = Object.freeze({ radiusM: 500, limit: 3 });

  // 探す範囲を 1 か所で決めるための口。画面の字も同じ範囲を言うので、別の値で引かせない。
  //   束 は monument.js の 束を読む の返り。undefined は「まだ返っていない」のまま返す。
  const 碑を引く = (束, point) => (束?.state === OK
    ? { state: OK, items: g.KonjakuMonument.近い順(束.items, point, 碑の範囲.radiusM, 碑の範囲.limit) }
    : 束 === undefined ? undefined : { state: UNREACHABLE, items: [] });

  // undefined は「まだ返っていない」、null は「失敗した」。知らない形は「読めない」にする。

  // v は 碑を引く の返り。範囲に 1 つも無いときは、ok で 0 件が返る。
  const 碑を見分ける = (v) => {
    if (v === undefined) return { state: PENDING, items: [] };
    if (v?.state === OK && Array.isArray(v.items))
      return v.items.length ? { state: OK, items: v.items } : { state: ABSENT, items: [] };
    return { state: v?.state === ABSENT ? ABSENT : UNREACHABLE, items: [] };
  };

  // v は verify.js の border。
  //   読めなかったタイルの数（unread）が 0 のときだけ、「いちばん近い」を信じる。
  //   「無い」と言えるのは、足元に区分が在り、まわりのタイルが 1 枚も欠けず（404 も 0 枚）、碑と同じ近さまで読んだときだけ。
  //     そうでなければ「分からない」。404 は「そこに地図が無い」で、「境目が無い」ではない。
  //   数を言わない返事は、読めなかったものが在るかもしれないので信じない。
  //   区分の名前を読めなかったものは、何との境目かを言えないので「読めない」。
  const 境目を見分ける = (v) => {
    if (v === undefined) return { state: PENDING, item: null };
    const 全部読めた = v?.evidence?.unread === 0;
    if (v?.ok && v.value && v.from) return { state: OK, item: v, 全部読めた };
    if (v?.state === ABSENT && 全部読めた) {
      const isSureNone = v.why !== "足元が無い" && v.evidence.absent === 0 && v.evidence.readableMeters >= 碑の範囲.radiusM;
      return { state: isSureNone ? ABSENT : UNKNOWN, item: null, why: v.why };
    }
    return { state: UNREACHABLE, item: null };
  };

  // 帯に「近く」を残すかも、これで決める（碑と境目の答えに、散歩道の答えを足して渡す）。
  const まとめる = (...s) =>
    [OK, PENDING, UNREACHABLE, UNKNOWN].find((x) => s.includes(x)) ?? ABSENT;

  // 渡すのは { monument, border }。まだ返っていないものは、渡さなくてよい。
  const 見分ける = ({ monument, border } = {}) => {
    const m = 碑を見分ける(monument), b = 境目を見分ける(border);
    return { state: まとめる(m.state, b.state), monument: m, border: b };
  };

  // 近い順に 1 列へ並べる。id は、地図の印と行を結ぶのに使う。
  const 並べる = (r) => [
    ...r.monument.items.map((it) => ({ id: it.id, kind: "monument", m: it.distM, 点: g.KonjakuPoint.createPoint(it), 元: it })),
    ...(r.border.item ? [{ id: "border", kind: "border", m: r.border.item.m, 点: r.border.item.点, 元: r.border.item }] : []),
  ].sort((a, b) => a.m - b.m);

  // 先頭を「いちばん近い」と言い切れるか。
  //   読めていないタイルや、読んだ範囲の外に、もっと近いものが在りうるときは言わない。
  const 言い切れる = (r) => {
    const 先頭 = 並べる(r)[0];
    if (!先頭 || 先頭.m > 碑の範囲.radiusM) return false;
    if (r.monument.state !== OK && r.monument.state !== ABSENT) return false;
    return r.border.state === OK ? r.border.全部読めた
      : r.border.state === ABSENT && r.border.why === "遠い";
  };

  g.KonjakuNear = { OK, ABSENT, UNREACHABLE, PENDING, UNKNOWN, 碑の範囲, 碑を引く, まとめる, 見分ける, 並べる, 言い切れる };
})(typeof window === "undefined" ? globalThis : window);
