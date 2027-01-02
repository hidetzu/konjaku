// 1 つを選ぶボタンの並び <konjaku-mode-bar>。ボタンを出す・外す、選んでいる印、押しを受けることだけを持つ。
//   何が在るか、押したあとに何をするか、字は、使う画面が持つ。名（data-mode）の意味も知らない。
//   中は 2 つ。振る舞い（DOM も本物の時計も知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 出し入れの決まり:
//   reset で、全部を出す。全部の様子が分かるか、2 秒たったら、「無い」と分かった物だけを 1 回で外す。reset 1 回につき 1 回だけ。
//   並びが変わってから 300ms は、押しを受けない。変わる前に決めた押しで、別のボタンが効かないように。
//   押しは、触れたときのボタンで決める。指が触れている間は外さない。
//
// 使い方: 画面の初めに defineModeBar() を 1 回呼ぶ。ボタンは、画面の HTML に在る物を使う。頼むのはメソッド、知らせるのはイベント
//   <konjaku-mode-bar role="group" aria-label="…"><button type="button" data-mode="a" aria-pressed="true">…</button>…</konjaku-mode-bar>
// 環境: import は、ブラウザと Node。defineModeBar は、ブラウザだけ

/** @typedef {"shown" | "waiting" | "gone"} SeatState  出す、まだ分からない、無い。読めなかった物は、画面が shown にして渡す */

// ---- 振る舞い ----

const WAIT_MS = 2000, UNRESPONSIVE_MS = 300, CLICK_AFTER_RELEASE_MS = 700;   // 最後は、離したあとに届く click を、同じ押しと見る長さ

/**
 * @param {object} ports
 * @param {{ now: () => number, after: (ms: number, run: () => void) => any, cancel: (timer: any) => void }} ports.clock
 * @param {object} ports.view
 * @param {(shownKeys: string[]) => boolean} ports.view.drawSeats  焦点の在るボタンを外すときは、先に、残る物の先頭へ移す。返りは、移したか
 * @param {(key: string) => void} ports.view.drawSelected
 * @param {(type: "press" | "lose", detail: object) => void} ports.tell
 */
const createModeBarBehavior = ({ clock, view, tell }) => {
  let keys = [], shownKeys = [], selected = null, states = {};
  let isRunning = false, isPacked = true, deadline = 0, timer = null;
  let touch = null, droppedId = null, droppedAt = -Infinity, releasedAt = -Infinity;
  let pressableAt = 0, keyPressableAt = 0;   // この時刻までは、指とマウスの押し・キーボードの押しを受けない

  const stateOf = (key) => states[key] ?? "waiting";
  const isGone = (key) => stateOf(key) === "gone";
  const arrange = (next) => {
    if (next.length === shownKeys.length && next.every((key) => shownKeys.includes(key))) return;
    shownKeys = next;
    const hasMovedFocus = view.drawSeats(next);
    pressableAt = clock.now() + UNRESPONSIVE_MS;
    if (hasMovedFocus) keyPressableAt = pressableAt;
  };
  const tellIfLost = () => { if (isGone(selected)) tell("lose", { key: selected }); };
  const pack = () => {
    if (isPacked || touch) return;   // 触れている間は、離すまで待つ
    if (keys.some((key) => stateOf(key) === "waiting") && clock.now() < deadline) return;
    isPacked = true;
    clock.cancel(timer);
    arrange(keys.filter((key) => !isGone(key)));
    tellIfLost();
  };
  const startTimer = () => { clock.cancel(timer); if (isRunning && !isPacked) timer = clock.after(Math.max(0, deadline - clock.now()) + 1, pack); };

  return {
    reset() {
      states = {}; isPacked = false; deadline = clock.now() + WAIT_MS;
      arrange(keys);
      startTimer();
    },
    setStates(next) {
      states = next;
      if (isPacked) tellIfLost(); else pack();   // 外し終えたあとに分かった物は、動かさない
    },
    select(key) { selected = key; view.drawSelected(key); },
    /** 指かマウスが触れた。key は、ボタンの外なら null。返りは、この押しを見るか。 */
    touch({ id, key }) {
      if (touch) return false;
      droppedId = null; droppedAt = -Infinity;
      touch = { id, key, isEnabled: clock.now() >= pressableAt };
      return true;
    },
    /** 離した。isInside は、触れたボタンの中で離したか。ボタンの外に触れていたときと、取り上げられたときは false。 */
    release({ id, isInside }) {
      if (id === droppedId) { droppedId = null; releasedAt = clock.now(); return; }
      if (touch?.id !== id) return;
      const { key, isEnabled } = touch;
      touch = null; releasedAt = clock.now();
      if (isEnabled && isInside) tell("press", { key, isGone: isGone(key) });
      pack();
    },
    /** click が届いた。キーボードと読み上げの押しだけを受ける。指とマウスの分は、release で済んでいる。 */
    click({ key, isByPointer }) {
      const now = clock.now();
      if (now < keyPressableAt || (isByPointer && now - Math.max(droppedAt, releasedAt) < CLICK_AFTER_RELEASE_MS)) return;
      tell("press", { key, isGone: isGone(key) });
    },
    /** 画面に付いた。HTML に在る並びと印を受け取る。付け直したときは、様子と、待ち終える時刻が続く。 */
    start(found) {
      ({ keys, shownKeys, selected } = found);
      isRunning = true;
      startTimer(); pack();
    },
    /** 画面から外れた。様子と、待ち終える時刻は持ったまま、時計を止める。触れかけの指は捨てる。 */
    stop() {
      isRunning = false; clock.cancel(timer);
      if (touch) { droppedId = touch.id; droppedAt = clock.now(); }   // 外で離されると、ここには届かない。捨てるのは、いつまでもでなく、離したあとと同じ長さ
      touch = null;
    },
  };
};

