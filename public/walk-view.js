// 散歩道を、渡された器に描く。計算と字は walk.js。
//
//   createWalkMarks(root, { onSelect })            番号の印と点線。root は地図と同じ大きさの器
//   createWalkCard(root, { onSelect, onClose })    押した目印の中身。root は板の中の器
//   createWalkEntry(root, { onOpen, onClose })     帯のすぐ上の 1 行。root は、その置き場
//
// どれも update(state) を受けて描くだけ。地図・URL・通信には触らない。どれを選んでいるかも持たない。
//   state は KonjakuWalk.印(…)・中身(…)・入口(…) の返り。null を渡すと、しまう。
(function (g) {
  "use strict";

  const 作る = (名, 組, 親) => {
    const e = document.createElement(名);
    if (組) e.className = 組;
    親?.append(e);
    return e;
  };

  g.createWalkMarks = (root, { onSelect }) => {
    const 層 = 作る("div", "walk-marks", root);
    層.hidden = true;
    層.innerHTML = '<svg class="walk-marks__line" aria-hidden="true">'
      + '<polyline class="walk-marks__case"/><polyline class="walk-marks__dots"/></svg>';
    const 線 = 層.querySelectorAll("polyline");
    // 番号順の一覧。並びが、そのままキーボードと読み上げの順になる
    const 並び = 作る("ol", "walk-marks__list", 層);
    let 口 = [], 目印 = [];

    // 印どうしが重なる縮尺では、上に載っているほうではなく、押した所に近いほうを選ぶ
    const 近いほう = (e, n) => {
      if (!e.detail) return n;                         // キーボードで押した
      const r = 層.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const d = (m) => Math.hypot(m.x - x, m.y - y);
      return 目印.reduce((a, b) => (d(b) < d(a) ? b : a)).n;
    };

    // 名前の字は、右、左の順に、ほかの番号と字に重ならない側へ置く。選んでいる目印から先に決める。
    //   どちらも重なるなら、字だけ見せない（番号と読み上げの名前は残り、選んだ目印の名前は板にも在る）
    const 名を置く = (選択, w) => {
      const 見 = 目印.map((m, i) => ({ m, b: 口[i], 選: m.n === 選択 })).filter((o) => !o.b.hidden);
      for (const o of 見) { const e = o.b.children[1]; o.幅 = e.offsetWidth; o.半 = e.offsetHeight / 2; o.離 = o.選 ? 28 : 20; }
      const 塞 = 見.map(({ m, 選 }) => { const r = 選 ? 22 : 15; return { 番: m.n, 左: m.x - r, 右: m.x + r, 上: m.y - r, 下: m.y + r }; });
      for (const o of 見.sort((a, b) => b.選 - a.選 || a.m.n - b.m.n)) {
        const { m, 幅, 半, 離 } = o;
        const 側 = [m.x + 離, m.x - 離 - 幅].map((左) => ({ 左, 右: 左 + 幅, 上: m.y - 半, 下: m.y + 半 }));
        const i = 側.findIndex((q) => q.左 >= 0 && q.右 <= w
          && !塞.some((k) => k.番 !== m.n && k.左 < q.右 && q.左 < k.右 && k.上 < q.下 && q.上 < k.下));
        o.b.classList.toggle("walk-mark--left", i === 1);
        o.b.classList.toggle("walk-mark--quiet", i < 0);
        if (i >= 0) 塞.push(側[i]);
      }
    };

    const update = (s) => {
      層.hidden = !s;
      if (!s) return;
      目印 = s.目印;
      並び.setAttribute("aria-label", s.読み);
      if (口.length !== 目印.length) {
        並び.replaceChildren();
        口 = 目印.map((m) => {
          const b = 作る("button", "walk-mark", 作る("li", "", 並び));
          b.type = "button";
          作る("span", "walk-mark__n", b);
          作る("span", "walk-mark__name", b);
          b.addEventListener("click", (e) => onSelect(近いほう(e, m.n)));
          return b;
        });
      }
      for (const p of 線) p.setAttribute("points", 目印.map((m) => `${m.x},${m.y}`).join(" "));
      const w = root.clientWidth, h = root.clientHeight;
      目印.forEach((m, i) => {
        const b = 口[i];
        b.children[0].textContent = m.n;
        b.children[1].textContent = m.名前;
        b.style.left = `${m.x}px`;
        b.style.top = `${m.y}px`;
        if (m.n === s.選択) b.setAttribute("aria-current", "step");
        else b.removeAttribute("aria-current");
        // 地図の外の印は出さない。フォーカスが移ると、器ごと流れてしまう。順にたどるのは板の「次は」
        b.hidden = m.x < 0 || m.x > w || m.y < 0 || m.y > h;
      });
      名を置く(s.選択, w);
    };
    return { update };
  };

  g.createWalkCard = (root, { onSelect, onClose }) => {
    const 板 = 作る("section", "walk-card", root);
    板.hidden = true;
    const 頭 = 作る("div", "walk-card__top", 板);
    const 題 = 作る("div", "walk-card__title", 頭);
    const 道 = 作る("p", "walk-card__walk", 題), 名 = 作る("h2", "walk-card__name", 題);
    const 閉じる = 作る("button", "walk-card__close", 頭);
    閉じる.type = "button";
    閉じる.textContent = "×";
    閉じる.addEventListener("click", () => onClose());
    // 読み上げるのは、番号と名前だけ。板ごと読むと、答えが届くたびに全部読み直される
    名.setAttribute("aria-live", "polite");
    const 行 = Object.entries({ label: "label", head: "head", 一言: "one", 断り: "note" })
      .map(([k, 組]) => [k, 作る("p", `walk-card__${組}`, 板)]);
    const 口 = 作る("div", "walk-card__nav", 板);
    const 前 = 作る("button", "walk-card__prev", 口), 次 = 作る("button", "walk-card__next", 口);
    前.type = 次.type = "button";
    const 出典 = 作る("p", "walk-card__cite", 板);
    const 続き = 作る("details", "walk-card__more", 板);
    const 続きの口 = 作る("summary", "", 続き), 続きの中 = 作る("div", "", 続き);
    let いま = null;
    前.addEventListener("click", () => onSelect(いま.前.n));
    次.addEventListener("click", () => onSelect(いま.次.n));

    const 書く = (e, t) => { if (e.textContent !== (t ?? "")) e.textContent = t ?? ""; e.hidden = !t; };
    const update = (s) => {
      // 目印が替わったら畳む。前の目印の続きを開いたままにしない
      if (!s || !いま || s.n !== いま.n || s.道 !== いま.道) 続き.open = false;
      いま = s;
      板.hidden = !s;
      if (!s) return;
      書く(道, `${s.道}　${s.何番目}　${s.順番}`);
      閉じる.setAttribute("aria-label", s.閉じる);
      書く(名, `${s.n}　${s.名前}`);
      for (const [k, e] of 行) 書く(e, s.はじめ[k]);
      続き.hidden = !s.もう少し.行.length;
      続きの口.textContent = s.もう少し.口;
      続きの中.replaceChildren(...s.もう少し.行.map((t) => {
        const p = 作る("p", "walk-card__note");
        p.textContent = t;
        return p;
      }));
      // 「前」が消えるとき、そこに居た人を「次は」へ移す
      if (!s.前 && document.activeElement === 前) 次.focus();
      書く(前, s.前?.字);
      if (s.前) 前.setAttribute("aria-label", s.前.読み);
      書く(次, s.次.字);
      書く(出典, s.出典);
    };
    return { update };
  };

  g.createWalkEntry = (root, { onOpen, onClose }) => {
    const 口 = 作る("button", "walk-entry", root), 文 = 作る("p", "walk-entry walk-entry--text", root);
    口.type = "button";
    口.hidden = 文.hidden = true;
    let いま = null;
    口.addEventListener("click", () => (いま.する === "open" ? onOpen(いま.道, いま.n) : onClose()));
    const update = (s) => {
      いま = s;
      口.hidden = !s?.する;
      文.hidden = !s || !!s.する;
      口.textContent = 口.hidden ? "" : s.字;
      文.textContent = 文.hidden ? "" : s.字;
    };
    return { update };
  };
})(window);
