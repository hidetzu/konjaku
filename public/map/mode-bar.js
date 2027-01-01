// 下の帯（地図の見かた）の席を出し入れし、押しを受ける、ただ 1 か所。
//
// 決まり:
//   場所が決まるたびに、席を全部出す。全部の見かたが分かるか、2 秒たったら、
//   「無い」と分かったものだけを 1 回で外して詰める。場所 1 つにつき 1 回だけ。
//   読めなかったものと、まだ分からないものは外さない（取れなかった ≠ 無い）。
//   並びが変わってから 300ms は、押しを受けない。変わる前に決めた押しで、別の席が開かないように。
//   押しは、触れたときの席で決める。指が触れている間は詰めない。
//
// どの見かたが在るかと、選んだあとに何を出すかは、画面が決める。字も地図も持たない。
//
// 環境: ブラウザだけ。import で読む。橋は globalThis.KonjakuModeBar

import * as KonjakuModes from "../application/place/modes.js";

// どちらも案の長さ。実機で決める。
// 並びが変わった直後に押しを受けないのは、動いて入れ替わった別の席を押させないため。
const WAIT_MS = 2000, UNRESPONSIVE_MS = 300;
const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable", PENDING = "pending";

// 選んだ点の答えの availability を、席ごとの状態にする。「近く」は、画面が別に足す。
//   在るかは、その見かたが読む取得先の答えで決める。1 つでも在れば在る。「無い」は、どれも無いときだけ。
//   まだ届いていない物（null）は「途中」、知らない字は「読めない」。どちらも「無い」とは言わない
const stateOf = (availability) => availability == null ? PENDING : availability === OK || availability === ABSENT ? availability : UNREACHABLE;
const AVAILABILITY_KEYS = { landform: "landform", landCover: "landCover", photos: "photo" };
const toModeStates = (availability = {}) => {
  const seatOf = (name) => {
    const states = KonjakuModes.findReads(name).map((source) => stateOf(availability[AVAILABILITY_KEYS[source]]));
    return { state: [OK, PENDING, UNREACHABLE].find((state) => states.includes(state)) ?? ABSENT };
  };
  return { map: { state: OK }, past: seatOf("past"), land: seatOf("land"), meiji: seatOf("meiji"), photo: seatOf("photo") };   // 地図は、いつも在る。meiji と photo は「昔」の中の物
};

// el      席（data-mode を持つ button）の入れ物
// 押した   (見かた, 状態) を受ける
// 無かった (見かた) を受ける。いま選んでいる見かたが「無い」と分かり、席を詰め終えたとき
function create(el, { pressed, wasAbsent }) {
  const slotButtons = [...el.querySelectorAll("[data-mode]")];
  const nameFor = (b) => b.dataset.mode;
  const current = () => performance.now();
  let state = {}, isPacked = true, deadline = null, touched = null;
  let rejectPress = 0;      // この時刻までは、指とマウスの押しを受けない
  let rejectKey = 0;  // 居た席が無くなったときだけ、Enter も受けない
  let released = -Infinity;

  let selected = "map";   // 「地図」は、いつも在る
  const isAbsent = (m) => state[m]?.state === ABSENT;

  function arrange(show) {
    const willChange = slotButtons.filter((b) => b.hidden === show(b));
    if (!willChange.length) return;
    const hadFocus = slotButtons.find((b) => b === document.activeElement);
    if (hadFocus && !show(hadFocus)) { slotButtons.find(show).focus(); rejectKey = current() + UNRESPONSIVE_MS; }
    for (const b of willChange) b.hidden = !show(b);
    rejectPress = current() + UNRESPONSIVE_MS;
  }

  function pack() {
    if (isPacked || touched) return;   // 触れている間は、離すまで待つ（離す が呼び直す）
    if (slotButtons.some((b) => (state[nameFor(b)]?.state ?? PENDING) === PENDING) && current() < deadlineAt) return;
    isPacked = true;
    clearTimeout(deadline);
    arrange((b) => !isAbsent(nameFor(b)));
    if (isAbsent(selected)) wasAbsent(selected);
  }

  let deadlineAt = 0;
  function start() {
    clearTimeout(deadline);
    state = {}; isPacked = false;
    arrange(() => true);
    deadlineAt = current() + WAIT_MS;
    deadline = setTimeout(pack, WAIT_MS + 1);
  }

  // 見かたの状態（toModeStates の返りに、「近く」を足した物）を受ける。前の場所の結果を渡さないのは、呼ぶ側の役目。
  function report(s) {
    state = s;
    if (!isPacked) pack();
    else if (isAbsent(selected)) wasAbsent(selected);   // 詰めたあとに分かった。席は動かさない
  }

  const select = (m) => { selected = m; for (const b of slotButtons) b.setAttribute("aria-pressed", String(nameFor(b) === m)); };

  el.addEventListener("pointerdown", (e) => {
    if (touched || e.button !== 0) return;
    const b = e.target.closest("[data-mode]");
    touched = { id: e.pointerId, m: b && nameFor(b), frame: b?.getBoundingClientRect(), isEnabled: current() >= rejectPress };
  });
  function release(e, press) {
    if (touched?.id !== e.pointerId) return;
    const { m, frame, isEnabled } = touched;
    touched = null; released = current();
    const isInside = frame && e.clientX >= frame.left && e.clientX <= frame.right && e.clientY >= frame.top && e.clientY <= frame.bottom;
    if (press && m && isEnabled && isInside) pressed(m, state[m]);
    pack();
  }
  addEventListener("pointerup", (e) => release(e, true));
  addEventListener("pointercancel", (e) => release(e, false));
  // キーボードと読み上げの押し。指とマウスの分は、上で済んでいる。
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b || (e.detail !== 0 && current() - released < 700) || current() < rejectKey) return;
    pressed(nameFor(b), state[nameFor(b)]);
  });

  return { start, report, select };
}

export { create, toModeStates, WAIT_MS as waitFor, UNRESPONSIVE_MS as unresponsive };
globalThis.KonjakuModeBar = { create, toModeStates, waitFor: WAIT_MS, unresponsive: UNRESPONSIVE_MS };   // まだ globalThis から引いている側（画面の検査）のための橋
