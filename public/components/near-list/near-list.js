// 「近く」にあるものを、近い順の行で描く。渡された器の中だけを触る。
//
//   const 列 = createNearList(root, { onSelect, onRetry });
//   列.update(KonjakuNearbyWords.近く(r), 選んでいる id);   // null なら何も残さない
//
// onSelect(id) を渡したときだけ、行を押せる形にする（押しても何も起きない行を作らない）。
//   onRetry が無ければ、調べ直す口も出さない。
//   押せない形でも、選んでいる行には印を付ける（地図の印から選んだとき）。
//   選んでいる id は画面が持つ。押されたら知らせるだけで、こちらでは覚えない。
(function (g) {
  "use strict";

  const 作る = (tag, cls, 字) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (字 != null) e.textContent = 字;     // 出典の字も HTML として読ませない
    return e;
  };

  g.createNearList = (root, { onSelect, onRetry } = {}) => {
    const 行 = (it, 選択) => {
      const li = 作る("li", "near-list__item");
      const 箱 = 作る(onSelect ? "button" : "div", "near-list__row");
      if (onSelect) {
        箱.type = "button";
        箱.dataset.key = it.id;
        箱.setAttribute("aria-pressed", String(it.id === 選択));
        箱.addEventListener("click", () => onSelect(it.id));
      } else if (it.id === 選択) 箱.setAttribute("aria-current", "true");
      const 印 = 作る("span", `near-list__mark near-list__mark--${it.印}`);
      印.setAttribute("aria-hidden", "true");
      const 本文 = 作る("span", "near-list__body");
      本文.append(作る("span", "near-list__kind", it.種類), 作る("span", "near-list__name", it.名),
        ...it.説.map((t) => 作る("span", "near-list__note", t)));
      箱.append(印, 本文, 作る("span", "near-list__far", it.遠さ));
      li.append(箱);
      return li;
    };

    const update = (v, 選択 = null) => {
      if (!v) { root.replaceChildren(); return; }
      // 描き直すと押していた要素が消える。同じ行へ戻し、無くなっていれば器に留める。
      const 居た = root.contains(document.activeElement) ? document.activeElement : null;
      const key = 居た?.dataset.key;
      const 中 = 作る("div", "near-list");
      中.append(...v.断り.map((t) => 作る("p", "near-list__caveat", t)));
      if (v.項目.length) {
        const ol = 作る("ol", "near-list__items");
        ol.setAttribute("aria-label", v.見出し);
        ol.append(...v.項目.map((it) => 行(it, 選択)));
        中.append(ol);
      }
      if (v.注) 中.append(作る("p", "near-list__caveat", v.注));
      中.append(...v.知らせ.map((t) => 作る("p", "near-list__status", t)));
      if (v.調べ直す && onRetry) {
        const b = 作る("button", "near-list__retry", v.調べ直す);
        b.type = "button"; b.dataset.key = "retry";
        b.addEventListener("click", () => onRetry());
        中.append(b);
      }
      中.append(...v.出典.map((t) => 作る("p", "near-list__cite", t)));
      root.replaceChildren(中);
      if (居た) {
        const 先 = [...root.querySelectorAll("[data-key]")].find((e) => e.dataset.key === key);
        if (!先) 中.tabIndex = -1;
        (先 ?? 中).focus({ preventScroll: true });
      }
    };
    return { update };
  };
})(window);
