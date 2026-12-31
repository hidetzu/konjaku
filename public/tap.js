// 地図を押したことの見分けと、押した所までのすべり。計算だけ。画面には触らない。
//
//   続けてか(前, 今)   続けて 2 回押した、2 回目か。前・今 は { x, y, t }（px、px、ミリ秒）。前が無ければ null
//   残り(経過)         押した所まで、あとどれだけ残っているか。1（押したとき）から 0（着いた）まで。経過はミリ秒
//   何を押したか(点, 印たち)   その点に在る印のうち、いちばん近いもの。無ければ null（ふつうの地面）
//     点 { x, y }、印 { x, y, 幅?, 高? }。x・y は印の真ん中。幅・高は押せる広さで、書かなければ 44px。印は、渡したものがそのまま返る
//   arrowStep(key)     矢印キー 1 回で動く分 { x, y }（px）。矢印でなければ null
//
// 環境: classic script。<script src="./tap.js"></script> → globalThis.KonjakuTap
(function (g) {
  "use strict";

  const 広さ = 44;   // 押す物の広さ（theme.css の --tap）
  // 間隔は、パソコンのダブルクリックの初めの設定と同じ 0.5 秒。近さは、押す物の広さと同じ。
  //   1 回目で地図が動くので、動いた先を見て押し直すには、これより長くかかる。
  const 間 = 500;
  const 続けてか = (前, 今) => !!前 && 今.t - 前.t < 間 && Math.hypot(今.x - 前.x, 今.y - 前.y) < 広さ;

  // 初めは速く、着くときはゆっくり
  const すべる間 = 200;
  const 残り = (経過) => (1 - Math.min(1, Math.max(0, 経過 / すべる間))) ** 3;

  // 押せる広さは、印が重なる。本当に近いほうを選ぶ
  const 何を押したか = (点, 印たち) => {
    let 近い = null, 近さ = Infinity;
    for (const 印 of 印たち) {
      const dx = Math.abs(点.x - 印.x), dy = Math.abs(点.y - 印.y), 離れ = Math.hypot(dx, dy);
      if (dx <= (印.幅 ?? 広さ) / 2 && dy <= (印.高 ?? 広さ) / 2 && 離れ < 近さ) { 近い = 印; 近さ = 離れ; }
    }
    return 近い;
  };

  // キーボードで動く分。z16 の地図で、およそ 60m
  const STEP_PX = 32;
  const DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const arrowStep = (key) => (Object.hasOwn(DIRECTIONS, key) ? { x: DIRECTIONS[key][0] * STEP_PX, y: DIRECTIONS[key][1] * STEP_PX } : null);

  g.KonjakuTap = { 続けてか, 残り, 何を押したか, arrowStep };
})(typeof window === "undefined" ? globalThis : window);
