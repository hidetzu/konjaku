// お知らせ <konjaku-notice>。起きたことを、1 つずつ短く出す。何の話かも、字も知らない。
//   起きたこと（保存した、読めない）は、積んで 1 つずつ出し、時間で閉じる。
//   続いていること（調べている、案内）は、お知らせが無いときに同じ所へ出し、終わったら画面が消す。
//   積むこと、押したあとにすること、焦点を戻す先、読み上げは、使う画面が持つ。
//   中は 2 つ。振る舞い（何を、いつ出すか。DOM も本物の時計も知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineNotice() を 1 回呼ぶ。HTML は <konjaku-notice class="notice" hidden></konjaku-notice>。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineNotice は、ブラウザだけ

/**
 * @typedef {{ label: string, href?: string }} NoticeAction  href が在ればリンク、無ければボタン
 * @typedef {{ key: string, text: string, action?: NoticeAction, duration: number }} Notice  key は、何の話か。duration は、出しておくミリ秒
 * @typedef {{ key: string, text: string, action?: NoticeAction }} Status  時間では閉じない。押したあとに消すのも、画面
 */

// ---- 振る舞い ----

/** 順番待ち。時刻も timer も持たない。どれかを呼ぶか、isHeld が替わったら、そのつど read で聞き直す。 */
const createNoticeQueue = () => {
  let events = [], status = null, since = null;   // since は、先頭を出し始めた時刻。null なら、次の read から数える
  const shownOnce = new WeakSet();

  return {
    /** 起きたことを積む。同じ話が在れば、待たずに替わる。
     *  @param {Notice} notice
     *  @param {{ isImmediate?: boolean }} [how]  isImmediate なら、いま出ている物を捨てて、すぐ出す。まだ出ていない物は捨てず、このあとに出す */
    push(notice, { isImmediate = false } = {}) {
      if (!(notice.duration > 0)) throw new TypeError("notice has no duration");   // 無いと、いつまでも閉じない
      const at = events.findIndex(({ key }) => key === notice.key);
      if (isImmediate) {
        events = [notice, ...events.filter((other, i) => i !== at && !(i === 0 && shownOnce.has(other)))];
        since = null;
        return;
      }
      if (at < 0) { events.push(notice); return; }
      events[at] = notice;
      if (at === 0) since = null;
    },
    /** その話を外す。押したとき、もう違うことになったとき。 @param {string} key */
    drop(key) {
      if (events[0]?.key === key) since = null;
      events = events.filter((notice) => notice.key !== key);
    },
    /** 出ている物も、待っている物も捨てる。続いていることは残る。 */
    clear() { events = []; since = null; },
    /** 続いていること。終わったら null。 @param {Status | null} next */
    setStatus(next) {
      if (contentOf(next) !== contentOf(status)) status = next;   // 同じ物なら、もう一度は読み上げない
    },
    /** いま出す物。
     *  @param {{ now: number, isHeld: boolean }} given  isHeld は、閉じてはいけないあいだ（載せている、焦点が在る、ページが裏に在る）
     *  @returns {{ shown: Notice | Status | null, isNew: boolean, waitMs: number | null }}
     *    isNew は、それが初めて出たとき（読み上げる合図）。waitMs は、次に聞き直すまで。null なら、聞き直さなくてよい */
    read({ now, isHeld }) {
      if (isHeld) since = null;   // 離れたら、初めから数え直す
      else if (events.length && since !== null && now - since >= events[0].duration) { events.shift(); since = null; }
      if (events.length && !isHeld) since ??= now;
      const shown = events[0] ?? status, isNew = shown !== null && !shownOnce.has(shown);
      if (isNew) shownOnce.add(shown);
      return { shown, isNew, waitMs: since === null ? null : since + events[0].duration - now };
    },
  };
};

const contentOf = (notice) => JSON.stringify(notice && [notice.key, notice.text, notice.action?.label, notice.action?.href]);

/**
 * いつ出し、いつ閉じるか。載せているか、焦点が在るか、ページが裏に在るあいだは閉じない。
 * @param {object} ports
 * @param {{ now: () => number, after: (ms: number, run: () => void) => any, cancel: (timer: any) => void }} ports.clock
 * @param {(notice: Notice | Status | null) => boolean} ports.draw  1 つを描く。null なら隠す。返りは、焦点の在った物が消えたか
 * @param {(type: "appear" | "press" | "focuslost", detail?: object) => void} ports.tell
 */
