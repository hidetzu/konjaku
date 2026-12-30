// 「近く」の印を、地図の上に描く。渡された器の中だけを触る。
//
//   const 印 = createNearMarks(root, { label, onSelect });   root は地図と同じ大きさの器
//   印.update(KonjakuWalk.印(…));                             // null なら、しまう
//
// 散歩道の番号と点線、災害の碑（ひし形）、土地の境目（輪）。押せるのは番号だけ。
//   onSelect には、押した目印（番号・名前・場所）をそのまま渡す。選んだ番号は覚えない。
//   label は、番号の並びの読み上げの名前。
(function (g) {
  "use strict";

  const 作る = (名, 組, 親) => {
    const e = document.createElement(名);
    if (組) e.className = 組;
    親?.append(e);
    return e;
  };
  const 当たる = (a, b) => a.左 < b.右 && b.左 < a.右 && a.上 < b.下 && b.上 < a.下;
  const 四角 = (x, y, r) => ({ 左: x - r, 右: x + r, 上: y - r, 下: y + r });

  // 印の半分の大きさ（字 100% での px）。見た目（near-marks.css）に、縁のぶんを足したもの。
  const 大きさ = { 番: 12, 選: 18, 小: 7.5 };
  // 重なった碑と境目を、ずらす先（距離と、向きのずれ）。近い順で、同じ近さなら、本当の方角に近い順。
  //   遠くへ置くと、別の場所の印に見えるので、36px まで。
  const ずらす先 = [16, 20, 24, 28, 32, 36].flatMap((r) => [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8].map((k) => [r, k * Math.PI / 8]));

  g.createNearMarks = (root, { label, onSelect }) => {
    const 層 = 作る("div", "near-marks", root);
    層.hidden = true;
    // 決まった形だけを HTML で置く。外から来た字は、ここを通さない
    層.insertAdjacentHTML("beforeend", '<svg class="near-marks__line" aria-hidden="true">'
      + '<polyline class="near-marks__case"/><polyline class="near-marks__dots"/><path class="near-marks__lead"/></svg>');
    const 線 = 層.querySelectorAll("polyline"), 引き出し = 層.querySelector("path");
    const 小さい印 = 作る("div", "near-marks__small", 層);
    小さい印.setAttribute("aria-hidden", "true");     // 名前と距離は、一覧が読む
    // 番号順の一覧。並びが、そのままキーボードと読み上げの順になる
    const 並び = 作る("ol", "near-marks__list", 層);
    並び.setAttribute("aria-label", label);
    let 口 = [], 目印 = [];

    const 番号を置く = (選択, w, h) => {
      if (口.length !== 目印.length) {
        並び.replaceChildren();
        口 = 目印.map((_, i) => {
          const b = 作る("button", "near-mark", 作る("li", "", 並び));
          b.type = "button";
          作る("span", "near-mark__n", b);
          作る("span", "near-mark__name", b);
          b.addEventListener("click", () => onSelect(目印[i]));
          return b;
        });
      }
      並び.hidden = !目印.length;
      目印.forEach((m, i) => {
        const b = 口[i];
        b.children[0].textContent = m.n;
        b.children[1].textContent = m.名前;
        b.style.left = `${m.x}px`;
        b.style.top = `${m.y}px`;
        if (m.n === 選択) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
        // 地図の外の印は出さない。フォーカスが移ると、器ごと流れてしまう
        b.hidden = m.x < 0 || m.x > w || m.y < 0 || m.y > h;
      });
    };

    // 重なったら、番号 → 選んだ番号の名前 → 碑と境目（近い順） → ほかの名前 の順に残す。
    //   番号や、ほかの印と重なる碑と境目は、いちばん近い空きへずらし、本当の場所まで細い線を引く。
    //   空きが無いものだけを隠す。隠しても、一覧には在る。名前の字は、右、左の順に空いている側へ置く。
    const 重なりを除く = (選択, 近く, 避ける, w, h) => {
      const 比 = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;   // 印は rem。字を大きくした端末では、印も大きい
      const 番半 = 大きさ.番 * 比, 選半 = 大きさ.選 * 比, 小半 = 大きさ.小 * 比;
      const 見 = 目印.map((m, i) => ({ m, b: 口[i], 選: m.n === 選択 })).filter((o) => !o.b.hidden);
      for (const o of 見) { const e = o.b.children[1]; o.幅 = e.offsetWidth; o.半 = e.offsetHeight / 2; }
      const 塞 = 見.map(({ m, 選 }) => ({ 番: m.n, ...四角(m.x, m.y, 選 ? 選半 : 番半) })).concat(避ける);
      const 名を置く = ({ m, b, 選, 幅, 半 }) => {
        const 離 = (選 ? 選半 : 番半) + 5 * 比;
        const 側 = [m.x + 離, m.x - 離 - 幅].map((左) => ({ 左, 右: 左 + 幅, 上: m.y - 半, 下: m.y + 半 }));
        const i = 側.findIndex((q) => q.左 >= 0 && q.右 <= w && !塞.some((k) => k.番 !== m.n && 当たる(k, q)));
        b.classList.toggle("near-mark--left", i === 1);
        b.classList.toggle("near-mark--quiet", i < 0);
        if (i >= 0) 塞.push(側[i]);
      };
      見.filter((o) => o.選).forEach(名を置く);
      const 空き = (x, y) => {
        const q = 四角(x, y, 小半);
        return q.左 >= 0 && q.右 <= w && q.上 >= 0 && q.下 <= h && !塞.some((k) => 当たる(k, q));
      };
      const 残す = 近く.filter((s) => s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h).flatMap((s) => {
        // 本当の方角は、重なった相手から見た向き
        const 相手 = 塞.find((k) => 当たる(k, 四角(s.x, s.y, 小半)));
        const 向き = 相手 ? Math.atan2(s.y - (相手.上 + 相手.下) / 2, s.x - (相手.左 + 相手.右) / 2) : 0;
        const 所 = [[0, 0], ...ずらす先].map(([r, k]) => [s.x + r * 比 * Math.cos(向き + k), s.y + r * 比 * Math.sin(向き + k)])
          .find(([x, y]) => 空き(x, y));
        if (!所) return [];
        塞.push(四角(...所, 小半));
        return [{ ...s, x: 所[0], y: 所[1], 元: [s.x, s.y] }];
      });
      引き出し.setAttribute("d", 残す.filter((s) => s.x !== s.元[0] || s.y !== s.元[1])
        .map((s) => `M${s.元} L${s.x},${s.y}`).join(" "));
      小さい印.replaceChildren(...残す.map((s) => {
        const e = 作る("span", `near-dot near-dot--${s.種類}`);
        e.dataset.id = s.id;
        e.style.left = `${s.x}px`;
        e.style.top = `${s.y}px`;
        return e;
      }));
      見.filter((o) => !o.選).forEach(名を置く);
    };

    const update = (s) => {
      層.hidden = !s;
      if (!s) return;
      目印 = s.目印;
      const w = root.clientWidth, h = root.clientHeight;
      for (const p of 線) p.setAttribute("points", 目印.map((m) => `${m.x},${m.y}`).join(" "));
      番号を置く(s.選択, w, h);
      重なりを除く(s.選択, s.近く, s.避ける ?? [], w, h);
    };
    return { update };
  };
})(window);
