// 「近く」の印を、地図の上に描く。渡された器の中だけを触る。
//
//   const 印 = createNearMarks(root, { label, onSelect });   root は地図と同じ大きさの器
//   印.update(KonjakuWalk.mark(…));                             // null なら、しまう。返りは、名を出している目印
//
// 「地図」と広い幅で出す、土地の境目の輪もこれで描く（目印を 0 個で渡す）。
//
// 散歩道の番号と点線、災害の碑（ひし形）、土地の境目（輪）。
//   押しを受けるのは番号だけ。碑と輪は marks() で場所を返し、何を押したかは使う側が見分ける。
//   浮くもの（検索欄や出典の四角。無くてもよい）を渡すと、ずらす印を、その裏へは置かない。
//   onSelect には、押した目印（番号・名前・場所）をそのままと、押した点 { x, y } を渡す（キーボードで押したら、点は null）。選んだ番号は覚えない。
//   label は、番号の並びの読み上げの名前。
(function (g) {
  "use strict";

  const create = (name, className, parent) => {
    const e = document.createElement(name);
    if (className) e.className = className;
    parent?.append(e);
    return e;
  };
  // 印の説明に置く、押せない見本。形と色は、地図の印と同じ組から来る。種類は marks() と同じ
  g.createNearMarkSample = (kind) => {
    const e = create("span", "near-sample");
    e.setAttribute("aria-hidden", "true");
    create("span", kind === "stop" ? "near-mark__n" : `near-dot near-dot--${kind}`, e);
    return e;
  };

  const isHit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const rect = (x, y, r) => ({ left: x - r, right: x + r, top: y - r, bottom: y + r });

  // 印の半分の大きさ（字 100% での px）。見た目（near-marks.css）に、縁のぶんを足したもの。
  const size = { number: 12, selected: 18, small: 7.5 };
  // 重なった碑と境目を、ずらす先（本当の場所からの、距離と向き）。遠くへ置くと別の場所の印に見えるので、48px まで。
  const shiftOffsets = Array.from({ length: 19 }, (_, i) => 12 + i * 2)
    .flatMap((r) => Array.from({ length: 32 }, (_, k) => [r, r * Math.cos(k * Math.PI / 16), r * Math.sin(k * Math.PI / 16)]));
  // 一覧は「北へ 10m」と言う。ずらした印が別の方角に見えないように、「ここ」から見た方角のずれは 45 度まで。
  //   言う方角は 8 つに丸めてあるので、丸めた方角からも 45 度を超えさせない。
  const EIGHTH_TURN = Math.PI / 4;
  const direction = (from, x, y) => Math.atan2(y - from[1], x - from[0]);
  const spread = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  // 引き出しの線の始まり。本当の場所が「ここ」の丸の中なら、丸の縁から引く。丸の中へ線を入れると、印が割れて見える。
  //   丸 は { 左, 右, 上, 下 }。縁の外の細い影のぶん、1.5px 離す。
  const lineStart = ([x, y], [X, Y], isCircle) => {
    const r = (isCircle.right - isCircle.left) / 2 + 1.5, px = x - (isCircle.left + isCircle.right) / 2, py = y - (isCircle.top + isCircle.bottom) / 2, dx = X - x, dy = Y - y;
    const a = dx * dx + dy * dy, b = px * dx + py * dy, discriminant = b * b - a * (px * px + py * py - r * r);
    const t = discriminant > 0 ? (-b + Math.sqrt(discriminant)) / a : 0;       // 線が、丸を出ていく所
    return t > 0 && t < 1 ? [x + dx * t, y + dy * t] : [x, y];
  };

  g.createNearMarks = (root, { label, onSelect }) => {
    const layer = create("div", "near-marks", root);
    layer.hidden = true;
    // 決まった形だけを HTML で置く。外から来た字は、ここを通さない
    layer.insertAdjacentHTML("beforeend", '<svg class="near-marks__line" aria-hidden="true">'
      + '<polyline class="near-marks__case"/><polyline class="near-marks__dots"/><path class="near-marks__lead"/></svg>');
    const line = layer.querySelectorAll("polyline"), leader = layer.querySelector("path");
    const smallMark = create("div", "near-marks__small", layer);
    smallMark.setAttribute("aria-hidden", "true");     // 名前と距離は、一覧が読む
    // 番号順の一覧。並びが、そのままキーボードと読み上げの順になる
    const listEl = create("ol", "near-marks__list", layer);
    listEl.setAttribute("aria-label", label);
    let markButtons = [], landmark = [], kept = [];

    // いま見えている印。{ 種類: "stop" | "monument" | "border", id, x, y, 目印?, button? }。x・y は root の左上から
    const marks = () => (layer.hidden ? [] : [
      ...landmark.map((m, i) => ({ kind: "stop", id: m.n, x: m.x, y: m.y, landmark: m, button: markButtons[i] })).filter((s) => !s.button.hidden),
      ...kept.map(({ id, kind, x, y }) => ({ kind, id, x, y }))]);
    const onNumberPress = (i, e) => {
      const r = root.getBoundingClientRect();
      onSelect(landmark[i], e.detail ? { x: e.clientX - r.left, y: e.clientY - r.top } : null);   // detail 0 は、キーボードの押し
    };

    const placeNumbers = (selection, w, h) => {
      if (markButtons.length !== landmark.length) {
        listEl.replaceChildren();
        markButtons = landmark.map((_, i) => {
          const b = create("button", "near-mark", create("li", "", listEl));
          b.type = "button";
          create("span", "near-mark__n", b);
          create("span", "near-mark__name", b);
          b.addEventListener("click", (e) => onNumberPress(i, e));
          return b;
        });
      }
      listEl.hidden = !landmark.length;
      landmark.forEach((m, i) => {
        const b = markButtons[i];
        b.children[0].textContent = m.n;
        b.children[1].textContent = m.name;
        b.style.left = `${m.x}px`;
        b.style.top = `${m.y}px`;
        if (m.n === selection) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
        // 地図の外の印は出さない。フォーカスが移ると、器ごと流れてしまう
        b.hidden = m.x < 0 || m.x > w || m.y < 0 || m.y > h;
      });
    };

    // 近くて、「ここ」から見た方角が本当に近い所から順に、空きを探す。
    const shiftPositions = (s, here, ratio, gap) => {
      const baseAngle = direction(here, s.x, s.y), roundedAngle = Math.round(baseAngle / EIGHTH_TURN) * EIGHTH_TURN;
      const isOverlapping = Math.hypot(s.x - here[0], s.y - here[1]) < 1;      // 「ここ」そのものには、方角が無い
      return shiftOffsets.map(([r, x, y]) => {
        const spot = [s.x + x * ratio, s.y + y * ratio], markDirection = direction(here, ...spot), offset = isOverlapping ? 0 : spread(markDirection, baseAngle);
        return { spot, allowed: isOverlapping || (offset <= EIGHTH_TURN && spread(markDirection, roundedAngle) <= EIGHTH_TURN), penalty: r + 8 * offset / EIGHTH_TURN };
      }).filter((c) => c.allowed).sort((a, b) => a.penalty - b.penalty).find((c) => gap(...c.spot))?.spot;
    };

    // 重なったら、番号 → 選んだ番号の名前 → 碑と境目（近い順） → ほかの名前 の順に残す。
    //   番号や、ほかの印と重なる碑と境目は、近い空きへずらし、本当の場所まで細い線を引く。
    //   空きが無いものだけを隠す。隠しても、一覧には在る。名前の字は、右、左の順に空いている側へ置く。
    const dropOverlaps = (selection, nearby, avoid, floating, here, w, h) => {
      const ratio = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;   // 印は rem。字を大きくした端末では、印も大きい
      const numberHalf = size.number * ratio, selectedHalf = size.selected * ratio, smallHalf = size.small * ratio;
      const shownMarks = landmark.map((m, i) => ({ m, b: markButtons[i], selected: m.n === selection })).filter((o) => !o.b.hidden);
      for (const o of shownMarks) { const e = o.b.children[1]; o.width = e.offsetWidth; o.half = e.offsetHeight / 2; }
      const blocked = shownMarks.map(({ m, selected: isSelected }) => ({ number: m.n, ...rect(m.x, m.y, isSelected ? selectedHalf : numberHalf) })).concat(avoid);
      const placeName = ({ m, b, selected: isSelected, width, half }) => {
        const distanceTo = (isSelected ? selectedHalf : numberHalf) + 5 * ratio;
        const side = [m.x + distanceTo, m.x - distanceTo - width].map((left) => ({ left, right: left + width, top: m.y - half, bottom: m.y + half }));
        const i = side.findIndex((q) => q.left >= 0 && q.right <= w && !blocked.some((k) => k.number !== m.n && isHit(k, q)));
        b.classList.toggle("near-mark--left", i === 1);
        b.classList.toggle("near-mark--quiet", i < 0);
        if (i >= 0) blocked.push(side[i]);
      };
      shownMarks.filter((o) => o.selected).forEach(placeName);
      const gap = (x, y) => {
        const q = rect(x, y, smallHalf);
        return q.left >= 0 && q.right <= w && q.top >= 0 && q.bottom <= h && !blocked.some((k) => isHit(k, q));
      };
      // ずらす先は、地図に浮く検索欄や出典の裏を後回しにする。ずらさない印は、裏に入っても本当の場所のまま
      const visibleGap = (x, y) => gap(x, y) && !floating.some((k) => isHit(k, rect(x, y, smallHalf)));
      const keep = nearby.filter((s) => s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h).flatMap((s) => {
        const spot = gap(s.x, s.y) ? [s.x, s.y] : shiftPositions(s, here, ratio, visibleGap) ?? shiftPositions(s, here, ratio, gap);
        if (!spot) return [];
        blocked.push(rect(...spot, smallHalf));
        return [{ ...s, x: spot[0], y: spot[1], original: [s.x, s.y] }];
      });
      kept = keep;
      const isCircle = avoid.find((k) => k.isCircle);
      leader.setAttribute("d", keep.filter((s) => s.x !== s.original[0] || s.y !== s.original[1])
        .map((s) => `M${isCircle ? lineStart(s.original, [s.x, s.y], isCircle) : s.original} L${s.x},${s.y}`).join(" "));
      smallMark.replaceChildren(...keep.map((s) => {
        const e = create("span", `near-dot near-dot--${s.kind}`);
        e.dataset.id = s.id;
        e.style.left = `${s.x}px`;
        e.style.top = `${s.y}px`;
        return e;
      }));
      shownMarks.filter((o) => !o.selected).forEach(placeName);
      return shownMarks.filter((o) => !o.b.classList.contains("near-mark--quiet")).map((o) => o.m);
    };

    const update = (s) => {
      layer.hidden = !s;
      if (!s) { smallMark.replaceChildren(); return []; }
      landmark = s.landmark;
      const w = root.clientWidth, h = root.clientHeight;
      for (const p of line) p.setAttribute("points", landmark.map((m) => `${m.x},${m.y}`).join(" "));
      placeNumbers(s.selection, w, h);
      return dropOverlaps(s.selection, s.nearby, s.avoid, s.floating ?? [], s.here, w, h);
    };
    return { update, marks };
  };
})(window);