const createNoticeBehavior = ({ clock, draw, tell }) => {
  const queue = createNoticeQueue();
  let shown, timer = null, isRunning = false;   // shown は、まだ 1 度も描いていなければ undefined
  let isHovered = false, isFocused = false, isPageHidden = false, wasHeld = false;
  const isHeld = () => isHovered || isFocused || isPageHidden;

  const sync = () => {
    if (!isRunning) return;
    clock.cancel(timer);
    wasHeld = isHeld();
    const { shown: next, isNew, waitMs } = queue.read({ now: clock.now(), isHeld: wasHeld });
    timer = waitMs === null ? null : clock.after(waitMs, sync);   // 出すより先に決める。出したことで、もう一度ここへ来ることがある
    const isFocusLost = show(next);
    followHold();
    if (isFocusLost) tell("focuslost");
    if (isNew) tell("appear", next);
  };
  const followHold = () => { if (isHeld() !== wasHeld) sync(); };
  // 中身が同じなら、描き直さない。描き直すと、焦点が飛ぶ
  const show = (next) => {
    if (contentOf(next) === contentOf(shown)) return false;
    shown = next;
    const isFocusLost = draw(next);
    if (!next) isHovered = false;   // 隠れると、離れた合図が来ないことがある
    if (isFocusLost) isFocused = false;
    return isFocusLost;
  };

  return {
    push(notice, how) { queue.push(notice, how); sync(); },
    drop(key) { queue.drop(key); sync(); },
    clear() { queue.clear(); sync(); },
    setStatus(status) { queue.setStatus(status); sync(); },
    enter(pointerType) { if (pointerType !== "touch") { isHovered = true; followHold(); } },   // 指は載せたままにならないので、見ない
    leave() { isHovered = false; followHold(); },
    moveFocus(isInside) { isFocused = isInside; followHold(); },
    hidePage(isHidden) { isPageHidden = isHidden; followHold(); },
    press() { tell("press", { key: shown.key }); },
    /** 画面に付いた。付く前に積まれた物も、ここから出る。 */
    start() { isRunning = true; sync(); },
    /** 画面から外れた。積んだ物は持ったまま、時計を止める。付け直したら、初めから数え直す。 */
    stop() {
      clock.cancel(timer);
      isRunning = isHovered = isFocused = false;
      queue.read({ now: clock.now(), isHeld: true });
    },
  };
};

// ---- 要素 ----

const TAG = "konjaku-notice";
const browserClock = { now: () => performance.now(), after: (ms, run) => setTimeout(run, ms), cancel: (timer) => clearTimeout(timer) };
const createControl = ({ label, href }) => {
  const control = document.createElement(href ? "a" : "button");
  if (href) control.href = href; else control.type = "button";
  control.className = "notice__action"; control.textContent = label;
  return control;
};

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、どれも親へは上がらない:
 *   appear     それが初めて出た。読み上げる合図。detail は { key, text }
 *   press      ボタンを押した。detail は { key }。閉じるかは、画面が決める（drop）。リンクでは出ない
 *   focuslost  焦点の在った物が消えた。戻す先は、画面が決める
 */
const defineNotice = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #behavior = createNoticeBehavior({ clock: browserClock, draw: (notice) => this.#draw(notice), tell: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail })) });

    connectedCallback() {
      this.#listening = new AbortController();
      const behavior = this.#behavior, listen = (type, run) => this.addEventListener(type, run, { signal: this.#listening.signal });
      listen("pointerenter", ({ pointerType }) => behavior.enter(pointerType));
      listen("pointerleave", () => behavior.leave());
      listen("focusin", () => behavior.moveFocus(true));
      listen("focusout", ({ relatedTarget }) => behavior.moveFocus(this.contains(relatedTarget)));
      listen("click", ({ target }) => { if (target.closest("button")) behavior.press(); });
      behavior.start();
    }
    disconnectedCallback() { this.#listening.abort(); this.#behavior.stop(); }

    /** 起きたことを積む。同じ話が在れば替わる。 @param {Notice} notice @param {{ isImmediate?: boolean }} [how]  isImmediate なら、出ている物を捨てて、すぐ出す */
    push(notice, how) { this.#behavior.push(notice, how); }
    /** その話を外す。 @param {string} key */
    drop(key) { this.#behavior.drop(key); }
    /** 出ている物も、待っている物も捨てる。続いていることは残る。 */
    clear() { this.#behavior.clear(); }
    /** 続いていること。終わったら null。 @param {Status | null} status */
    setStatus(status) { this.#behavior.setStatus(status); }
    /** マウスが、ページのどこかの物に入った。載せたまま中身を作り直すと、離れた合図が来ないことがあるので、画面がページ全体で聞いて渡す。 @param {Node} target */
    notePointerOver(target) { if (!this.contains(target)) this.#behavior.leave(); }
    /** ページが裏へ回ったか、戻った。裏に在るあいだは閉じない。画面が聞いて渡す。 @param {boolean} isHidden */
    notePageHidden(isHidden) { this.#behavior.hidePage(isHidden); }

    #draw(notice) {
      const hadFocus = this.matches(":focus-within"), text = document.createElement("span");
      text.textContent = notice?.text ?? "";
      this.replaceChildren(...(notice ? [text] : []), ...(notice?.action ? [createControl(notice.action)] : []));
      this.hidden = !notice;
      return hadFocus;
    }
  });
};

export { createNoticeQueue, createNoticeBehavior, defineNotice };
