// 上の帯の ☆ と件数。どの画面も、ここだけが描く。
// 数えるのは、この端末の控え。どこにも送らない。控えを読めないときは、件数を言わない。
(function (g) {
  "use strict";
  const 描く = () => {
    const el = document.getElementById("star");
    if (!el) return;
    let 件 = null;
    try {
      const r = KonjakuSaved.load(localStorage);
      if (r.ok) 件 = r.list.length;
    } catch { /* 保存領域を触れない端末。件数を出さない */ }
    document.getElementById("starMark").textContent = 件 ? "★" : "☆";
    document.getElementById("starCount").textContent = 件 === null ? "" : String(件);
    el.setAttribute("aria-label", `保存した場所${件 === null ? "" : ` ${件} 件`}`);
  };
  描く();
  addEventListener("storage", 描く);    // ほかのタブで保存した
  addEventListener("pageshow", 描く);   // 「戻る」で、前のままの画面が出た
  g.KonjakuStar = { 描く };
})(globalThis);
