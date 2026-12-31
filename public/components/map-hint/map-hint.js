// 地図の印や色にマウスを重ねたとき、その名を出す。印は、キーボードで選んだときも。広い幅だけ。
//
//   const hint = createMapHint(map, { isEnabled, getView, getMarks, describeMark, colorNameAt, getObstacles });
//   hint.sync();   地図を描くたびに呼ぶ。印を追い、色の名はしまう（下の色が替わるため）
//   hint.sync({ isNewPlace: true });   選んだ場所の答えを入れ替えたあとに呼ぶ。見え方が同じでも、名を出し直す
// 見え方が同じまま、あとから答えが届いて印がずれたときは、出ている印の名を動かさない。名へ移る途中のマウスから、逃げない
//
// isEnabled()         いま出してよいか
// getView()           いまの見え方（地図の位置と大きさ、見かた、年代）を表す字。どれかが替われば、違う字
// getMarks()          見えている印（tap.js の 何を押したか に渡す形。押せる印は button を持つ）
// describeMark(mark)  { name, detail }。無ければ null
// colorNameAt(point)  その点に塗った区分の名。無ければ ""
// getObstacles()      重ねない所 { 左, 右, 上, 下 } の並び
//
// 何も無い所では、何も出さない。Esc で消え、同じものの上に居るあいだは出直さない。印の名は、その上へマウスを移しても消えない。
// マウスの場所は、ここから外へ出さない。
(function (g) {
  "use strict";

  const MARK_GAP = 20;      // 印の押せる広さ（44px）の中に掛かる近さ。印から名へ移る途中に、すき間が無い
  const POINTER_GAP = 14, MARK_HALF = 12;

  g.createMapHint = (map, { isEnabled, getView, getMarks, describeMark, colorNameAt, getObstacles }) => {
    const box = document.createElement("div"), nameEl = document.createElement("b"), detailEl = document.createElement("span");
    box.className = "map-hint"; box.id = "mapHint"; box.setAttribute("role", "tooltip"); box.hidden = true;
    box.append(nameEl, detailEl);
    map.append(box);
    let current = null;         // { key, view, places, mark?, button? }。view と places は、出したときのもの。button は、キーボードで選んだ印
    let dismissedKey = null;    // Esc で消したもの
    let describedButton = null;

    const hide = () => {
      box.hidden = true; current = null;
      describedButton?.removeAttribute("aria-describedby"); describedButton = null;
    };
    const keyOf = (mark) => `${mark.kind} ${mark.id}`;
    const placesOf = (marks) => marks.map((m) => `${keyOf(m)} ${m.x} ${m.y}`).join();
    const isSameView = () => !!current?.mark && isEnabled() && current.view === getView();
    const boxAround = ({ x, y }) => ({ left: x - MARK_HALF, right: x + MARK_HALF, top: y - MARK_HALF, bottom: y + MARK_HALF });
    function show(next, point, text, gap) {
      if (dismissedKey === next.key) { hide(); return; }
      dismissedKey = null;
      if (current?.button !== next.button) hide();
      current = { ...next, view: getView(), places: placesOf(getMarks()) };
      nameEl.textContent = text.name; detailEl.textContent = text.detail ?? "";
      detailEl.hidden = !text.detail;
      box.classList.toggle("map-hint--color", !next.mark);
      box.hidden = false;
      const otherMarks = next.mark ? getMarks().filter((m) => keyOf(m) !== next.key).map(boxAround) : [];
      const { x, y } = g.KonjakuHint.placeHint({ point, gap, width: box.offsetWidth, height: box.offsetHeight,
        bounds: { width: map.clientWidth, height: map.clientHeight }, obstacles: [...getObstacles(), ...otherMarks] });
      box.style.left = `${x}px`; box.style.top = `${y}px`;
      if (next.button) { next.button.setAttribute("aria-describedby", box.id); describedButton = next.button; }
    }
    function showMark(mark, button) {
      const text = describeMark(mark);
      if (text) show({ key: keyOf(mark), mark, button }, mark, text, MARK_GAP); else hide();
    }
    // キーボードで選んでいる印。マウスがどこかへ動いても、選んでいるあいだは残る
    const focusedMark = () => {
      const button = document.activeElement;
      return map.contains(button) && button.matches(":focus-visible") ? getMarks().find((m) => m.button === button) : null;
    };
    const showFocused = () => { const mark = isEnabled() && focusedMark(); if (mark) showMark(mark, mark.button); else hide(); };
    const leave = () => { if (!focusedMark()) dismissedKey = null; showFocused(); };

    map.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || box.contains(e.target)) return;
      if (!isEnabled() || e.buttons) { hide(); return; }
      const rect = map.getBoundingClientRect(), point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const marks = getMarks();
      // 出したあとに印がずれた。出したときの印の所に居るあいだは、そのまま
      if (isSameView() && current.places !== placesOf(marks) && g.KonjakuTap.identifyPress(point, [current.mark])) return;
      const mark = g.KonjakuTap.identifyPress(point, marks);
      if (mark) { showMark(mark, mark.button && mark.button === focusedMark()?.button ? mark.button : undefined); return; }
      const colorName = colorNameAt(point);
      if (colorName) { show({ key: `color ${colorName}` }, point, { name: colorName }, POINTER_GAP); return; }
      leave();
    });
    map.addEventListener("pointerleave", leave);
    map.addEventListener("pointerdown", hide);
    box.addEventListener("pointerdown", (e) => e.stopPropagation());   // 名を押しても、下の地面は選ばない
    map.addEventListener("focusin", () => { dismissedKey = null; showFocused(); });
    map.addEventListener("focusout", () => { if (current?.button) hide(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && current) { dismissedKey = current.key; hide(); } });

    return {
      sync({ isNewPlace = false } = {}) {
        if (!current || (isSameView() && !isNewPlace)) return;
        const mark = current.mark && isEnabled() && getMarks().find((m) => keyOf(m) === current.key);
        if (mark) showMark(mark, current.button); else hide();
      },
    };
  };
})(window);
