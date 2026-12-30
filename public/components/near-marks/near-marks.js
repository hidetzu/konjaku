// 「近く」の印を、地図の上に描く。渡された器の中だけを触る。
//
//   const 印 = createNearMarks(root, { label, onSelect });   root は地図と同じ大きさの器
//   印.update(KonjakuWalk.印(…));                             // null なら、しまう。返りは、名を出している目印
//
// 「地図」と広い幅で出す、土地の境目の輪もこれで描く（目印を 0 個で渡す）。
//
// 散歩道の番号と点線、災害の碑（ひし形）、土地の境目（輪）。
//   押しを受けるのは番号だけ。碑と輪は 印たち() で場所を返し、何を押したかは使う側が見分ける。
//   浮くもの（検索欄や出典の四角。無くてもよい）を渡すと、ずらす印を、その裏へは置かない。
//   onSelect には、押した目印（番号・名前・場所）をそのままと、押した点 { x, y } を渡す（キーボードで押したら、点は null）。選んだ番号は覚えない。
//   label は、番号の並びの読み上げの名前。
(function (g) {
  "use strict";

  const 作る = (名, 組, 親) => {
    const e = document.createElement(名);
    if (組) e.className = 組;
    親?.append(e);
    return e;
  };
  // 印の説明に置く、押せない見本。形と色は、地図の印と同じ組から来る。種類は 印たち() と同じ
  g.createNearMarkSample = (kind) => {
    const e = 作る("span", "near-sample");
    e.setAttribute("aria-hidden", "true");
    作る("span", kind === "stop" ? "near-mark__n" : `near-dot near-dot--${kind}`, e);
    return e;
  };

  const 当たる = (a, b) => a.左 < b.右 && b.左 < a.右 && a.上 < b.下 && b.上 < a.下;
  const 四角 = (x, y, r) => ({ 左: x - r, 右: x + r, 上: y - r, 下: y + r });

  // 印の半分の大きさ（字 100% での px）。見た目（near-marks.css）に、縁のぶんを足したもの。
  const 大きさ = { 番: 12, 選: 18, 小: 7.5 };
  // 重なった碑と境目を、ずらす先（本当の場所からの、距離と向き）。遠くへ置くと別の場所の印に見えるので、48px まで。
  const ずらす先 = Array.from({ length: 19 }, (_, i) => 12 + i * 2)
    .flatMap((r) => Array.from({ length: 32 }, (_, k) => [r, r * Math.cos(k * Math.PI / 16), r * Math.sin(k * Math.PI / 16)]));
  // 一覧は「北へ 10m」と言う。ずらした印が別の方角に見えないように、「ここ」から見た方角のずれは 45 度まで。
  //   言う方角は 8 つに丸めてあるので、丸めた方角からも 45 度を超えさせない。
  const 八分 = Math.PI / 4;
  const 向き = (から, x, y) => Math.atan2(y - から[1], x - から[0]);
  const 開き = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  // 引き出しの線の始まり。本当の場所が「ここ」の丸の中なら、丸の縁から引く。丸の中へ線を入れると、印が割れて見える。
  //   丸 は { 左, 右, 上, 下 }。縁の外の細い影のぶん、1.5px 離す。
  const 線の始まり = ([x, y], [X, Y], 丸) => {
    const r = (丸.右 - 丸.左) / 2 + 1.5, px = x - (丸.左 + 丸.右) / 2, py = y - (丸.上 + 丸.下) / 2, dx = X - x, dy = Y - y;
    const a = dx * dx + dy * dy, b = px * dx + py * dy, 中 = b * b - a * (px * px + py * py - r * r);
    const t = 中 > 0 ? (-b + Math.sqrt(中)) / a : 0;       // 線が、丸を出ていく所
    return t > 0 && t < 1 ? [x + dx * t, y + dy * t] : [x, y];
  };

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
    let 口 = [], 目印 = [], 残した = [];

    // いま見えている印。{ 種類: "stop" | "monument" | "border", id, x, y, 目印?, button? }。x・y は root の左上から
    const 印たち = () => (層.hidden ? [] : [
      ...目印.map((m, i) => ({ 種類: "stop", id: m.n, x: m.x, y: m.y, 目印: m, button: 口[i] })).filter((s) => !s.button.hidden),
      ...残した.map(({ id, 種類, x, y }) => ({ 種類, id, x, y }))]);
    const 番号を押した = (i, e) => {
      const r = root.getBoundingClientRect();
      onSelect(目印[i], e.detail ? { x: e.clientX - r.left, y: e.clientY - r.top } : null);   // detail 0 は、キーボードの押し
    };

    const 番号を置く = (選択, w, h) => {
      if (口.length !== 目印.length) {
        並び.replaceChildren();
        口 = 目印.map((_, i) => {
          const b = 作る("button", "near-mark", 作る("li", "", 並び));
          b.type = "button";
          作る("span", "near-mark__n", b);
          作る("span", "near-mark__name", b);
          b.addEventListener("click", (e) => 番号を押した(i, e));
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

    // 近くて、「ここ」から見た方角が本当に近い所から順に、空きを探す。
    const ずらす所 = (s, ここ, 比, 空き) => {
      const 元 = 向き(ここ, s.x, s.y), 言う = Math.round(元 / 八分) * 八分;
      const 重なる = Math.hypot(s.x - ここ[0], s.y - ここ[1]) < 1;      // 「ここ」そのものには、方角が無い
      return ずらす先.map(([r, x, y]) => {
        const 所 = [s.x + x * 比, s.y + y * 比], 先 = 向き(ここ, ...所), ずれ = 重なる ? 0 : 開き(先, 元);
        return { 所, 可: 重なる || (ずれ <= 八分 && 開き(先, 言う) <= 八分), 悪さ: r + 8 * ずれ / 八分 };
      }).filter((c) => c.可).sort((a, b) => a.悪さ - b.悪さ).find((c) => 空き(...c.所))?.所;
    };

    // 重なったら、番号 → 選んだ番号の名前 → 碑と境目（近い順） → ほかの名前 の順に残す。
    //   番号や、ほかの印と重なる碑と境目は、近い空きへずらし、本当の場所まで細い線を引く。
    //   空きが無いものだけを隠す。隠しても、一覧には在る。名前の字は、右、左の順に空いている側へ置く。
    const 重なりを除く = (選択, 近く, 避ける, 浮くもの, ここ, w, h) => {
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
      // ずらす先は、地図に浮く検索欄や出典の裏を後回しにする。ずらさない印は、裏に入っても本当の場所のまま
      const 見える空き = (x, y) => 空き(x, y) && !浮くもの.some((k) => 当たる(k, 四角(x, y, 小半)));
      const 残す = 近く.filter((s) => s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h).flatMap((s) => {
        const 所 = 空き(s.x, s.y) ? [s.x, s.y] : ずらす所(s, ここ, 比, 見える空き) ?? ずらす所(s, ここ, 比, 空き);
        if (!所) return [];
        塞.push(四角(...所, 小半));
        return [{ ...s, x: 所[0], y: 所[1], 元: [s.x, s.y] }];
      });
      残した = 残す;
      const 丸 = 避ける.find((k) => k.丸);
      引き出し.setAttribute("d", 残す.filter((s) => s.x !== s.元[0] || s.y !== s.元[1])
        .map((s) => `M${丸 ? 線の始まり(s.元, [s.x, s.y], 丸) : s.元} L${s.x},${s.y}`).join(" "));
      小さい印.replaceChildren(...残す.map((s) => {
        const e = 作る("span", `near-dot near-dot--${s.種類}`);
        e.dataset.id = s.id;
        e.style.left = `${s.x}px`;
        e.style.top = `${s.y}px`;
        return e;
      }));
      見.filter((o) => !o.選).forEach(名を置く);
      return 見.filter((o) => !o.b.classList.contains("near-mark--quiet")).map((o) => o.m);
    };

    const update = (s) => {
      層.hidden = !s;
      if (!s) { 小さい印.replaceChildren(); return []; }
      目印 = s.目印;
      const w = root.clientWidth, h = root.clientHeight;
      for (const p of 線) p.setAttribute("points", 目印.map((m) => `${m.x},${m.y}`).join(" "));
      番号を置く(s.選択, w, h);
      return 重なりを除く(s.選択, s.近く, s.避ける, s.浮くもの ?? [], s.ここ, w, h);
    };
    return { update, 印たち };
  };
})(window);
