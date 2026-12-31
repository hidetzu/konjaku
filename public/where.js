// 地図を開いたとき、どこから始めるか。その場所を、どこから来た場所だと名乗るか。
//
// 選んだ場所と、見かた、答えを出していたかを、このタブの中だけで覚える。一覧や読み物から戻ったとき、読み直したときに使う。
// 画面も、覚えの置き場も触らない。覚えの字を受け取り、覚える字を返す。置いて読むのは top.js。
//   名乗りの字は answer.js の WHERE。ここは、その鍵まで。
//
// <script src="./where.js"></script> → globalThis.KonjakuWhere（place-arg.js と measure.js のあとに読む）
(function (g) {
  "use strict";

  const 豊洲 = () => g.KonjakuPoint.createPoint({ lon: 139.7967, lat: 35.6553 });

  // 覚えの字から、使ってよい場所を取り出す。使わないとき、壊れているときは null。
  //   場所つきの URL を新しく開いたときは、URL の場所が勝つ。読み直しと「戻る」のときだけ、
  //   その URL を開いたあとに選んだ場所を出す。
  const 思い出す = ({ 覚え, 場所, ll, 開き方, 見かたたち }) => {
    try {
      const v = JSON.parse(覚え);
      const p = g.KonjakuPlaceArg.readPlace({ ll: `${v.lat},${v.lon}` });
      if (p.state !== "ok" || !g.KonjakuMeasure.ENTRIES.has(v.from)) return null;
      const 続き = v.ll === ll && (開き方 === "reload" || 開き方 === "back_forward");
      if (場所.state !== "none" && !続き) return null;
      return { point: p.point, from: v.from, 見方: 見かたたち.includes(v.mode) ? v.mode : "map",
        答え: v.open === true, 一覧から: v.saved === true, 覚えから: true };
    } catch { return null; }
  };

  // 始まりの場所。覚えていた場所、URL の場所、豊洲の順。
  //   覚え       覚えの字。無ければ null
  //   場所       URL の場所（place-arg.js の readPlace の答え）。ll は、その字のまま
  //   開き方     ブラウザの言う navigate / reload / back_forward
  //   見かたたち  いま選べる見かたの名
  //   直前は一覧  保存の一覧から来たか
  // 返り: { point, from, 見方, 答え, 一覧から, 覚えから }
  //   from は、選んだときの出どころ。計測の入口も同じものを名乗る。
  //   共有リンクや、保存した場所から開いたときは、答えまで出す。戻ってきたときは、さっきのまま。
  const 始まり = (渡す) => 思い出す(渡す) ?? (渡す.場所.state === "ok"
    ? { point: 渡す.場所.point, from: "link", 見方: "map", 答え: true, 一覧から: 渡す.直前は一覧, 覚えから: false }
    : { point: 豊洲(), from: "default", 見方: "map", 答え: false, 一覧から: false, 覚えから: false });

  // 覚える字。ll は、開いた URL の場所の字。from は出どころのまま（名乗りの鍵を入れると、次に読めない）。
  const 覚える字 = ({ point: { lat, lon }, from, ll, 見方, 答え, 一覧から }) =>
    JSON.stringify({ lat, lon, from, ll, mode: 見方, open: 答え, saved: 一覧から });

  // 名乗りの鍵（answer.js の WHERE）。
  //   現在地で選んだ場所は、あとから開いたときに「いまいる場所」と言えない。
  //   保存の一覧から開いた場所は、同じ URL でも「共有リンクの場所」と言わない。
  const 名乗り = ({ from, 覚えから, 一覧から }) =>
    from === "here" && 覚えから ? "kept" : from === "link" && 一覧から ? "saved" : from;

  g.KonjakuWhere = { 始まり, 覚える字, 名乗り };
})(typeof window === "undefined" ? globalThis : window);
