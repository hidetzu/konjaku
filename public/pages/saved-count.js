// 上の帯の ☆ と件数。どの画面も、ここだけが描く。
// 数えるのは、この端末の控え。どこにも送らない。控えを読めないときは、件数を言わない。

import * as KonjakuSaved from "../source/saved/saved-places.js";

const render = () => {
  const el = document.getElementById("star");
  if (!el) return;
  let savedCount = null;
  try {
    const r = KonjakuSaved.load(localStorage);
    if (r.ok) savedCount = r.list.length;
  } catch { /* 保存領域を触れない端末。件数を出さない */ }
  document.getElementById("starMark").textContent = savedCount ? "★" : "☆";
  document.getElementById("starCount").textContent = savedCount === null ? "" : String(savedCount);
  el.setAttribute("aria-label", `保存した場所${savedCount === null ? "" : ` ${savedCount} 件`}`);
};
render();
addEventListener("storage", render);    // ほかのタブで保存した
addEventListener("pageshow", render);   // 「戻る」で、前のままの画面が出た
export { render };
globalThis.KonjakuStar = { render };   // まだ globalThis から引いている側（画面の検査）のための橋
