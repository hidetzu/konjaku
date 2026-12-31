// 地図の凡例に、どの区分を出すかを決める。
//
// 面積の順位を見せるものではない。いまいる場所の区分を必ず先頭に置き、残りを広い順に、出せる数まで。
//   入らなかった区分は、数だけを返す（「ほか n 種を見る」に回す）。
//
// 地図に塗る色を選ぶために、区分を土地の種類にまとめる役も持つ。
//
// 画面も通信も持たない。出せる数は、幅で決まるので渡してもらう。
//
// <script src="./legend.js"></script> → globalThis.KonjakuLegend（種類 を呼ぶ画面は、domain/land/ の landform-keys.js と display-keys.js も読む）
(function (g) {
  "use strict";

  // 広さ は [区分, 広さ] の並び（Map でもよい）。足元 は、いまいる場所の区分。無ければ null。
  //   返り: { 出す: [区分], 残り: 数 }。広さが同じなら、渡された順。出せる数を省けば、全部。
  //   足元の区分が地図に映っていなければ、足さない（色の無い説明になる）。
  const select = (area, underfoot, capacity = Infinity) => {
    const order = [...area].sort((a, b) => b[1] - a[1]).map(([landClass]) => landClass);
    const head = order.filter((landClass) => landClass === underfoot), others = order.filter((landClass) => landClass !== underfoot);
    const show = [...head, ...others].slice(0, capacity);
    return { show, rest: order.length - show.length };
  };

  // 区分 → 土地の種類。色を選ぶためだけに使う。画面に出す名前は、区分のまま。どの区分がどの種類かは domain/land/display-keys.js。
  //   表が届いていなければ例外。null にすると、「種類が無い」と読み違える。
  const kind = (landClass) => {
    const { findDisplayKey, findLandDisplay } = g.KonjakuDisplayKeys;
    return findLandDisplay(findDisplayKey(g.KonjakuLandformKeys.findLandformKey(landClass)))?.landType ?? null;
  };

  g.KonjakuLegend = { select, kind };
})(typeof window === "undefined" ? globalThis : window);
