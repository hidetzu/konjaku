// 検索欄 <konjaku-search-box>。字を打って探し、候補から 1 つを選ぶ。欄、候補の一覧、欄の下の 1 行と、その開け閉めとキーを持つ。
//   何を探すかは知らない。探すこと、待つこと、遅れた返事を捨てること、字を決めることは、使う画面が持つ。
//   中は 2 つ。振る舞い（何を出し、何を選んでいるか。DOM を知らない）と、要素（DOM に触るのはここだけ。決めない）。
//
// 使い方: 画面の初めに defineSearchBox() を 1 回呼ぶ。欄と一覧は、画面の HTML に在る物を使う。頼むのはメソッド、知らせるのはイベント
//   <konjaku-search-box><form class="search-box" role="search">
//     <input class="search-box__input" type="search">
//     <div class="search-box__drop"><p class="search-box__message" role="status"></p><ul class="search-box__list" hidden></ul></div>
//   </form></konjaku-search-box>
//   1 行は、いつも置いておく。字と一緒に出すと、読み上げられないことがある。
// 環境: import は、ブラウザと Node。defineSearchBox は、ブラウザだけ

/** @typedef {{ key: string, label: string }} Candidate */

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {object} ports.view
 * @param {(content: { candidates: Candidate[], message: string }) => void} ports.view.draw
 * @param {(at: number) => void} ports.view.drawActive  選んでいる候補の番目。無ければ -1
 * @param {(text: string) => void} ports.view.setText
 * @param {() => void} ports.view.blur
 * @param {(type: "ask" | "choose" | "edit", detail?: object) => void} ports.tell
 */
const createSearchBoxBehavior = ({ view, tell }) => {
  let candidates = [], message = "", activeKey = null, knownText = "";

  const activeIndex = () => candidates.findIndex(({ key }) => key === activeKey);
  const isOpen = () => candidates.length > 0 || message !== "";
  const activate = (key) => {
    activeKey = key;
    const at = activeIndex();
    if (at < 0) activeKey = null;
    view.drawActive(at);
  };
  const show = (nextCandidates, nextMessage) => {
    candidates = nextCandidates; message = nextMessage;
    view.draw({ candidates, message });
    activate(activeKey);
  };
  const close = () => show([], "");
  const choose = (key) => { close(); view.blur(); tell("choose", { key }); };   // 焦点を外すと、スマホの文字盤が閉じる

  return {
    /** 画面に付いた。欄に在る字は、打ち直しと見ない。 */
    start(text) { knownText = text.trim(); },
    render({ text, candidates: nextCandidates = [], message: nextMessage = "" }) {
      if (text !== undefined) { view.setText(text); knownText = text.trim(); }
      show(nextCandidates, nextMessage);
    },
    close,
    submit(typed) {
      if (activeKey !== null) { choose(activeKey); return; }
      const text = typed.trim(), wasOpen = isOpen();
      close();
      if (text) tell("ask", { text }); else if (wasOpen) tell("edit");
    },
    edit(typed) {
      // 変換を確定した合図は、同じ字のまま、探し始めたあとに届くことがある。打ち直しではない
      const text = typed.trim();
      if (text === knownText) return;
      knownText = text;
      close(); tell("edit");
    },
    /** @returns {{ isTaken: boolean, isStopped: boolean }}  isTaken なら、ブラウザに任せない。isStopped なら、外へも渡さない */
    pressKey({ key, isConverting }) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[key];
      if (isConverting) return { isTaken: false, isStopped: false };   // 変換中の Enter では、ブラウザが submit を起こさない
      if (key === "Escape" && isOpen()) { close(); tell("edit"); return { isTaken: true, isStopped: true }; }   // 渡すと、欄の字が消え、ほかの物まで閉じる
      if (!step || !candidates.length) return { isTaken: false, isStopped: false };
      const at = activeIndex(), from = at < 0 && step < 0 ? 0 : at;
      activate(candidates[(from + step + candidates.length) % candidates.length].key);
      return { isTaken: true, isStopped: false };
    },
    pressRow(at) { if (candidates[at]) choose(candidates[at].key); },
  };
};

// ---- 要素 ----

const TAG = "konjaku-search-box";
let count = 0;   // 一覧と候補の id が、同じ画面のほかの欄と重ならないように

