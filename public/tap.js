// 地図を押したことの見分け。計算だけ。画面には触らない。
//
//   続けてか(前, 今)   続けて 2 回押した、2 回目か。前・今 は { x, y, t }（px、px、ミリ秒）。前が無ければ null
//
// 環境: classic script。<script src="./tap.js"></script> → globalThis.KonjakuTap
(function (g) {
  "use strict";

  // 間隔は、パソコンのダブルクリックの初めの設定と同じ 0.5 秒。近さは、押す物の広さと同じ 44px。
  //   1 回目で地図が動くので、動いた先を見て押し直すには、これより長くかかる。
  const 間 = 500, 近さ = 44;
  const 続けてか = (前, 今) => !!前 && 今.t - 前.t < 間 && Math.hypot(今.x - 前.x, 今.y - 前.y) < 近さ;

  g.KonjakuTap = { 続けてか };
})(typeof window === "undefined" ? globalThis : window);