// ---- 要素 ----

const TAG = "konjaku-mode-bar";
const browserClock = { now: () => performance.now(), after: (ms, run) => setTimeout(run, ms), cancel: (timer) => clearTimeout(timer) };
const contains = (frame, { clientX: x, clientY: y }) => !!frame && x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom;

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、どちらも親へは上がらない:
 *   press  押された。detail は { key, isGone }。isGone は、無いと分かったが、まだ出ているボタンか。選んだ印は、画面が select で付ける
 *   lose   選んでいる物が、無いと分かった。detail は { key }。どれへ移るかは、画面が決める
 */
const defineModeBar = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #frame = null;   // 触れたときの、そのボタンの場所
    #buttons = () => [...this.querySelectorAll("[data-mode]")];
    #behavior = createModeBarBehavior({ clock: browserClock, tell: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail })),
      view: {
        drawSeats: (keys) => this.#drawSeats(keys),
        drawSelected: (key) => { for (const button of this.#buttons()) button.setAttribute("aria-pressed", String(button.dataset.mode === key)); },
      } });

    connectedCallback() {
      this.#listening = new AbortController();
      const behavior = this.#behavior, buttons = this.#buttons(), keysOf = (some) => some.map(({ dataset }) => dataset.mode);
      const listen = (type, run) => this.addEventListener(type, run, { signal: this.#listening.signal });
      listen("pointerdown", ({ button, target, pointerId }) => {
        const pressed = target.closest("[data-mode]");
        if (button !== 0 || !behavior.touch({ id: pointerId, key: pressed?.dataset.mode ?? null })) return;
        this.#frame = pressed?.getBoundingClientRect() ?? null;
        (pressed ?? this).setPointerCapture(pointerId);   // 外で離しても、ここに届く
      });
      listen("pointerup", (event) => behavior.release({ id: event.pointerId, isInside: contains(this.#frame, event) }));
      listen("pointercancel", ({ pointerId }) => behavior.release({ id: pointerId, isInside: false }));
      listen("click", ({ target, detail }) => {
        const pressed = target.closest("[data-mode]");
        if (pressed) behavior.click({ key: pressed.dataset.mode, isByPointer: detail !== 0 });
      });
      behavior.start({ keys: keysOf(buttons), shownKeys: keysOf(buttons.filter(({ hidden }) => !hidden)), selected: keysOf(buttons.filter((button) => button.getAttribute("aria-pressed") === "true"))[0] ?? null });
    }
    disconnectedCallback() { this.#listening.abort(); this.#behavior.stop(); }

    /** 中身が替わった。全部を出して、様子が分かるのを待ち始める。 */
    reset() { this.#behavior.reset(); }
    /** 名ごとの様子。書いていない名は waiting。 @param {Record<string, SeatState>} states */
    setStates(states) { this.#behavior.setStates(states); }
    /** 選んでいる印を付ける。 @param {string} key */
    select(key) { this.#behavior.select(key); }

    #drawSeats(keys) {
      const buttons = this.#buttons(), isShown = ({ dataset }) => keys.includes(dataset.mode);
      const focused = buttons.find((button) => button === document.activeElement), isLosing = !!focused && !isShown(focused);
      if (isLosing) buttons.find(isShown)?.focus();
      for (const button of buttons) button.hidden = !isShown(button);
      return isLosing;
    }
  });
};

export { createModeBarBehavior, defineModeBar };
