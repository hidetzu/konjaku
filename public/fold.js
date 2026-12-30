// 読み物の、押すと開く所。
//   HTML には開いた形で書く。JS が動かないときも、全文が読めるようにするため。
//   狭い幅では閉じて、見出しだけを並べる。広い幅では開いたままにする（左に目次が出る）。
//   はじめから閉じて書いてあるもの（/about）は、幅で変えない。
(() => {
  "use strict";
  const 広い = matchMedia("(min-width:68rem)");   // about.css の目次と同じ幅
  const 幅で変える = [...document.querySelectorAll("details.fold[open]")];

  // ページ内リンクの先が畳まれていたら開く。ページ内検索で開くのは、ブラウザの側がする。
  const 行き先を開く = (送る) => {
    const id = decodeURIComponent(location.hash.slice(1));
    const 先 = id && document.getElementById(id);
    if (!先) return;
    for (const d of [先.closest("details"), 先.querySelector("details")]) if (d) d.open = true;
    if (送る) 先.scrollIntoView();
  };
  const 合わせる = () => {
    for (const d of 幅で変える) {
      d.open = 広い.matches;
      d.querySelector("summary").tabIndex = 広い.matches ? -1 : 0;   // 広い幅では閉じられない
    }
    行き先を開く(true);
  };
  合わせる();
  広い.addEventListener("change", 合わせる);
  addEventListener("hashchange", () => 行き先を開く(true));
  // 同じ所へもう一度飛ぶとき、hashchange は来ない
  document.addEventListener("click", (e) => {
    if (e.target.closest?.('a[href^="#"]')) setTimeout(() => 行き先を開く(true));
  });
})();
