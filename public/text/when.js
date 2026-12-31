// 保存した時刻を、人が読む言葉にする。
//
// ここに置いた理由: 保存の一覧が 2 か所ある（地図の上の板と、/saved）。
//   同じ問いに答える実装を 2 つ持たない。
//
// DOM も地図も持たない。Node から呼べるので、検査がブラウザ抜きで回せる。
// saved-places.js は数（at）しか持たない。言葉にするのはここ。
(function (g) {
  "use strict";

  const day = 86400000;

  // 「きょう」「きのう」までは日で言い、それより前はまとめる。
  //   何日前かを 1 日ずつ言っても、保存した場所を選ぶ役には立たない。
  const text = (at) => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const difference = Math.floor((today.getTime() - new Date(at).setHours(0, 0, 0, 0)) / day);
    if (difference <= 0) return "きょう";
    if (difference === 1) return "きのう";
    if (difference < 7) return `${difference} 日前`;
    if (difference < 30) return `${Math.floor(difference / 7)} 週間前`;
    return `${Math.floor(difference / 30)} か月前`;
  };

  g.KonjakuWhen = { text };
})(typeof globalThis !== "undefined" ? globalThis : this);
