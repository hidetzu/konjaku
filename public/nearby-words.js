// 「近く」と「散歩道」と「写真の年代の記録」の、画面に出す字。状態を渡すと、描くものが返る。
//
// 出典の文（災害名・種別・区分名・記録の文）は、そのまま渡す。こちらで言い換えない。
//   すでに answer.js に在る字は、そこから借りる。
//
// DOM は持たない。描くのは components/near-list と components/era-record。
(function (g) {
  "use strict";

  const 読んでいる = "この場所を調べています";
  const 調べ直す = "もう一度調べる";

  // 10m 単位に丸めると 0m になる近さは、数で言わない。
  const すぐそば = "すぐそば";
  const 遠さの字 = (m) => (m < 5 ? すぐそば : g.KonjakuAnswer.距離の字(m));
  const 先 = (遠さ) => (遠さ === すぐそば ? 遠さ : `${遠さ} 先`);

  const 近くの字 = {
    見出し: "近くにあるもの",
    いちばん: (遠さ) => `いちばん近いのは、${先(遠さ)}`,
    読めた中で: (遠さ) => `読めた中で近いのは、${先(遠さ)}`,
    碑: "災害の碑",
    境目: "土地の境目",
    // 一覧の前に置く。何の一覧かを先に言い、碑があることを被災したことにしない。
    前: (名) => `この近くにある、${名}です。`,
    と: "と",
    限らない: "碑があっても、この場所が被災したとは限りません。",
    出し方: (範囲, 数) => `${範囲}以内の碑を、近い順に ${数} つまで`,
    建てた年: (年) => `碑が建てられたのは ${年} 年`,
    碑を読めない: "うまく読み込めませんでした。この近くに碑が在るかどうかは分かっていません",
    境目を読めない: "土地の境目を、うまく読み込めませんでした",
    碑の出典: "出典 国土地理院「自然災害伝承碑」",
  };

  // r は near.js の 見分ける。両方とも無いときは null（帯から「近く」を外すので、無いとも言わない）。
  const 近く = (r) => {
    const N = g.KonjakuNear, A = g.KonjakuAnswer, W = 近くの字;
    if (r.state === N.ABSENT) return null;
    const 範囲 = A.距離の字(N.碑の範囲.radiusM);
    const 碑 = r.monument.state, 境 = r.border.state;
    const 列 = N.並べる(r);
    const 項目 = 列.map(({ id, kind, m, 元 }) => kind === "border"
      ? { id, 印: kind, 種類: W.境目, 名: A.BORDER.文(元.from, 元.value),
          遠さ: m < 5 ? すぐそば : A.BORDER.的(元.方角, A.距離の字(m)), 説: [A.BORDER.断り] }
      // 災害名の <br> は改行の印。消すと 2 つの文がつながるので、空白にする。
      : { id, 印: kind, 種類: `${W.碑} ［${元.disasterKind}］`, 名: 元.name, 遠さ: 遠さの字(m),
          説: [元.disasterName.replace(/<br>/g, " ").trim(),
            ...(元.builtYear ? [W.建てた年(元.builtYear)] : [])] });

    // 読めなかったものは、ほかが在っても黙らない。
    const 知らせ = [];
    if (碑 === N.PENDING || 境 === N.PENDING) 知らせ.push(読んでいる);
    if (碑 === N.UNREACHABLE) 知らせ.push(W.碑を読めない);
    if (境 === N.UNREACHABLE) 知らせ.push(W.境目を読めない);
    const 在る = [碑 === N.OK && W.碑, 境 === N.OK && W.境目].filter(Boolean);
    return {
      見出し: W.見出し,
      ひとこと: 列.length ? (N.言い切れる(r) ? W.いちばん : W.読めた中で)(項目[0].遠さ) : null,
      断り: 在る.length ? [W.前(在る.join(W.と)) + (碑 === N.OK ? W.限らない : "")] : [],
      項目,
      注: 碑 === N.OK ? W.出し方(範囲, N.碑の範囲.limit) : null,
      知らせ,
      調べ直す: 碑 === N.UNREACHABLE || 境 === N.UNREACHABLE ? 調べ直す : null,
      出典: [...(碑 === N.OK ? [W.碑の出典] : []),
        ...(境 === N.OK ? [A.BORDER.出典] : [])],
    };
  };

  const 散歩道の字 = {
    // 点線は、歩ける道に見える。順番でしかないことを、番号を出すときに必ず言う。
    順番: "点線は順番です",
    読めない: "散歩道を、うまく読み込めませんでした",
    目印たち: "散歩道の目印",
    // 番号が画面に 1 つも入らないとき
    遠い目印: (名, 方角, m) => `いちばん近い目印は、${名}（${m < 5 ? すぐそば : g.KonjakuAnswer.BORDER.的(方角, 遠さの字(m))}）`,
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
      断り: 在る ? [W.順番] : [],
      知らせ: 在る ? [] : [W.読めない],
      調べ直す: 在る ? null : 調べ直す,
      出典: 在る ? [r.note] : [],
    };
  };

  // 「近く」の画面に出す 1 つ。碑と境目に、散歩道を足す。何も無ければ null。
  //   頭 は答えの段の字。「点線は順番です」は、点線と同じ時に出し消しするので、ここには入れない（near-mode.js）。
  //   調べ直す口は 1 つにまとめる。目印の出典は、いちばん最後。
  const 合わせる = (r, 道) => {
    const a = 近く(r), b = 散歩道(道);
    if (!a && !b) return null;
    const 知らせ = [...(a?.知らせ ?? []), ...(b?.知らせ ?? [])];
    return {
      見出し: 近くの字.見出し, 頭: a?.ひとこと ?? 知らせ[0] ?? 散歩道の字.目印だけ,
      断り: a?.断り ?? [], 項目: a?.項目 ?? [], 注: a?.注 ?? null, 知らせ,
      調べ直す: a?.調べ直す ?? b?.調べ直す ?? null,
      出典: [...(a?.出典 ?? []), ...(b?.出典 ?? [])],
    };
  };

  const 記録の字 = {
    見出し: (年代, 地域) => `${年代} 年ごろの、${地域}の公式の記録`,
    読めない: "うまく読み込めませんでした。この周辺の記録が在るかどうかは分かっていません",
    年: (y) => `${y}年`,
    出典: "出典：",
    読んだ日: (d) => `（${d} に読んだもの）`,
  };

  // r は era-record.js の 選ぶ。出すものが無いときは null（範囲の外・年代に入る記録が無い・年の無い写真・途中）。
  const 記録 = (r) => {
    const R = g.KonjakuEraRecord, W = 記録の字;
    if (r.state === R.UNREACHABLE)
      return { 断り: [], 見出し: null, 項目: [], 知らせ: W.読めない, 調べ直す, 出典: null };
    if (!r.records.length) return null;
    // 「この地点の記録ではない」「いつ陸になったかは分からない」。読み物の年表と同じ字。
    const [地点でない, 陸になった年] = g.KonjakuAnswer.RECORD_NOTE.行;
    const s = r.area.source;
    return {
      断り: [地点でない, 陸になった年],
      見出し: W.見出し(r.era.label, r.area.label),
      項目: r.records.map((x) => ({ 年: W.年(x.year), 文: x.text })),
      知らせ: null,
      調べ直す: null,
      出典: { 前: W.出典, 名: s.name, url: s.url, 後: W.読んだ日(s.retrieved_at) },
    };
  };

  g.KonjakuNearbyWords = { 近く, 近くの字, 散歩道, 散歩道の字, 合わせる, 記録 };
})(typeof window === "undefined" ? globalThis : window);
