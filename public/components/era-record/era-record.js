// 写真の年代に入る、その地域の公式の記録を描く。渡された器の中だけを触る。
//
//   const 欄 = createEraRecord(root, { onRetry });
//   欄.update(KonjakuNearbyWords.記録(r));   // null なら何も残さない
//
// 「この地点の記録ではありません」を、見出しよりも先に置く。
//   見出しだけを拾って読む人にも届くよう、欄の説明にも結ぶ。
(function (g) {
  "use strict";

  const 作る = (tag, cls, 字) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (字 != null) e.textContent = 字;
    return e;
  };
  let 通し = 0;

  g.createEraRecord = (root, { onRetry } = {}) => {
    const id = `era-record-${++通し}`;

    const update = (v) => {
      const 居た = root.contains(document.activeElement);
      if (!v) { root.replaceChildren(); return; }
      const 中 = 作る("section", "era-record");
      if (v.断り.length) {
        const 断り = 作る("div", "era-record__caveat");
        断り.id = `${id}-caveat`;
        断り.append(...v.断り.map((t) => 作る("p", "", t)));
        中.setAttribute("aria-describedby", 断り.id);
        中.append(断り);
      }
      if (v.見出し) {
        const h = 作る("h3", "era-record__title", v.見出し);
        h.id = `${id}-title`;
        中.setAttribute("aria-labelledby", h.id);
        中.append(h);
      }
      if (v.項目.length) {
        const ol = 作る("ol", "era-record__items");
        ol.append(...v.項目.map((x) => {
          const li = 作る("li", "era-record__item");
          li.append(作る("b", "era-record__year", x.年), 作る("span", "era-record__text", x.文));
          return li;
        }));
        中.append(ol);
      }
      if (v.知らせ) 中.append(作る("p", "era-record__status", v.知らせ));
      if (v.調べ直す && onRetry) {
        const b = 作る("button", "era-record__retry", v.調べ直す);
        b.type = "button";
        b.addEventListener("click", () => onRetry());
        中.append(b);
      }
      if (v.出典) {
        const p = 作る("p", "era-record__cite", v.出典.前);
        const a = 作る("a", "era-record__link", v.出典.名);
        a.href = v.出典.url; a.target = "_blank"; a.rel = "noopener";
        p.append(a, v.出典.後);
        中.append(p);
      }
      root.replaceChildren(中);
      // 押していた口が描き直しで消えても、読んでいた所から外へ飛ばさない。
      if (居た) {
        const 先 = root.querySelector("button, a") ?? 中;
        if (先 === 中) 中.tabIndex = -1;
        先.focus({ preventScroll: true });
      }
    };
    return { update };
  };
})(window);
