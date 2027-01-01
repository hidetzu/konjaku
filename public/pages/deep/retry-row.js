// くわしく画面の「もう一度調べる」。読めなかった節が 1 つなら、その節の終わりに、2 つ以上なら、見出しの下に 1 つ。
//   待つあいだは、ボタンの所に「もう一度調べています」。読めた物も、読めなかったと言う字も、そのまま残す。
//   どこに置くか、何と言うか、焦点をどこへ移すかは、渡された読めなかった節から、字の側が決める。ここは、置いて、移すだけ。
import { createButton } from "../../components/button/button.js";
import * as KonjakuRetryWords from "../../text/retry-words.js";

const SECTIONS = { head: "#head", time: "#timeSec", why: "#whySec", ground: "#groundSec", near: "#nearSec" };
// 描き直すと、中の物は別の物に替わる。替わったあとの同じ物を、置き場所と字で見つける。段は、名で（見出しの字が増えることが在る）
const placeKey = (element) => {
  const fold = element.closest("summary")?.parentElement.dataset.fold;
  return fold ?? `${element.closest("[id]")?.id} ${element.tagName} ${element.textContent}`;
};

/**
 * root は読み物の器。
 * @param {object} ports
 * @param {() => { sections: string[], isAllNoConnection: boolean }} ports.readUnread  いま読めていない節
 * @param {(beforeDraw: () => void) => Promise<void>} ports.onRetry  調べ直して、描き直す。終わるまで次の押しを受けない。描き直す直前に、渡された物を呼ぶ
 * @param {(text: string) => void} ports.announce  読み上げる。読み上げる所は、画面が持つ
 */
const createRetryRow = (root, { readUnread, onRetry, announce }) => {
  const $ = (selector) => root.querySelector(selector), readFocus = () => root.ownerDocument.activeElement;
  const row = $("#retry"), buttonEl = $("#retryButton"), hint = $("#retryHint"), wait = $("#retryWait");
  const headingOf = (section) => (section === "head" ? $("#gloss") : $(`${SECTIONS[section]} > h2`));
  let place = null;   // ボタンを置いた節。無ければ null

  const press = async () => {
    const pressedAt = place;
    row.style.minHeight = `${row.offsetHeight}px`;   // 添える字が 2 行目に落ちていても、下を動かさない
    wait.textContent = KonjakuRetryWords.retryWaiting(); wait.hidden = false;
    wait.focus();   // ボタンを隠す前に。隠してからだと、焦点が画面の頭へ飛ぶ
    button.update({ isShown: false }); hint.hidden = true;
    announce(wait.textContent);
    // 人が焦点を動かしていたら、そこに居続ける
    let focused = null, key = null;
    const remember = () => { focused = readFocus(); key = root.contains(focused) && focused !== wait ? placeKey(focused) : null; };
    await onRetry(remember);
    if (!root.isConnected) return;   // 前の場所の結果は、読み上げない
    const isWaiting = readFocus() === wait, { said, focus } = KonjakuRetryWords.toRetryResult(readUnread(), { pressedAt, nameOf: (section) => headingOf(section).textContent.trim() });
    show();
    if (isWaiting) {
      const target = focus.to === "button" ? buttonEl : headingOf(focus.section);
      if (focus.to === "heading") target.tabIndex = -1;   // 見出しは、ふだんは焦点を受けない
      target.focus();
    } else if (key && !focused.isConnected) [...root.querySelectorAll("a, button, summary")].find((element) => placeKey(element) === key)?.focus({ preventScroll: true });
    wait.hidden = true;   // 焦点を移してから隠す
    announce(said);
  };
  const button = createButton(buttonEl, { onPress: press });

  /** 全部を読み終わってから呼ぶ。読めなかった節が無ければ、しまう。 */
  const show = () => {
    const view = KonjakuRetryWords.toRetryView(readUnread(), { isOffline: navigator.onLine === false });
    place = view?.place ?? null;
    row.hidden = !view; row.style.minHeight = "";
    if (!view) return;
    if ($(SECTIONS[place]).lastElementChild !== row) $(SECTIONS[place]).append(row);
    button.update({ isShown: true, text: view.button });
    hint.textContent = view.hint; hint.hidden = false;
  };
  return { show };
};

export { createRetryRow };
globalThis.KonjakuRetryRow = { createRetryRow };   // globalThis から引いている側（計算の検査）のための橋
