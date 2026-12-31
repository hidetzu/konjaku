// カードの段に、字を入れる。何のカードかは知らない。段は、画面の HTML に在る物を使い、並びも HTML が決める。
//   読み上げ、開け閉め、遅れて届いた返事を捨てることは、使う画面が持つ。
//
// 環境: ブラウザ。import で読む

const SLOTS = ["label", "title", "text", "detail", "note"];

const createKeep = (text) => {
  const el = document.createElement("span");
  el.className = "card__keep"; el.textContent = text;
  return el;
};

/** @param {HTMLElement} el  中に、要る段だけを .card__label のように置く */
const createCard = (el) => {
  const slots = Object.fromEntries(SLOTS.map((name) => [name, el.querySelector(`.card__${name}`)]));

  return {
    /** 毎回、全部を渡す。渡さない段は隠れ、前の字は残らない。段の class と属性には触らない。
     *  置いていない段に字を渡すと、何も替えずに例外を出す。黙って捨てると、答えの限界が消えても気づけない。
     *  @param {object} content
     *  @param {string} [content.label]  資料の名
     *  @param {string | string[]} [content.title]  並びで渡すと、2 つめから後ろは、それぞれ途中で折り返さない
     *  @param {string} [content.text]
     *  @param {string} [content.detail]
     *  @param {string} [content.note]  答えの限界 */
    render(content) {
      const pieces = Object.fromEntries(Object.entries(content).map(([name, value]) => [name, [value ?? ""].flat()]));
      const missing = Object.keys(pieces).filter((name) => pieces[name].some(Boolean) && !slots[name]);
      if (missing.length) throw new Error(`card has no slot: ${missing.join(", ")}`);
      for (const name of SLOTS) {
        const slot = slots[name], [first = "", ...keeps] = pieces[name] ?? [];
        if (!slot) continue;
        slot.replaceChildren(first, ...keeps.filter(Boolean).map(createKeep));
        slot.hidden = !slot.textContent;
      }
    },
  };
};

export { createCard };
globalThis.createCard = createCard;   // 検査が、import を外して読むための橋
