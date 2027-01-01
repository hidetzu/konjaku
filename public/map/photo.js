// 地図に敷いた空中写真が、届いたかどうかを決める。
//
// 1 枚も届いていないのに、写真が出ていると言わない。
// 画面も通信も持たない。受け取るのは、地図の部品が知らせる枚数 { loaded, failed, total }。
//   字は持たない。届かなかったときの字は photoSay、選んでいる年代の字は photoNow が持つ。
//
// import で読む。まだ import していない側には、globalThis.KonjakuPhoto

const grace = 1200;   // ミリ秒
const NONE = { loaded: 0, failed: 0, total: 0 };   // 1 枚も敷いていない

// 写真が画面の全部を覆ったか。1 枚も敷いていなければ、覆っていない。
const isAllShown = ({ loaded, total }) => total > 0 && loaded === total;

// 敷いた絵ぜんぶで、どう言うか。経過 は、年代を押してからのミリ秒。
//   ok      1 枚でも届いた。欠けたタイルがあっても、写真は出ている
//           （撮影範囲の端では、隣のタイルが無いのがふつう）
//   fail    全部の失敗を観測した。理由（404 か通信か）は絵からは分からないので言わない
//   pending まだ分からない。猶予のあいだは写真について何も言わない（押すたびに光る）
//   late    猶予を過ぎても、まだ分からない
const arrival = ({ loaded, failed, total }, elapsed) => {
  if (loaded) return "ok";
  if (total && failed === total) return "fail";
  return elapsed >= grace ? "late" : "pending";
};

export { grace, NONE, isAllShown, arrival };
globalThis.KonjakuPhoto = { grace, NONE, isAllShown, arrival };   // まだ import していない側のための橋
