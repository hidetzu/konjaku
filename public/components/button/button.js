// ボタンの振る舞い。押しているあいだの 2 度目を受けない、見た目を替える、少しの間だけ字を替える。
//   何のボタンかは知らない。押したときにすることは、使う画面が渡す。要素は、画面の HTML に在る物を使う。
//   押せないあいだも disabled にしない。すると、焦点が外れる。
//
// 環境: ブラウザと Node。import で読む

/** 替えた字を、元に戻すまで（ミリ秒） */
const FLASH_MS = 2600;

const startTimer = (run, ms) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); };

/**
 * @param {HTMLElement} el
 * @param {object} options
 * @param {() => unknown} options.onPress  待つ物を返せば、終わるまで次の押しを受けない。例外は、ここでは受けずに外へ出す
 * @param {{ textContent: string }} [options.textElement]  字の所。印や絵が隣に在るときに渡す
 * @param {{ textContent: string }} [options.markElement]  印の所
 * @param {(run: () => void, ms: number) => (() => void)} [options.startWait]  返すのは、待つのをやめる関数
 */
const createButton = (el, { onPress, textElement = el, markElement, startWait = startTimer }) => {
  let isBusy = false, label = textElement.textContent, cancelFlash = null;

  el.addEventListener("click", async () => {
    if (isBusy) return;
    isBusy = true;
    try { await onPress(); } finally { isBusy = false; }
  });

  return {
    /** 渡した物だけを替える。flash のあいだに字が来たら、flash が終わってから出す。
     *  @param {{ isShown?: boolean, isPressed?: boolean, mark?: string, text?: string }} look */
    update({ isShown, isPressed, mark, text }) {
      if (isShown !== undefined) el.hidden = !isShown;
      if (isPressed !== undefined) el.setAttribute("aria-pressed", String(isPressed));
      if (mark !== undefined) markElement.textContent = mark;
      if (text === undefined) return;
      label = text;
      if (!cancelFlash) textElement.textContent = label;
    },
    /** 押したあとに何が起きたかを、少しの間だけ言う。続けて呼ぶと、あとの字に替わり、そこから数え直す。 */
    flash(text) {
      cancelFlash?.();
      textElement.textContent = text;
      cancelFlash = startWait(() => { cancelFlash = null; textElement.textContent = label; }, FLASH_MS);
    },
  };
};

export { createButton, FLASH_MS };
globalThis.createButton = createButton;   // 検査が、import を外して読むための橋
