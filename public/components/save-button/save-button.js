// 残すボタン <konjaku-save-button>。残してあるかの印を見せることと、押しを受けることだけを持つ。
//   何を残すか、いつ出すか、字と印、押したあとにすることは、使う画面が持つ。続けて押した 2 度目も、ここでは止めない。
//   中は 2 つ。振る舞い（DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineSaveButton() を 1 回呼ぶ。ボタンは、画面の HTML に在る物を使う。頼むのはメソッド、知らせるのはイベント
//   <konjaku-save-button><button type="button" aria-pressed="false" hidden><span aria-hidden="true">印</span><span>字</span></button></konjaku-save-button>
// 環境: import は、ブラウザと Node。defineSaveButton は、ブラウザだけ

/** @typedef {{ isShown: boolean, isSaved: boolean, mark: string }} SaveLook  mark は、残してあるかを見せる印の字 */

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {{ show: (isShown: boolean) => void, drawSaved: (look: { isSaved: boolean, mark: string }) => void }} ports.view
 * @param {(type: "press") => void} ports.tell
 */
const createSaveButtonBehavior = ({ view, tell }) => ({
  /** @param {SaveLook} look */
  render({ isShown, isSaved, mark }) {
    view.show(isShown);
    if (isShown) view.drawSaved({ isSaved, mark });   // 隠れているあいだの印は、あてにしない。次に出すときに、必ず渡される
  },
  press() { tell("press"); },
});

// ---- 要素 ----

const TAG = "konjaku-save-button";

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、親へは上がらない:
 *   press  押された。残すか外すかは、画面が決める。印は、画面が render で替える
 */
const defineSaveButton = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #behavior = createSaveButtonBehavior({
      view: {
        show: (isShown) => { this.#button.hidden = !isShown; },
        drawSaved: ({ isSaved, mark }) => {
          this.#button.setAttribute("aria-pressed", String(isSaved));
          this.#button.querySelector("[aria-hidden]").textContent = mark;
        },
      },
      tell: (type) => this.dispatchEvent(new CustomEvent(type)),
    });
    get #button() { return this.querySelector("button"); }

    connectedCallback() {
      this.#listening = new AbortController();
      this.addEventListener("click", ({ target }) => { if (target.closest("button")) this.#behavior.press(); }, { signal: this.#listening.signal });
    }
    disconnectedCallback() { this.#listening.abort(); }

    /** 出すかと、残してあるかを見せる。 @param {SaveLook} look */
    render(look) { this.#behavior.render(look); }
    /** ボタンへ焦点を移す。画面は動かさない。 */
    focus() { this.#button.focus({ preventScroll: true }); }
  });
};

export { createSaveButtonBehavior, defineSaveButton };
