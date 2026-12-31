// 色と字を並べた、色の意味。何の色かは知らない。
//   いくつ出すか、どの順か、字、続きを見るボタン、読めなかったときの 1 行は、使う画面が決める。
//
// 環境: ブラウザ。import で読む

/** @typedef {{ color: string, label: string, isCurrent?: boolean }} ColorRow  color は CSS の色。isCurrent の行を強める */

const createRow = ({ color, label, isCurrent = false }) => {
  const [row, swatch, text] = ["li", "i", "span"].map((tag) => document.createElement(tag));
  row.className = isCurrent ? "color-legend__row color-legend__row--current" : "color-legend__row";
  swatch.className = "color-legend__swatch"; swatch.style.background = color;
  text.textContent = label;
  row.append(swatch, text);
  return row;
};

/** @param {HTMLUListElement} el  空の物。行は、ここが作る */
const createColorLegend = (el) => ({
  /** 毎回、全部を渡す。渡した順に並べる。空なら、何も出さない。 @param {ColorRow[]} rows */
  render(rows) { el.replaceChildren(...rows.map(createRow)); },
});

export { createColorLegend };
globalThis.createColorLegend = createColorLegend;   // 検査が、import を外して読むための橋
