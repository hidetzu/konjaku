// 上の帯の中身 <konjaku-header>。保存した件数、メニュー、明るさ。どの画面に在るかも、読み上げる字も、どこに残すかも知らない。
//   字と行き先は HTML が持つ。これが動かなくても、行き先は押せて、メニューは開く。
//   件数を数えること、明るさを当てて残すこと、ページ全体の押しと Esc を聞くことは、使う画面が持つ。
//   中は 2 つ。振る舞い（何をするか。DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineHeader() を 1 回呼ぶ。頼むのはメソッド、知らせるのはイベント
// 環境: import は、ブラウザと Node。defineHeader は、ブラウザだけ

/** @typedef {"auto" | "light" | "dark"} Theme  auto は、端末に合わせる */

const THEMES = ["auto", "light", "dark"];

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {(star: { mark: string, count: string, label: string }) => void} ports.drawStar
 * @param {(theme: Theme) => void} ports.drawTheme  選ぶ口を出し、いまの値にする
 * @param {() => boolean} ports.isMenuOpen  開けるのはブラウザなので、控えを持たず、そのつど聞く
 * @param {() => void} ports.closeMenu
 * @param {() => void} ports.focusMenu  メニューを開く口へ、焦点を移す
 * @param {(type: "themechange", detail: object) => void} ports.tell
 */
const createHeaderBehavior = ({ drawStar, drawTheme, isMenuOpen, closeMenu, focusMenu, tell }) => ({
  setSavedCount(count, label) { drawStar({ mark: count ? "★" : "☆", count: count === null ? "" : String(count), label }); },
  setTheme(theme) { drawTheme(THEMES.includes(theme) ? theme : "auto"); },
  chooseTheme(value) { if (THEMES.includes(value)) tell("themechange", { value }); },
  pressOutside() { if (isMenuOpen()) closeMenu(); },
  closeMenu({ isFocusReturned = false } = {}) {
    if (!isMenuOpen()) return;
    closeMenu();
    if (isFocusReturned) focusMenu();
  },
});

// ---- 要素 ----

const TAG = "konjaku-header";

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは 1 つ。親へは上がらない:
 *   themechange  明るさを選んだ。detail は { value }。当てて残すのは、画面
 */
const defineHeader = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listening = null;
    #find = (selector) => this.querySelector(selector);
    #behavior = createHeaderBehavior({
      drawStar: ({ mark, count, label }) => { this.#find("#starMark").textContent = mark; this.#find("#starCount").textContent = count; this.#find("#star").setAttribute("aria-label", label); },
      drawTheme: (theme) => { this.#find("#themeSelect").value = theme; this.#find("#theme").hidden = false; },
      isMenuOpen: () => this.isMenuOpen,
      closeMenu: () => { this.#find(".menu").open = false; },
      focusMenu: () => this.#find(".menu__btn").focus(),
      tell: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail })),
    });

    connectedCallback() {
      this.#listening = new AbortController();
      this.#find("#themeSelect").addEventListener("change", ({ target }) => this.#behavior.chooseTheme(target.value), { signal: this.#listening.signal });
    }
    disconnectedCallback() { this.#listening.abort(); }

    /** 保存した場所の件数。読めなければ null（0 件とは言わない）。 @param {number | null} count @param {string} label  読み上げる字 */
    setSavedCount(count, label) { this.#behavior.setSavedCount(count, label); }
    /** いまの明るさ。渡すまで、選ぶ口は出ない。 @param {Theme} theme */
    setTheme(theme) { this.#behavior.setTheme(theme); }
    get isMenuOpen() { return this.#find(".menu").open; }
    /** メニューを閉じる。 @param {{ isFocusReturned?: boolean }} [how]  isFocusReturned なら、開いた口へ焦点を戻す */
    closeMenu(how) { this.#behavior.closeMenu(how); }
    /** ページのどこかが押された。メニューの外なら閉じる。画面がページ全体で聞いて渡す。 @param {Node} target */
    notePointerDown(target) { if (!this.#find(".menu").contains(target)) this.#behavior.pressOutside(); }
  });
};

export { createHeaderBehavior, defineHeader };
