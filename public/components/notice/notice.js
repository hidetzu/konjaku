// お知らせ。1 つを短く出す部品と、次に何を出すかを決める順番待ち。何の話かも、字も知らない。
//   起きたこと（保存した、読めない）は、積んで 1 つずつ出し、時間で閉じる。
//   続いていること（調べている、案内）は、お知らせが無いときに同じ所へ出し、終わったら画面が消す。
//   積むこと、待つこと、押したあとにすること、読み上げは、使う画面が持つ。
//
// 環境: 順番待ちは、ブラウザと Node。部品は、ブラウザ。import で読む

/**
 * @typedef {{ label: string, href?: string }} NoticeAction  href が在ればリンク、無ければボタン
 * @typedef {{ key: string, text: string, action?: NoticeAction, duration: number }} Notice  key は、何の話か。duration は、出しておくミリ秒
 * @typedef {{ key: string, text: string }} Status
 */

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
      const isSame = next && status && next.key === status.key && next.text === status.text;
      if (!isSame) status = next;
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

const createControl = ({ label, href }) => {
  const control = document.createElement(href ? "a" : "button");
  if (href) control.href = href; else control.type = "button";
  control.className = "notice__action"; control.textContent = label;
  return control;
};
const contentOf = (notice) => JSON.stringify(notice && [notice.key, notice.text, notice.action?.label, notice.action?.href]);

/**
 * @param {HTMLElement} el  空の物。出す物が無ければ、隠れる
 * @param {object} parts
 * @param {(key: string) => void} parts.onAction  ボタンを押した。閉じるかは、画面が決める。リンクでは呼ばない
 * @param {(isHeld: boolean) => void} parts.onHold  マウスを載せているか、焦点が中に在るあいだ、true
 * @param {() => void} parts.onFocusLost  焦点の在った物が消えた。戻す先は、画面が決める
 */
const createNotice = (el, { onAction, onHold, onFocusLost }) => {
  let shown = null, isHovered = false, isFocused = false, wasHeld = false;

  const reportHold = () => {
    const isHeld = isHovered || isFocused;
    if (isHeld === wasHeld) return;
    wasHeld = isHeld;
    onHold(isHeld);
  };
  // 指は載せたままにならないので、見ない
  el.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch") { isHovered = true; reportHold(); } });
  const leave = () => { isHovered = false; reportHold(); };
  el.addEventListener("pointerleave", leave);
  el.addEventListener("focusin", () => { isFocused = true; reportHold(); });
  el.addEventListener("focusout", (event) => { isFocused = el.contains(event.relatedTarget); reportHold(); });
  el.addEventListener("click", (event) => { if (event.target.closest("button")) onAction(shown.key); });
  el.hidden = true;

  return {
    /** 渡された 1 つを出す。null なら隠す。中身が同じなら、触らない。 @param {Notice | Status | null} next */
    render(next) {
      if (contentOf(next) === contentOf(shown)) return;
      const hadFocus = el.contains(document.activeElement);
      shown = next;
      const text = document.createElement("span");
      text.textContent = next?.text ?? "";
      el.replaceChildren(...(next ? [text] : []), ...(next?.action ? [createControl(next.action)] : []));
      el.hidden = !next;
      if (!next) isHovered = false;   // 隠れると、離れた合図が来ないことがある
      if (hadFocus) isFocused = false;
      reportHold();
      if (hadFocus) onFocusLost();
    },
    /** マウスが、ページのどこかの物に入った。載せたまま中身を作り直すと、離れた合図が来ないことがあるので、画面がページ全体で聞いて渡す。 @param {Node} target */
    notePointerOver(target) { if (!el.contains(target)) leave(); },
  };
};

export { createNoticeQueue, createNotice };
globalThis.createNotice = createNotice; globalThis.createNoticeQueue = createNoticeQueue;   // 検査が、import を外して読むための橋
