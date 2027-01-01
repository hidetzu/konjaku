// 上の帯を、画面につなぐ。どの画面も、初めに 1 回だけ呼ぶ。
//   件数を控えから数えて渡す。ページ全体の押しと Esc を聞いて、メニューを閉じる。選ばれた明るさを、当てて残す。
//   数えるのは、この端末の控え。どこにも送らない。
//
// 環境: 呼ぶのは、ブラウザだけ
import { defineHeader } from "../components/header/header.js";
import { formatMessage } from "../text/format-message.js";
import { findEscape } from "./escape-key.js";

const LANGUAGE = "ja";

/**
 * @param {HTMLElement} header
 * @param {object} parts
 * @param {{ load: () => { ok: boolean, list: object[] }, watch: (onChange: () => void) => void }} parts.savedPlaces
 * @param {(theme: string) => void} parts.writeTheme
 * @returns {{ drawSavedCount: () => void }}  この画面が控えを変えたら呼ぶ。ほかのタブが変えた知らせは、変えたタブには来ない
 */
const connectHeader = (header, { savedPlaces, writeTheme }) => {
  defineHeader();
  const drawSavedCount = () => {
    const { ok, list } = savedPlaces.load(), count = ok ? list.length : null;
    header.setSavedCount(count, formatMessage(count === null ? { key: "savedPlaces.link" } : { key: "savedPlaces.linkWithCount", values: { count: String(count) } }, LANGUAGE));
  };
  drawSavedCount();
  savedPlaces.watch(drawSavedCount);
  addEventListener("pageshow", drawSavedCount);   // 「戻る」で、前のままの画面が出た

  document.addEventListener("pointerdown", ({ target }) => header.notePointerDown(target));
  document.addEventListener("keydown", ({ key }) => {
    if (key !== "Escape" || !header.isMenuOpen) return;
    // ここが持つのはメニューだけ。ほかに開いている物は、その画面が閉じる
    const { close, focus } = findEscape({ open: ["menu"], focused: null });
    if (close.includes("menu")) header.closeMenu({ isFocusReturned: focus === "menu" });
  });

  const root = document.documentElement;
  header.setTheme(root.dataset.theme ?? "auto");   // 描く前に、もう当ててある
  header.addEventListener("themechange", ({ detail: { value } }) => {
    writeTheme(value);
    if (value === "auto") delete root.dataset.theme; else root.dataset.theme = value;
  });
  return { drawSavedCount };
};

export { connectHeader };
