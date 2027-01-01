// 上の帯 <konjaku-header>。保存した件数、メニュー、明るさ、狭い幅の戻る道。どの画面に在るかも、どこに残すかも知らない。
//   字と行き先は HTML が持つ。これが動かなくても、行き先は押せて、メニューは開く。
//   件数を数えること、明るさを当てて残すこと、ページ全体の押しと Esc を聞くこと、戻り方は、使う画面が持つ。
//   中は 2 つ。振る舞い（何をするか。DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineHeader() を 1 回呼ぶ。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineHeader は、ブラウザだけ

/** @typedef {"auto" | "light" | "dark"} Theme  auto は、端末に合わせる */

const THEMES = ["auto", "light", "dark"];

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {(star: { mark: string, count: string, label: string }) => void} ports.drawStar  label は、読み上げる字
 * @param {(theme: Theme) => void} ports.drawTheme  選ぶ口を出し、いまの値にする
 * @param {(href: string) => void} ports.drawBack
 * @param {() => boolean} ports.isMenuOpen  開けるのはブラウザなので、控えを持たず、そのつど聞く
 * @param {() => void} ports.closeMenu
 * @param {() => void} ports.focusMenu  メニューを開く口へ、焦点を移す
 * @param {(type: "themechange" | "back", detail?: object) => boolean} ports.tell  返りは、画面が引き受けたか
 */
const createHeaderBehavior = ({ drawStar, drawTheme, drawBack, isMenuOpen, closeMenu, focusMenu, tell }) => ({
  setSavedCount(count) {
    const isKnown = count !== null;
    drawStar({ mark: count ? "★" : "☆", count: isKnown ? String(count) : "", label: `保存した場所${isKnown ? ` ${count} 件` : ""}` });
  },
  setTheme(theme) { drawTheme(THEMES.includes(theme) ? theme : "auto"); },
  chooseTheme(value) { if (THEMES.includes(value)) tell("themechange", { value }); },
  setBackTo(href) { drawBack(href); },
  /** 戻る道を押した。返りは、リンクの動きを止めるか。別のタブで開く押し方なら、画面に聞かない。 */
  pressBack({ isPlain }) { return isPlain && tell("back"); },
  pressOutside() { if (isMenuOpen()) closeMenu(); },
  pressEscape() { if (isMenuOpen()) { closeMenu(); focusMenu(); } },
});

// ---- 要素 ----

const TAG = "konjaku-header";

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、どちらも親へは上がらない:
 *   themechange  明るさを選んだ。detail は { value }。当てて残すのは、画面
 *   back         狭い幅の戻る道を、ふつうに押した。画面が preventDefault すると、リンクの先へ行かない
 */
const defineHeader = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #find = (selector) => this.querySelector(selector);
    #behavior = createHeaderBehavior({
      drawStar: ({ mark, count, label }) => { this.#find("#starMark").textContent = mark; this.#find("#starCount").textContent = count; this.#find("#star").setAttribute("aria-label", label); },
      drawTheme: (theme) => { this.#find("#themeSelect").value = theme; this.#find("#theme").hidden = false; },
      drawBack: (href) => { this.#find("#phoneBack").href = href; },
      isMenuOpen: () => this.isMenuOpen,
      closeMenu: () => { this.#find(".menu").open = false; },
      focusMenu: () => this.#find(".menu__btn").focus(),
      tell: (type, detail) => !this.dispatchEvent(new CustomEvent(type, { detail, cancelable: true })),
    });

    connectedCallback() {
      this.#listening = new AbortController();
      const behavior = this.#behavior, { signal } = this.#listening;
      this.#find("#themeSelect").addEventListener("change", ({ target }) => behavior.chooseTheme(target.value), { signal });
      // 戻る道は、無い画面もある
      this.#find("#phoneBack")?.addEventListener("click", (event) => {
        const isPlain = !(event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
        if (behavior.pressBack({ isPlain })) event.preventDefault();
      }, { signal });
    }
    disconnectedCallback() { this.#listening.abort(); }

    /** 保存した場所の件数。読めなければ null（0 件とは言わない）。 @param {number | null} count */
    setSavedCount(count) { this.#behavior.setSavedCount(count); }
    /** いまの明るさ。渡すまで、選ぶ口は出ない。 @param {Theme} theme */
    setTheme(theme) { this.#behavior.setTheme(theme); }
    /** 狭い幅の戻る道の行き先。戻る道の在る画面だけで呼ぶ。 @param {string} href */
    setBackTo(href) { this.#behavior.setBackTo(href); }
    get isMenuOpen() { return this.#find(".menu").open; }
    /** ページのどこかが押された。メニューの外なら閉じる。画面がページ全体で聞いて渡す。 @param {Node} target */
    notePointerDown(target) { if (!this.#find(".menu").contains(target)) this.#behavior.pressOutside(); }
    /** メニューを閉じる番の Esc が押された。閉じて、開いた口へ焦点を戻す。ほかの物との順は、画面が決める。 */
    noteEscape() { this.#behavior.pressEscape(); }
  });
};

export { createHeaderBehavior, defineHeader };
