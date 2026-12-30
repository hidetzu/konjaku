// 「近く」と「散歩道」と「写真の年代の記録」の、画面に出す字。状態を渡すと、描くものが返る。
//
// 出典の文（災害名・種別・区分名・記録の文）は、そのまま渡す。こちらで言い換えない。
//   すでに answer.js に在る字は、そこから借りる。
//
// DOM は持たない。描くのは components/near-list と components/era-record。
(function (g) {
  "use strict";

  const 読んでいる = "この場所を調べています";
  const { 調べ直す, 碑を読めない } = g.KonjakuAnswer.MAP;   // 部品を読めなかったとき（near-late.js）と同じ字

  const { 近すぎる, 距離の数, 範囲の数, 方角の名 } = g.KonjakuAnswer;

  const 近くの字 = {
    見出し: "近くにあるもの",
    // 何が近いのかまで言う。鍵は near.js の kind。渡すのは、方角（番号）と距離（m）
    いちばん: {
      border: ({ 方角, m }) => 近すぎる(m)
        ? "いちばん近い土地の境目は、すぐそば"
        : `いちばん近い土地の境目は、${方角の名[方角]}へ ${距離の数(m)} 先`,
      monument: ({ m }) => 近すぎる(m)
        ? "いちばん近い災害の碑は、すぐそば"
        : `いちばん近い災害の碑は、${距離の数(m)} 先`,
    },
    読めた中で: {
      border: ({ 方角, m }) => 近すぎる(m)
        ? "読めた中で近い土地の境目は、すぐそば"
        : `読めた中で近い土地の境目は、${方角の名[方角]}へ ${距離の数(m)} 先`,
      monument: ({ m }) => 近すぎる(m)
        ? "読めた中で近い災害の碑は、すぐそば"
        : `読めた中で近い災害の碑は、${距離の数(m)} 先`,
    },
    碑: "災害の碑",
    境目: "土地の境目",
    出し方: ({ 範囲m, 数 }) => `${範囲の数(範囲m)}以内の碑を、近い順に ${数} つまで`,
  };

  // r は near.js の 見分ける。両方とも無いときは null（帯から「近く」を外すので、無いとも言わない）。
  const 近く = (r) => {
    const N = g.KonjakuNear, A = g.KonjakuAnswer, W = 近くの字;
    if (r.state === N.ABSENT) return null;
    const 碑 = r.monument.state, 境 = r.border.state;
    const 列 = N.並べる(r);
    const 項目 = 列.map(({ id, kind, m, 元 }) => kind === "border"
      ? { id, 印: kind, 種類: W.境目, 名: A.BORDER.文(元.from, 元.value),
          遠さ: A.BORDER.的({ 方角: 元.方角, m }), 説: [A.BORDER.断り] }
      : { id, 印: kind, 種類: `${W.碑} ［${元.disasterKind}］`, 名: 元.name, 遠さ: A.距離の字(m),
          説: A.MONUMENT.説明(元) });

    // 読めなかったものは、ほかが在っても黙らない。
    const 知らせ = [];
    if (碑 === N.PENDING || 境 === N.PENDING) 知らせ.push(読んでいる);
    if (碑 === N.UNREACHABLE) 知らせ.push(碑を読めない);
    // 境目が分からない土地では、分かっている碑のことだけを言う。境目には触れない
    const saysNoMonument = r.state === N.UNKNOWN;
    if (saysNoMonument) 知らせ.push(A.MONUMENT.無い(N.碑の範囲.radiusM));
    if (境 === N.UNREACHABLE) 知らせ.push(A.BORDER.読めない);
    return {
      見出し: W.見出し,
      ひとこと: 列.length ? (N.言い切れる(r) ? W.いちばん : W.読めた中で)[列[0].kind]({ 方角: 列[0].元.方角, m: 列[0].m }) : null,
      断り: 碑 === N.OK ? [A.MONUMENT_NOTE] : [],
      項目,
      注: 碑 === N.OK ? W.出し方({ 範囲m: N.碑の範囲.radiusM, 数: N.碑の範囲.limit }) : null,
      知らせ,
      調べ直す: 碑 === N.UNREACHABLE || 境 === N.UNREACHABLE ? 調べ直す : null,
      出典: [...(碑 === N.OK || saysNoMonument ? [A.MONUMENT.出典] : []),
        ...(境 === N.OK ? [A.BORDER.出典] : [])],
    };
  };

  const 散歩道の字 = {
    // 点線は、歩ける道に見える。順番でしかないことを、番号を出すときに必ず言い、道でないことは説明の中で言う。
    順番: "点線は、散歩道の順番です",
    道でない: "点線は、歩く道を示すものではありません。",
    読めない: "散歩道を、うまく読み込めませんでした",
    目印たち: "散歩道の目印",
    // 番号が画面に 1 つも入らないとき
    遠い目印: ({ 名, 方角, m }) => 近すぎる(m)
      ? `いちばん近い目印は、${名}（すぐそば）`
      : `いちばん近い目印は、${名}（${方角の名[方角]}へ ${距離の数(m)}）`,
    目印だけ: "この近くに、散歩道の目印があります",
  };

  // r は walk.js の 見分ける。近くに無いときと、まだ返っていないときは null。
  //   返す形は 近く と同じ。描くのも同じ components/near-list。
  const 散歩道 = (r) => {
    const { OK, UNREACHABLE } = g.KonjakuNear, W = 散歩道の字;
    if (r.state !== OK && r.state !== UNREACHABLE) return null;
    const 在る = r.state === OK;
    return {
      見出し: W.目印たち, ひとこと: null, 項目: [], 注: null,
      断り: 在る ? [W.道でない] : [],
      知らせ: 在る ? [] : [W.読めない],
      調べ直す: 在る ? null : 調べ直す,
      出典: 在る ? [r.note] : [],
    };
  };

  // 「近く」の画面に出す 1 つ。碑と境目に、散歩道を足す。何も無ければ null。
  //   頭 は答えの段の字。「点線は、散歩道の順番です」は、点線と同じ時に出し消しするので、ここには入れない（near-mode.js）。
  //   調べ直す口は 1 つにまとめる。目印の出典は、いちばん最後。
  const 合わせる = (r, 道) => {
    // 目印が在れば、「碑は無い」より、在るもののほうを言う
    const a = r.state === g.KonjakuNear.UNKNOWN && 道.state === g.KonjakuNear.OK ? null : 近く(r), b = 散歩道(道);
    if (!a && !b) return null;
    const 知らせ = [...(a?.知らせ ?? []), ...(b?.知らせ ?? [])];
    return {
      見出し: 近くの字.見出し, 頭: a?.ひとこと ?? 知らせ[0] ?? 散歩道の字.目印だけ,
      断り: [...(b?.断り ?? []), ...(a?.断り ?? [])], 項目: a?.項目 ?? [], 注: a?.注 ?? null, 知らせ,
      調べ直す: a?.調べ直す ?? b?.調べ直す ?? null,
      出典: [...(a?.出典 ?? []), ...(b?.出典 ?? [])],
    };
  };

  // 土地の高さの色の説明。色を出す部品（components/near-height）へ渡す
  const 高さの字 = { 名: "土地の高さ", 低い: "低い", 高い: "高い" };

  const 記録の字 = {
    見出し: (年代, 地域) => `${年代} 年ごろの、${地域}の公式の記録`,
    読めない: "うまく読み込めませんでした",
    年: (y) => `${y}年`,
  };

  // r は era-record.js の 選ぶ。出すものが無いときは null（範囲の外・年代に入る記録が無い・年の無い写真・途中）。
  const 記録 = (r) => {
    const R = g.KonjakuEraRecord, W = 記録の字;
    if (r.state === R.UNREACHABLE)
      return { 断り: [], 見出し: null, 項目: [], 知らせ: W.読めない, 調べ直す, 出典: null };
    if (!r.records.length) return null;
    // 「この地点の記録ではない」「いつ陸になったかは分からない」。読み物の年表と同じ字。
    const [地点でない, 陸になった年] = g.KonjakuAnswer.RECORD_NOTE.行;
    const s = r.area.source, 源 = g.KonjakuAnswer.RECORD_NOTE.出典;
    return {
      断り: [地点でない, 陸になった年],
      見出し: W.見出し(r.era.label, r.area.label),
      項目: r.records.map((x) => ({ 年: W.年(x.year), 文: x.text })),
      知らせ: null,
      調べ直す: null,
      出典: { 前: 源.前, 名: s.name, url: s.url, 後: 源.後(s.retrieved_at) },
    };
  };

  g.KonjakuNearbyWords = { 近く, 近くの字, 散歩道, 散歩道の字, 高さの字, 合わせる, 記録 };
})(typeof window === "undefined" ? globalThis : window);
