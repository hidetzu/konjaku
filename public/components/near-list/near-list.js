// 「近く」にあるものを、近い順の行で描く。渡された器の中だけを触る。
//
//   const 列 = createNearList(root, { onSelect, onRetry });
//   列.update(KonjakuNearbyWords.nearby(r), 選んでいる id);   // null なら何も残さない
//
// onSelect(id) を渡したときだけ、行を押せる形にする（押しても何も起きない行を作らない）。
//   onRetry が無ければ、調べ直す口も出さない。
//   押せない形でも、選んでいる行には印を付ける（地図の印から選んだとき）。
//   選んでいる id は画面が持つ。押されたら知らせるだけで、こちらでは覚えない。
(function (g) {
  "use strict";

  const create = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;     // 出典の字も HTML として読ませない
    return e;
  };

  g.createNearList = (root, { onSelect, onRetry } = {}) => {
    const createRow = (it, selection) => {
      const li = create("li", "near-list__item");
      const box = create(onSelect ? "button" : "div", "near-list__row");
      if (onSelect) {
        box.type = "button";
        box.dataset.key = it.id;
        box.setAttribute("aria-pressed", String(it.id === selection));
        box.addEventListener("click", () => onSelect(it.id));
      } else if (it.id === selection) box.setAttribute("aria-current", "true");
      const mark = create("span", `near-list__mark near-list__mark--${it.mark}`);
      mark.setAttribute("aria-hidden", "true");
      const body = create("span", "near-list__body");
      body.append(create("span", "near-list__kind", it.kind), create("span", "near-list__name", it.name),
        ...it.explanation.map((t) => create("span", "near-list__note", t)));
      box.append(mark, body, create("span", "near-list__far", it.distanceText));
      li.append(box);
      return li;
    };

    const update = (v, selection = null) => {
      if (!v) { root.replaceChildren(); return; }
      // 描き直すと押していた要素が消える。同じ行へ戻し、無くなっていれば器に留める。
      const hadFocus = root.contains(document.activeElement) ? document.activeElement : null;
      const key = hadFocus?.dataset.key;
      const listEl = create("div", "near-list");
      listEl.append(...v.note.map((t) => create("p", "near-list__caveat", t)));
      if (v.items.length) {
        const ol = create("ol", "near-list__items");
        ol.setAttribute("aria-label", v.heading);
        ol.append(...v.items.map((it) => createRow(it, selection)));
        listEl.append(ol);
      }
      if (v.remark) listEl.append(create("p", "near-list__caveat", v.remark));
      listEl.append(...v.notice.map((t) => create("p", "near-list__status", t)));
      if (v.retry && onRetry) {
        const b = create("button", "near-list__retry", v.retry);
        b.type = "button"; b.dataset.key = "retry";
        b.addEventListener("click", () => onRetry());
        listEl.append(b);
      }
      listEl.append(...v.credit.map((t) => create("p", "near-list__cite", t)));
      root.replaceChildren(listEl);
      if (hadFocus) {
        const focusTarget = [...root.querySelectorAll("[data-key]")].find((e) => e.dataset.key === key);
        if (!focusTarget) listEl.tabIndex = -1;
        (focusTarget ?? listEl).focus({ preventScroll: true });
      }
    };
    return { update };
  };
})(window);
