// 横に並べて、1 つを選ぶ列。何を選ぶ列かは知らない。選択も画面が持ち、押されても、ここでは替えない。
//   列は、親の幅まで使う。入らなければ横に送り、端の 1 つを半分見せて、続きが在ることを示す。
//
// 環境: ブラウザ。import で読む

const MIN_PER_FONT_SIZE = 3.2;   // いちばん狭い幅を、字の大きさの何倍にするか。4 桁の年と、漢字 3 字が入る

/** 1 つの幅。min は、いつも割らない */
const itemWidth = ({ width, count, min, max }) => {
  if (count * min <= width) return Math.max(min, Math.min(max, width / count));
  if (width < min * 1.5) return min;   // 1 つ半も入らない
  return width / (Math.floor(width / min - 0.5) + 0.5);
};

const createItem = (key) => {
  const button = document.createElement("button"), label = document.createElement("span"), subLabel = document.createElement("span");
  button.type = "button"; button.className = "choice__item"; button.dataset.key = key;
  subLabel.className = "choice__sub";
  button.append(label, subLabel);
  return { button, setText: (item) => {
    label.textContent = item.label;
    subLabel.textContent = item.subLabel ?? ""; subLabel.hidden = !item.subLabel;
  } };
};

// items の順に並べる。焦点の在るボタンは動かさず、ほかを前と後ろへ置く。動かすと、焦点が外れる
const arrange = (el, buttons) => {
  const present = [...el.children].filter((child) => buttons.includes(child));
  if (present.length === buttons.length && present.every((button, i) => button === buttons[i])) return;
  const at = buttons.findIndex((button) => button === document.activeElement);
  if (at < 0) { el.append(...buttons); return; }
  buttons[at].before(...buttons.slice(0, at));
  buttons[at].after(...buttons.slice(at + 1));
};

/** @param {HTMLElement} el  親の中に置いた、空の物。ボタンは、ここが作る
 *  @param {{ onSelect: (key: string) => void }} parts  選んでいる物を押し直したときも呼ぶ */
const createChoice = (el, { onSelect }) => {
  const entries = new Map();
  let shown = [], selectedButton = null, fittedWidth = null;

  // 1 つの幅。列が見えていなければ null
  const measure = () => {
    const parent = getComputedStyle(el.parentElement), own = getComputedStyle(el);
    const width = el.parentElement.clientWidth - parseFloat(parent.paddingLeft) - parseFloat(parent.paddingRight) - (el.offsetWidth - el.clientWidth);
    if (!shown.length || !el.offsetWidth || width <= 0) return null;
    const fontSize = parseFloat(getComputedStyle(shown[0]).fontSize);
    return itemWidth({ width, count: shown.length, max: parseFloat(own.getPropertyValue("--choice-item-max")),
      min: Math.max(parseFloat(own.getPropertyValue("--choice-item-min")), fontSize * MIN_PER_FONT_SIZE) });
  };
  const fit = (width) => {
    fittedWidth = width;
    if (width === null) return;
    el.style.setProperty("--choice-item-width", `${width}px`);
    // 横だけを送る。scrollIntoView は、ページまで縦に動かす
    if (selectedButton) el.scrollLeft = selectedButton.offsetLeft - (el.clientWidth - selectedButton.offsetWidth) / 2;
  };

  el.addEventListener("click", (event) => {
    const button = event.target.closest("[data-key]");
    if (button) onSelect(button.dataset.key);
  });
  // 親を見ると幅が、列を見ると字の大きさが替わったと分かる。1 つの幅が同じなら、利用者が送った所を動かさない
  const observer = new ResizeObserver(() => { const width = measure(); if (width !== fittedWidth) fit(width); });
  observer.observe(el.parentElement); observer.observe(el);

  return {
    /** 毎回、全部を渡す。selected が null か、items に無ければ、どれも選んでいない。items が空なら、列ごと隠す。
     *  @param {{ items: { key: string, label: string, subLabel?: string }[], selected: string | null }} content */
    render({ items, selected }) {
      for (const item of items) {
        if (!entries.has(item.key)) entries.set(item.key, createItem(item.key));
        entries.get(item.key).setText(item);
      }
      shown = items.map(({ key }) => entries.get(key).button);
      arrange(el, shown);
      for (const [key, { button }] of entries) {
        button.hidden = !shown.includes(button);
        button.setAttribute("aria-pressed", String(key === selected));
      }
      el.hidden = !shown.length;
      selectedButton = shown.find((button) => button.dataset.key === selected) ?? null;
      fit(measure());
    },
  };
};

export { createChoice, itemWidth };
globalThis.createChoice = createChoice;   // 検査が、import を外して読むための橋
