// 狭い幅の /saved だけが持つ動き。
//   一覧の 1 件の行き先（地図）と、合言葉の板を一覧の上に重ねること。
//   広い幅は何も変えない。控えは読まない・書かない。
(() => {
  // 切り替えの幅は brand.css / saved.html の media と同じ。
  const 幅 = matchMedia("(max-width:699.98px)");
  const 板 = document.getElementById("code"), 幕 = document.getElementById("phoneVeil");
  // 板と幕のほかは、重ねているあいだ、押すことも読み上げることもできない
  const 後ろ = [...document.body.children].filter((e) => e !== 板 && e !== 幕 && !/^(SCRIPT|LINK|STYLE)$/.test(e.tagName));

  // 板が出ていて狭い幅なら重ね、そうでなければ戻す。何度呼んでもよい。
  function 合わせる() {
    const 重ねる = 幅.matches && !板.hidden;
    幕.hidden = !重ねる;
    for (const e of 後ろ) e.inert = 重ねる;
    document.documentElement.classList.toggle("is-over", 重ねる);
    if (重ねる) { 板.setAttribute("role", "dialog"); 板.setAttribute("aria-modal", "true"); }
    else { 板.removeAttribute("role"); 板.removeAttribute("aria-modal"); }
  }

  // Esc は「閉じる」と同じ。幕を押しても閉じない（合言葉は、閉じると二度と出せない）。
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.isComposing && !幕.hidden) document.getElementById("codeClose").click();
  });

  // 幕を押しても、板からフォーカスを外さない。
  幕.addEventListener("mousedown", (e) => e.preventDefault());

  globalThis.KonjakuSavedPhone = {
    狭い: () => 幅.matches,
    板を合わせる: 合わせる,
    幅が変わったら: (f) => 幅.addEventListener("change", () => { 合わせる(); f(); }),
  };
})();
