// 地図を押したことの見分けと、押した所までのすべり。計算だけ。画面には触らない。
//
//   続けてか(前, 今)   続けて 2 回押した、2 回目か。前・今 は { x, y, t }（px、px、ミリ秒）。前が無ければ null
//   残り(経過)         押した所まで、あとどれだけ残っているか。1（押したとき）から 0（着いた）まで。経過はミリ秒
//   何を押したか(点, 印たち)   その点に在る印のうち、いちばん近いもの。無ければ null（ふつうの地面）
//     点 { x, y }、印 { x, y, 幅?, 高? }。x・y は印の真ん中。幅・高は押せる広さで、書かなければ 44px。印は、渡したものがそのまま返る
//   arrowStep(key)     矢印キー 1 回で動く分 { x, y }（px）。矢印でなければ null
//
// 環境: classic script。<script src="./map/tap.js"></script> → globalThis.KonjakuTap
(function (g) {
  "use strict";

  const area = 44;   // 押す物の広さ（theme.css の --tap）
  // 間隔は、パソコンのダブルクリックの初めの設定と同じ 0.5 秒。近さは、押す物の広さと同じ。
  //   1 回目で地図が動くので、動いた先を見て押し直すには、これより長くかかる。
  const interval = 500;
  const isRepeat = (previousTap, currentTap) => !!previousTap && currentTap.t - previousTap.t < interval && Math.hypot(currentTap.x - previousTap.x, currentTap.y - previousTap.y) < area;

  // 初めは速く、着くときはゆっくり
  const GLIDE_MS = 200;
  const rest = (elapsed) => (1 - Math.min(1, Math.max(0, elapsed / GLIDE_MS))) ** 3;

  // 押せる広さは、印が重なる。本当に近いほうを選ぶ
  const identifyPress = (point, marks) => {
    let isNear = null, closeness = Infinity;
    for (const mark of marks) {
      const dx = Math.abs(point.x - mark.x), dy = Math.abs(point.y - mark.y), separation = Math.hypot(dx, dy);
      if (dx <= (mark.width ?? area) / 2 && dy <= (mark.height ?? area) / 2 && separation < closeness) { isNear = mark; closeness = separation; }
    }
    return isNear;
  };

  // キーボードで動く分。z16 の地図で、およそ 60m
  const STEP_PX = 32;
  const DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const arrowStep = (key) => (Object.hasOwn(DIRECTIONS, key) ? { x: DIRECTIONS[key][0] * STEP_PX, y: DIRECTIONS[key][1] * STEP_PX } : null);

  g.KonjakuTap = { isRepeat, rest, identifyPress, arrowStep };
})(typeof window === "undefined" ? globalThis : window);
