// 地図を押したことの見分けと、押した所までのすべり。計算だけ。画面には触らない。
//   押しの状態と、押している矢印キーは、いまの値と出来事を渡すと、次の値が返る。することも一緒に返し、するのは画面。
//
//   続けてか(前, 今)   続けて 2 回押した、2 回目か。前・今 は { x, y, t }（px、px、ミリ秒）。前が無ければ null
//   押した(前, 今) / キーを押した(前, 今)   続けて押すと困る物の見張り。次に比べる「前」と、いまの押しを受けないか
//   残り(経過)         押した所まで、あとどれだけ残っているか。1（押したとき）から 0（着いた）まで。経過はミリ秒
//   何を押したか(点, 印たち)   その点に在る印のうち、いちばん近いもの。無ければ null（ふつうの地面）
//     点 { x, y }、印 { x, y, 幅?, 高? }。x・y は印の真ん中。幅・高は押せる広さで、書かなければ 44px。印は、渡したものがそのまま返る
//   arrowStep(key)     矢印キー 1 回で動く分 { x, y }（px）。矢印でなければ null
//
// 環境: import で読む。まだ import していない側には、globalThis.KonjakuTap

const area = 44;   // 押す物の広さ（CSS の --tap）
// 間隔は、パソコンのダブルクリックの初めの設定と同じ 0.5 秒。近さは、押す物の広さと同じ。
//   1 回目で地図が動くので、動いた先を見て押し直すには、これより長くかかる。
const interval = 500;
const isRepeat = (previousTap, currentTap) => !!previousTap && currentTap.t - previousTap.t < interval && Math.hypot(currentTap.x - previousTap.x, currentTap.y - previousTap.y) < area;

// 続けて 2 回押しても、1 回と同じにする。覚えるのは、見張る物を押したときだけ（isWatched）。
//   キーボードは、焦点が移っても、同じ所を押したと見る（x・y を 0 にそろえる）
const watchPress = (last, { isKeyboard, isWatched, x, y, t }) => {
  const press = isKeyboard ? { x: 0, y: 0, t } : { x, y, t };
  if (isRepeat(last, press)) return { last, shouldIgnore: true };
  return { last: isWatched ? press : null, shouldIgnore: false };
};
// 押すキーのほかを押したら、忘れる。ほかの所へ移ってから押すのは、続けて押したのではない。押したまま（isHeld）は受けない
const watchKey = (last, { key, isHeld, isWatched }) =>
  key === "Enter" || key === " " ? { last, shouldIgnore: isHeld && isWatched } : { last: null, shouldIgnore: false };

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

// ---- 押しの状態 ----

/**
 * @typedef {{ x: number, y: number, t: number }} Spot  押した所（画面の px）と時刻（ミリ秒）
 * @typedef {object} Press
 * @property {{ id: number, isToClose: boolean } | null} touch  地図に触れている 1 本。isToClose は、メニューか文字盤を閉じるための押し
 * @property {readonly Spot[]} previous  続けて 2 回押したかを見るための、前の押し。見かたを替えたときは、消えたボタンの在った所
 * @property {boolean} isSecond  いまの押しが、続けた 2 回目か
 * @property {boolean} isTaken  いまの押しを、地図が受け終えたか
 */

/** @type {Press} */
const NO_PRESS = Object.freeze({ touch: null, previous: Object.freeze([]), isSecond: false, isTaken: false });

/** 画面のどこかに触れた。2 本目なら、つまむ操作なので、地図の 1 本も離れたことにする。 @returns {Press} */
const startPress = (press, { isPrimary, isOnMap, spot }) => {
  if (!isPrimary) return { ...press, touch: null };
  const isSecond = press.previous.some((one) => isRepeat(one, spot));
  return { touch: null, previous: isSecond ? press.previous : isOnMap ? [spot] : [], isSecond, isTaken: false };
};
/** 地図に触れた。 @returns {Press} */
const touchMap = (press, touch) => ({ ...press, touch });
/** 地図から離れた。isTap は、引かずに押したか。 @returns {{ press: Press, action: "none" | "close" | "select" }} */
const releaseMap = (press, { id, isTap }) => {
  if (press.touch?.id !== id) return { press, action: "none" };
  const released = { ...press, touch: null };
  if (!isTap || press.isSecond) return { press: released, action: "none" };
  return { press: { ...released, isTaken: true }, action: press.touch.isToClose ? "close" : "select" };
};
/** 途中で取り上げられた。地図の 1 本でなければ、同じ物を返す。 @returns {Press} */
const cancelTouch = (press, id) => (press.touch?.id === id ? { ...press, touch: null } : press);
/** 次の押しと比べる所を替える。引いたあとは空。次の押しは 2 回目にならない。 @param {Press} press @param {readonly Spot[]} previous @returns {Press} */
const rememberSpot = (press, previous) => ({ ...press, previous });
/** 離したあとに届く click を、下に在る物へ渡さないか。キーボードの押しは、いつも渡す。 */
const isClickTaken = ({ isSecond, isTaken }, { isByKeyboard }) => (isSecond || isTaken) && !isByKeyboard;

/** 出典の札を押した。札の押せる広さは印に重なるので、見えている印が在れば、そちらを押したことにする。 @returns {"credit" | "number" | "mark"} */
const decideCreditPress = ({ isByKeyboard, isOpen, isInBox, mark }) => (isByKeyboard || isOpen || isInBox || !mark ? "credit" : mark.kind === "stop" ? "number" : "mark");

// ---- 押している矢印キー ----

/** 押した。地図を動かさないキーなら step は null。 @param {readonly string[]} held */
const holdArrow = (held, key, { isOnMap, isNarrow, hasModifier }) => {
  const step = isOnMap && !isNarrow && !hasModifier ? arrowStep(key) : null;
  return { held: step && !held.includes(key) ? [...held, key] : held, step };
};
/** 離した。isEnd は、最後の 1 つを離したか。 @param {readonly string[]} held */
const releaseArrow = (held, key) => {
  if (!held.includes(key)) return { held, isEnd: false };
  const next = held.filter((one) => one !== key);
  return { held: next, isEnd: !next.length };
};

export { isRepeat, watchPress, watchKey, rest, identifyPress, arrowStep, NO_PRESS, startPress, touchMap, releaseMap, cancelTouch, rememberSpot, isClickTaken, decideCreditPress, holdArrow, releaseArrow };
globalThis.KonjakuTap = { isRepeat, watchPress, watchKey, rest, identifyPress, arrowStep, NO_PRESS, startPress, touchMap, releaseMap, cancelTouch, rememberSpot, isClickTaken, decideCreditPress, holdArrow, releaseArrow };   // まだ import していない側のための橋
