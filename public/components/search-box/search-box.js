// 検索欄。字を打って探し、候補から 1 つを選ぶ。欄、候補の一覧、欄の下の 1 行と、その開け閉めとキーを持つ。
//   何を探すかは知らない。探すこと、待つこと、遅れた返事を捨てること、字を決めることは、使う画面が持つ。
//   要素は、画面の HTML に在る物を使う。1 行は、いつも置いておく。字と一緒に出すと、読み上げられないことがある。
//
// 環境: ブラウザ。import で読む

let count = 0;   // 一覧と候補の id が、同じ画面のほかの欄と重ならないように

// 変換に使われたキー。Safari は、確定の Enter を、変換を終えてから番号 229 で届ける
const isConverting = (event) => event.isComposing || event.keyCode === 229;

/**
 * @typedef {{ key: string, label: string }} Candidate
 * @param {HTMLFormElement} el  中に .search-box__input、.search-box__message、.search-box__list を置く
 * @param {object} parts
 * @param {(text: string) => void} parts.onSearch  前後の空きを除いた字。空なら呼ばない
 * @param {(key: string) => void} parts.onSelect  欄の字は替えない。替えるなら、画面が render で渡す
 * @param {() => void} parts.onEdit  打ち直したか、欄の Esc か空の Enter で閉じた。待っている返事は、もう要らない。外を押したときは呼ばない。閉じるのは画面
 */
const createSearchBox = (el, { onSearch, onSelect, onEdit }) => {
  const [input, message, list] = ["input", "message", "list"].map((name) => el.querySelector(`.search-box__${name}`));
  const listId = `search-box-list-${++count}`;
  let candidates = [], activeKey = null, knownText = input.value.trim();

  list.id = listId; list.tabIndex = -1;   // 送れる一覧は、何もしないと Tab で止まる
  list.setAttribute("role", "listbox");
  for (const [name, value] of [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-controls", listId], ["aria-expanded", "false"]]) input.setAttribute(name, value);

  const activeIndex = () => candidates.findIndex(({ key }) => key === activeKey);
  const isOpen = () => candidates.length > 0 || message.textContent !== "";

  // 一覧の中だけを送る。scrollIntoView は、ページまで動かす
  const scrollTo = (row) => {
    const end = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
  };
  const activate = (key) => {
    activeKey = key;
    const at = activeIndex();
    [...list.children].forEach((row, i) => row.setAttribute("aria-selected", String(i === at)));
    if (at < 0) { activeKey = null; input.removeAttribute("aria-activedescendant"); return; }
    input.setAttribute("aria-activedescendant", list.children[at].id);
    scrollTo(list.children[at]);
  };
  const createRow = ({ label }, i) => {
    const row = document.createElement("li");
    row.className = "search-box__item"; row.id = `${listId}-${i}`; row.textContent = label;
    row.setAttribute("role", "option");
    return row;
  };
  const show = (nextCandidates, nextMessage) => {
    candidates = nextCandidates;
    list.replaceChildren(...candidates.map(createRow));
    list.hidden = !candidates.length;
    input.setAttribute("aria-expanded", String(!list.hidden));
    if (message.textContent !== nextMessage) message.textContent = nextMessage;   // 同じ字を入れ直すと、もう一度読み上げる
    activate(activeKey);
  };
  const close = () => show([], "");
  const select = (key) => { close(); input.blur(); onSelect(key); };   // 焦点を外すと、スマホの文字盤が閉じる

  // スマホの文字盤の「検索」も、ここへ来る
  el.addEventListener("submit", (event) => {
    event.preventDefault();
    if (activeKey !== null) { select(activeKey); return; }
    const text = input.value.trim(), wasOpen = isOpen();
    close();
    if (text) onSearch(text); else if (wasOpen) onEdit();
  });
  input.addEventListener("input", () => {
    // 変換を確定した合図は、同じ字のまま、探し始めたあとに届くことがある。打ち直しではない
    const text = input.value.trim();
    if (text === knownText) return;
    knownText = text;
    close(); onEdit();
  });
  input.addEventListener("keydown", (event) => {
    if (isConverting(event)) return;   // 変換中の Enter では、ブラウザが submit を起こさない
    if (event.key === "Escape" && isOpen()) {
      event.preventDefault(); event.stopPropagation();   // 止めないと、欄の字が消え、ほかの物まで閉じる
      close(); onEdit();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !candidates.length) return;
    event.preventDefault();
    const at = activeIndex(), from = at < 0 && step < 0 ? 0 : at;
    activate(candidates[(from + step + candidates.length) % candidates.length].key);
  });
  list.addEventListener("mousedown", (event) => event.preventDefault());   // 押しても、送る棒をつかんでも、焦点は欄に残す
  list.addEventListener("click", (event) => {
    const at = [...list.children].indexOf(event.target.closest("[role=option]"));
    if (at >= 0) select(candidates[at].key);
  });

  return {
    /** 渡さない候補と 1 行は、閉じる。text は、渡したときだけ欄に入れる。
     *  出したまま描き直すと、選んでいる候補は、次の候補にも在れば残る。
     *  @param {{ text?: string, candidates?: Candidate[], message?: string }} content */
    render({ text, candidates: nextCandidates = [], message: nextMessage = "" }) {
      if (text !== undefined) { input.value = text; knownText = text.trim(); }
      show(nextCandidates, nextMessage);
    },
  };
};

export { createSearchBox };
globalThis.createSearchBox = createSearchBox;   // 検査が、import を外して読むための橋
