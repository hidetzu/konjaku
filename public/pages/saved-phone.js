// 狭い幅の /saved だけが持つ動き。
//   一覧の 1 件の行き先（地図）と、合言葉の板を一覧の上に重ねること。
//   広い幅は何も変えない。控えは読まない・書かない。

// 切り替えの幅は brand.css / saved.html の media と同じ。
const narrowQuery = matchMedia("(max-width:699.98px)");
const sheet = document.getElementById("code"), scrim = document.getElementById("phoneVeil");
// 板と幕のほかは、重ねているあいだ、押すことも読み上げることもできない
const backdrop = [...document.body.children].filter((e) => e !== sheet && e !== scrim && !/^(SCRIPT|LINK|STYLE)$/.test(e.tagName));

// 板が出ていて狭い幅なら重ね、そうでなければ戻す。何度呼んでもよい。
function fit() {
  const stack = narrowQuery.matches && !sheet.hidden;
  scrim.hidden = !stack;
  for (const e of backdrop) e.inert = stack;
  document.documentElement.classList.toggle("is-over", stack);
  if (stack) { sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); }
  else { sheet.removeAttribute("role"); sheet.removeAttribute("aria-modal"); }
}

// Esc は「閉じる」と同じ。幕を押しても閉じない（docs/SPEC.md）。
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.isComposing && !scrim.hidden) document.getElementById("codeClose").click();
});

// 幕を押しても、板からフォーカスを外さない。
scrim.addEventListener("mousedown", (e) => e.preventDefault());

const isNarrow = () => narrowQuery.matches;
const onWidthChange = (f) => narrowQuery.addEventListener("change", () => { fit(); f(); });

export { isNarrow, fit as fitSheet, onWidthChange };
globalThis.KonjakuSavedPhone = { isNarrow, fitSheet: fit, onWidthChange };   // まだ import していない側のための橋
