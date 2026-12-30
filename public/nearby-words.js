// 「近く」と「写真の年代の記録」の、画面に出す字。状態を渡すと、描くものが返る。
//
// 出典の文（災害名・種別・区分名・記録の文）は、そのまま渡す。こちらで言い換えない。
//   すでに answer.js に在る字は、そこから借りる。
//
// DOM は持たない。描くのは components/near-list と components/era-record。
(function (g) {
  "use strict";

  const 読んでいる = "この場所を調べています";
  const 調べ直す = "もう一度調べる";

  const 近くの字 = {
    見出し: "近くにあるもの",
    いちばん: (遠さ) => `いちばん近いのは、${遠さ} 先`,
    読めた中で: (遠さ) => `読めた中で近いのは、${遠さ} 先`,
    無い: "近くの災害の碑と土地の境目は、資料にありません",
    まわり: "まわりにあるもので、この地点の記録ではありません",
    碑: "災害の碑",
    境目: "土地の境目",
    別: "碑があることと、この場所が被災したことは別です。",
    出し方: (範囲, 数) => `災害の碑は、${範囲}以内から近い順に ${数} つまで出しています`,
    建てた年: (年) => `碑が建てられたのは ${年} 年`,
    碑が無い: (範囲) => `${範囲}以内に、この資料の碑はありません`,
    碑を読めない: "うまく読み込めませんでした。この近くに碑が在るかどうかは分かっていません",
    境目を読めない: "土地の境目を、うまく読み込めませんでした",
    碑の出典: "出典 国土地理院「自然災害伝承碑」",
  };

  // r は near.js の 見分ける。
  const 近く = (r) => {
    const N = g.KonjakuNear, A = g.KonjakuAnswer, W = 近くの字;
    const 範囲 = A.距離の字(N.碑の範囲.radiusM);
    const 碑 = r.monument.state, 境 = r.border.state;
    const 列 = N.並べる(r);
    const 項目 = 列.map(({ id, kind, m, 元 }) => kind === "border"
      ? { id, 印: kind, 種類: W.境目, 名: A.BORDER.文(元.from, 元.value),
          遠さ: A.BORDER.的(元.方角, A.距離の字(m)), 説: [A.BORDER.断り] }
      // 災害名の <br> は改行の印。消すと 2 つの文がつながるので、空白にする。
      : { id, 印: kind, 種類: `${W.碑} ［${元.disasterKind}］`, 名: 元.name, 遠さ: A.距離の字(m),
          説: [元.disasterName.replace(/<br>/g, " ").trim(),
            ...(元.builtYear ? [W.建てた年(元.builtYear)] : [])] });

    // 読めなかったものは、ほかが在っても黙らない。
    const 知らせ = [];
    if (r.state === N.ABSENT) 知らせ.push(W.無い);
    else {
      if (碑 === N.PENDING || 境 === N.PENDING) 知らせ.push(読んでいる);
      if (碑 === N.UNREACHABLE) 知らせ.push(W.碑を読めない);
      if (碑 === N.ABSENT) 知らせ.push(W.碑が無い(範囲));
      if (境 === N.UNREACHABLE) 知らせ.push(W.境目を読めない);
    }
    return {
      見出し: W.見出し,
      ひとこと: 列.length ? (N.言い切れる(r) ? W.いちばん : W.読めた中で)(項目[0].遠さ) : null,
      断り: [...(列.length ? [W.まわり] : []),
        ...(碑 === N.OK ? [W.別, W.出し方(範囲, N.碑の範囲.limit)] : [])],
      項目, 知らせ,
      調べ直す: 碑 === N.UNREACHABLE || 境 === N.UNREACHABLE ? 調べ直す : null,
      出典: [...(碑 === N.OK || 碑 === N.ABSENT ? [W.碑の出典] : []),
        ...(境 === N.OK ? [A.BORDER.出典] : [])],
    };
  };

  const 記録の字 = {
    見出し: (年代, 地域) => `写真の年代（${年代}）に入る、${地域}の公式の記録`,
    無い: "この年代に入る記録は、この資料にはありません",
    読めない: "うまく読み込めませんでした。この周辺の記録が在るかどうかは分かっていません",
    年: (y) => `${y}年`,
    出典: "出典：",
    読んだ日: (d) => `（${d} に読んだもの）`,
  };

  // r は era-record.js の 選ぶ。出すものが無いときは null（範囲の外・年の無い写真・途中）。
  const 記録 = (r) => {
    const R = g.KonjakuEraRecord, W = 記録の字;
    if (r.state === R.UNREACHABLE)
      return { 断り: [], 見出し: null, 項目: [], 知らせ: W.読めない, 調べ直す, 出典: null };
    if (!r.area) return null;
    // 「この地点の記録ではない」「いつ陸になったかは分からない」。読み物の年表と同じ字。
    const [地点でない, 陸になった年] = g.KonjakuAnswer.RECORD_NOTE.行;
    const s = r.area.source;
    return {
      断り: [地点でない, 陸になった年],
      見出し: W.見出し(r.era.label, r.area.label),
      項目: r.records.map((x) => ({ 年: W.年(x.year), 文: x.text })),
      知らせ: r.records.length ? null : W.無い,
      調べ直す: null,
      出典: { 前: W.出典, 名: s.name, url: s.url, 後: W.読んだ日(s.retrieved_at) },
    };
  };

  g.KonjakuNearbyWords = { 近く, 記録 };
})(typeof window === "undefined" ? globalThis : window);