// 変換に使われたキー。Safari は、確定の Enter を、変換を終えてから番号 229 で届ける
const isConverting = (event) => event.isComposing || event.keyCode === 229;
const createRow = ({ label }, id) => {
  const row = document.createElement("li");
  row.className = "search-box__item"; row.id = id; row.textContent = label;
  row.setAttribute("role", "option");
  return row;
};
// 一覧の中だけを送る。scrollIntoView は、ページまで動かす
const scrollTo = (list, row) => {
  const end = row.offsetTop + row.offsetHeight;
  if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
  else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
};

/**
 * 要素を登録する。2 回呼んでもよい。
 * イベントは、どれも親へは上がらない。search と select は、中の欄がブラウザの合図として上げてくるので、名に使わない:
 *   ask     探してほしい。detail は { text }。前後の空きを除いた字。空なら出ない
 *   choose  候補を選んだ。detail は { key }。欄の字は替えない。替えるなら、画面が render で渡す
 *   edit    打ち直したか、欄の Esc か空の Enter で閉じた。待っている返事は、もう要らない。画面が閉じたときは出ない
 */
const defineSearchBox = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #listId = `search-box-list-${++count}`;
    #listening = null;
    #find = (name) => this.querySelector(`.search-box__${name}`);
    #behavior = createSearchBoxBehavior({ tell: (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail })),
      view: {
        draw: (content) => this.#draw(content),
        drawActive: (at) => this.#drawActive(at),
        setText: (text) => { this.#find("input").value = text; },
        blur: () => this.#find("input").blur(),
      } });

    connectedCallback() {
      this.#listening = new AbortController();
      const behavior = this.#behavior, input = this.#find("input"), list = this.#find("list");
      const listen = (el, type, run) => el.addEventListener(type, run, { signal: this.#listening.signal });
      list.id = this.#listId; list.tabIndex = -1;   // 送れる一覧は、何もしないと Tab で止まる
      list.setAttribute("role", "listbox");
      for (const [name, value] of [["role", "combobox"], ["aria-autocomplete", "list"], ["aria-controls", list.id], ["aria-expanded", String(!list.hidden)]]) input.setAttribute(name, value);

      listen(this, "submit", (event) => { event.preventDefault(); behavior.submit(input.value); });   // スマホの文字盤の「検索」も、ここへ来る
      listen(input, "input", () => behavior.edit(input.value));
      listen(input, "keydown", (event) => {
        const { isTaken, isStopped } = behavior.pressKey({ key: event.key, isConverting: isConverting(event) });
        if (isTaken) event.preventDefault();
        if (isStopped) event.stopPropagation();
      });
      listen(list, "mousedown", (event) => event.preventDefault());   // 押しても、送る棒をつかんでも、焦点は欄に残す
      listen(list, "click", ({ target }) => behavior.pressRow([...list.children].indexOf(target.closest("[role=option]"))));
      behavior.start(input.value);
    }
    disconnectedCallback() { this.#listening.abort(); }

    /** 渡さない候補と 1 行は、閉じる。text は、渡したときだけ欄に入れる。
     *  出したまま描き直すと、選んでいる候補は、次の候補にも在れば残る。
     *  @param {{ text?: string, candidates?: Candidate[], message?: string }} content */
    render(content) { this.#behavior.render(content); }
    /** ページのどこかを押した。欄と一覧の外なら閉じる。画面がページ全体で聞いて渡す。 @param {Node} target */
    notePointerDown(target) { if (!this.contains(target)) this.#behavior.close(); }

    #draw({ candidates, message }) {
      const input = this.#find("input"), line = this.#find("message"), list = this.#find("list");
      list.replaceChildren(...candidates.map((candidate, i) => createRow(candidate, `${this.#listId}-${i}`)));
      list.hidden = !candidates.length;
      input.setAttribute("aria-expanded", String(!list.hidden));
      if (line.textContent !== message) line.textContent = message;   // 同じ字を入れ直すと、もう一度読み上げる
    }
    #drawActive(at) {
      const input = this.#find("input"), list = this.#find("list"), rows = [...list.children];
      rows.forEach((row, i) => row.setAttribute("aria-selected", String(i === at)));
      if (at < 0) { input.removeAttribute("aria-activedescendant"); return; }
      input.setAttribute("aria-activedescendant", rows[at].id);
      scrollTo(list, rows[at]);
    }
  });
};

export { createSearchBoxBehavior, defineSearchBox };
