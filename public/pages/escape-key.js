// Esc で何を閉じ、焦点をどこへ戻すか。順と戻り先の正本は、ここ 1 つ。
//   閉じること、焦点を動かすことは、画面がする。無い物は渡さなければよいので、メニューだけの画面でも同じ物を使う。
//
// 環境: ブラウザと Node。import で読む

/**
 * @typedef {"credit" | "menu" | "classList" | "panel" | "candidates"} Layer
 *   出典、メニュー、色の一覧、狭い幅で上げた説明、検索の候補
 * @typedef {{ close: Layer[], focus: Layer | null, preventsDefault: boolean }} EscapeResult
 *   focus は、開いた口へ焦点を戻す物。null なら動かさない。色の一覧の口が見えなければ、答えの板へ
 *   preventsDefault は、ブラウザの動き（検索の欄の字が消える）を止めるか
 */

const LAYERS = ["credit", "menu", "classList", "panel", "candidates"];

/**
 * @param {{ open: Layer[], focused: Layer | "search" | null }} now  focused は、焦点を中に持つ物か、検索の欄
 * @returns {EscapeResult}
 */
const findEscape = ({ open, focused }) => {
  const unknown = open.filter((layer) => !LAYERS.includes(layer));
  if (unknown.length) throw new RangeError(`知らない物: ${unknown.join()}`);
  const isOpen = (layer) => open.includes(layer), isListOpen = isOpen("classList");
  const close = ["credit", "menu", "classList"].filter(isOpen);
  // 説明は、色の一覧と検索に譲る。候補は、Esc では閉じない
  if (isOpen("panel") && !isListOpen && !isOpen("candidates") && focused !== "search") close.push("panel");
  // 色の一覧は、中に居た人だけを戻す。先に閉じた物へ焦点が移っていれば、もう中に居ない
  const returning = close.filter((layer) => layer !== "classList" || (focused === "classList" && close[0] === "classList"));
  return { close, focus: returning.at(-1) ?? null, preventsDefault: isListOpen };
};

export { findEscape };
globalThis.KonjakuEscapeKey = { findEscape };   // 検査が、import を外して読むための橋
