// 読み物の、押すと開く所。
//   利用規約の目次は、HTML には開いた形で書く。JS が動かないときも読めるようにするため。
//   狭い幅では閉じ、広い幅では開いたままにする（左に目次が出る）。
//   はじめから閉じて書いてあるもの（/about）は、幅で変えない。
(() => {
  "use strict";
  const isWide = matchMedia("(min-width:68rem)");   // about.css の目次と同じ幅
  const widthDependent = [...document.querySelectorAll("details.fold[open]")];

  // ページ内リンクの先が畳まれていたら開く。ページ内検索で開くのは、ブラウザの側がする。
  const openDestination = (send) => {
    const id = decodeURIComponent(location.hash.slice(1));
    const focusTarget = id && document.getElementById(id);
    if (!focusTarget) return;
    for (const d of [focusTarget.closest("details"), focusTarget.querySelector("details")]) if (d) d.open = true;
    if (send) focusTarget.scrollIntoView();
  };
  const fit = () => {
    for (const d of widthDependent) {
      d.open = isWide.matches;
      d.querySelector("summary").tabIndex = isWide.matches ? -1 : 0;   // 広い幅では閉じられない
    }
    openDestination(true);
  };
  fit();
  isWide.addEventListener("change", fit);
  addEventListener("hashchange", () => openDestination(true));
  // 同じ所へもう一度飛ぶとき、hashchange は来ない
  document.addEventListener("click", (e) => {
    if (e.target.closest?.('a[href^="#"]')) setTimeout(() => openDestination(true));
  });
})();
