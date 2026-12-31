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
  const 選ぶ = (広さ, 足元, 出せる数 = Infinity) => {
    const 順 = [...広さ].sort((a, b) => b[1] - a[1]).map(([区分]) => 区分);
    const 先頭 = 順.filter((区分) => 区分 === 足元), ほか = 順.filter((区分) => 区分 !== 足元);
    const 出す = [...先頭, ...ほか].slice(0, 出せる数);
    return { 出す, 残り: 順.length - 出す.length };
  };

  // 区分 → 土地の種類。色を選ぶためだけに使う。画面に出す名前は、区分のまま。どの区分がどの種類かは domain/land/display-keys.js。
  //   表が届いていなければ例外。null にすると、「種類が無い」と読み違える。
  const 種類 = (区分) => {
    const { findDisplayKey, findLandDisplay } = g.KonjakuDisplayKeys;
    return findLandDisplay(findDisplayKey(g.KonjakuLandformKeys.findLandformKey(区分)))?.landType ?? null;
  };

  g.KonjakuLegend = { 選ぶ, 種類 };
})(typeof window === "undefined" ? globalThis : window);
