// 地図に敷いた空中写真が、届いたかどうかを決める。
//
// 1 枚も届いていないのに、写真が出ていると言わない。
// 画面も通信も持たない。絵は { complete, naturalWidth } を持つもの（img のまま渡してよい）。
//   字は持たない。届かなかったときの字は words.js の photoSay、選んでいる年代の字は answer.js の photoNow。
//
// <script src="./map/photo.js"></script> → globalThis.KonjakuPhoto
(function (g) {
  "use strict";

  const grace = 1200;   // ミリ秒。β 版で測って決めた（2026-08-18）

  // 1 枚の絵。どちらでもなければ、まだ届いていない。
  const isLoaded = (image) => image.complete && image.naturalWidth > 0;
  const failed = (image) => image.complete && !image.naturalWidth;

  // 写真が画面の全部を覆ったか。1 枚も敷いていなければ、覆っていない。
  const isAllShown = (images) => images.length > 0 && images.every(isLoaded);

  // 敷いた絵ぜんぶで、どう言うか。経過 は、年代を押してからのミリ秒。
  //   ok      1 枚でも届いた。欠けたタイルがあっても、写真は出ている
  //           （撮影範囲の端では、隣のタイルが無いのがふつう）
  //   fail    全部の失敗を観測した。理由（404 か通信か）は絵からは分からないので言わない
  //   pending まだ分からない。猶予のあいだは写真について何も言わない（押すたびに光る）
  //   late    猶予を過ぎても、まだ分からない
  const arrival = (images, elapsed) => {
    if (images.some(isLoaded)) return "ok";
    if (images.length && images.every((image) => image.complete)) return "fail";
    return elapsed >= grace ? "late" : "pending";
  };

  g.KonjakuPhoto = { grace, failed, isAllShown, arrival };
})(typeof window === "undefined" ? globalThis : window);
