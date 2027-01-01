// 選んだ明るさを、端末に残す口。読んで当てるのは、描く前に動く script（鍵は同じ）。どこにも送らない。
//
// 環境: ブラウザ。読むのは画面の入口だけ

const KEY = "konjaku:theme";

/** @param {"auto" | "light" | "dark"} theme */
const writeTheme = (theme) => {
  try { localStorage.setItem(KEY, theme); } catch { /* 残せなくても、この画面では効く */ }
};

export { writeTheme };
