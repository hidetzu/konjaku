// 地図に敷いた空中写真が、届いたかどうかを決める。その結果を言う、帯の下の 1 行も作る。
//
// 1 枚も届いていないのに、写真が出ていると言わない。
// 画面も通信も持たない。絵は { complete, naturalWidth } を持つもの（img のまま渡してよい）。
//   届かなかったときの字は words.js の photoSay、届いたときの年代の字は answer.js の photoNow。
//
// <script src="./photo.js"></script> → globalThis.KonjakuPhoto
(function (g) {
  "use strict";

  const 猶予 = 1200;   // ミリ秒。β 版で測って決めた（2026-08-18）

  // 1 枚の絵。どちらでもなければ、まだ届いていない。
  const 出た = (絵) => 絵.complete && 絵.naturalWidth > 0;
  const だめ = (絵) => 絵.complete && !絵.naturalWidth;

  // 写真が画面の全部を覆ったか。1 枚も敷いていなければ、覆っていない。
  const 全部出た = (絵たち) => 絵たち.length > 0 && 絵たち.every(出た);

  // 敷いた絵ぜんぶで、どう言うか。経過 は、年代を押してからのミリ秒。
  //   ok      1 枚でも届いた。欠けたタイルがあっても、写真は出ている
  //           （撮影範囲の端では、隣のタイルが無いのがふつう）
  //   fail    全部の失敗を観測した。理由（404 か通信か）は絵からは分からないので言わない
  //   pending まだ分からない。猶予のあいだは写真について何も言わない（押すたびに光る）
  //   late    猶予を過ぎても、まだ分からない
  const 届き = (絵たち, 経過) => {
    if (絵たち.some(出た)) return "ok";
    if (絵たち.length && 絵たち.every((絵) => 絵.complete)) return "fail";
    return 経過 >= 猶予 ? "late" : "pending";
  };

  // 帯の下の 1 行。言うことが無ければ、空の字。
  //   狭い幅では、どの年代かは帯が示す。ここは、出せないときの断りだけ。色とは一緒に選べないので、色の話もしない。
  const 言う字 = (kind, era, 狭い) => {
    const 断り = g.KonjakuWords.photoSay({ kind, era })?.body ?? "";
    if (狭い) return 断り;
    const 写真 = kind === "ok" ? g.KonjakuAnswer.photoNow(era) : 断り;
    return (写真 && `${写真}。`) + "地形の色は消しています";
  };

  g.KonjakuPhoto = { 猶予, だめ, 全部出た, 届き, 言う字 };
})(typeof window === "undefined" ? globalThis : window);
