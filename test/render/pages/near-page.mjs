// 地図画面の「近く」を、読む口と、操作する口。画面の中の名（selector）を知っているのは、ここだけ。
//   ここは、読んで、押すだけ。どうなるはずかは、検査の側に書く。
import { NEXT_BASE, must } from "../lib.mjs";
import { watchSteady } from "../every/steady.mjs";
import { createLand } from "../fake/land.mjs";
import { CHOSEN_PATH, pointAt, toMeters } from "../fake/near-land.mjs";

// いま見えている姿。画面の中で動くので、外の物を使わない
const look = () => {
  const find = (selector) => document.querySelector(selector), boxOf = (element) => { const box = element?.checkVisibility() ? element.getBoundingClientRect() : null; return box?.width && box.height ? box : null; };
  const textOf = (selector) => (boxOf(find(selector)) ? find(selector).textContent : "");
  const isOnTop = (element, x, y) => { const before = element.style.pointerEvents; element.style.pointerEvents = "auto"; const isTop = element.contains(document.elementFromPoint(x, y)); element.style.pointerEvents = before; return isTop; };
  const isHtmlReady = () => document.readyState !== "loading", isMapScreen = () => !!find("#app");
  if (!isHtmlReady() || !isMapScreen()) return null;
  const map = find("#map").getBoundingClientRect(), card = boxOf(find("#card")), tabs = find("#modes").getBoundingClientRect(), isWide = innerWidth >= 700;
  // 印ごとに、押す所。碑と境目は、絵の真ん中から 9px 外れた所。番号は、押せる広さの端（地図も同じ押しを受けると、番号から外れた所へ動くので、分かる）
  //   on は、押しが届く先。碑と境目の印は自分では受けず、下の地図が受ける。出典の、見えない押し代（札の外）と、番号の押せる広さは、印に重なることがある
  const marks = {}, readMark = (element, x, y) => {
    const top = document.elementFromPoint(x, y), on = element.contains(top) ? "self" : top?.closest(".near-mark") ? "number" : top?.closest("#attrib") ? (top.closest(".attrib__box") ? "" : "credit") : top?.closest("#map") && !top.closest("button,details,a") ? "map" : "";
    return { x, y, on, canPress: !!on };
  };
  for (const kind of ["border", "monument"]) { const dot = find(`.near-dot--${kind}`), box = boxOf(dot); if (box) marks[kind] = readMark(dot, box.x + box.width / 2 + 9, box.y + box.height / 2); }
  const numbers = [...document.querySelectorAll(".near-mark")].filter(boxOf), current = numbers.find((mark) => mark.hasAttribute("aria-current")), signOf = (mark) => mark.querySelector(".near-mark__n");
  for (const number of numbers) { const box = boxOf(number); marks[signOf(number).textContent] = readMark(number, box.x + 8, box.y + 36); }
  const rows = {};
  for (const kind of ["border", "monument"]) {
    const item = find(`.near-list__item:has(.near-list__mark--${kind})`), row = boxOf(item) && boxOf(item.querySelector(".near-list__mark")) ? item.getBoundingClientRect() : null, selected = item?.querySelector("[aria-current]");
    if (row) rows[kind] = { top: row.top, bottom: row.bottom, isSelected: !!selected, isTold: !!selected && find("#voice").textContent === selected.innerText };
  }
  // 「ここ」の点と札、選んだ番号の、どれが上に見えるか
  const me = boxOf(find(".me")), label = boxOf(find(".me-label")), disc = current && boxOf(signOf(current)), x = me && me.x + me.width / 2, y = me && me.y + me.height / 2;
  const here = me && { isDotOnTop: isOnTop(find(".me"), x, y), numberUnder: document.elementFromPoint(x, y)?.closest(".near-mark")?.querySelector(".near-mark__n").textContent ?? "",
    isNumberCovered: !!disc && isOnTop(find(".me"), disc.x + disc.width / 2, disc.y + disc.height / 2), isLabelAbove: !!label && !!disc && label.bottom <= disc.top + 1 };
  // 「ここ」から見た、境目の印の向き（度。北が 0 で、東回り）と、「ここ」の点か札に重なるか
  const ring = me && boxOf(find(".near-dot--border")), isHit = (box) => !!box && ring.left < box.right - 1 && box.left < ring.right - 1 && ring.top < box.bottom - 1 && box.top < ring.bottom - 1;
  const border = ring && { degrees: (Math.atan2(ring.x + ring.width / 2 - x, y - ring.y - ring.height / 2) * 180 / Math.PI + 360) % 360, isTouching: isHit(me) || isHit(label) };
  // 一覧が見える所。広い幅は、下の 3 つのボタンの上まで（背の低い画面で送るのは、板の外の器）。狭い幅は、ボタンが一覧に重ならないので、板の中ぜんぶ
  const buttons = boxOf(find(".act__row")), scroller = !buttons || card && find("#card").scrollHeight > find("#card").clientHeight + 1 && getComputedStyle(find("#card")).overflowY !== "visible" ? find("#card") : find(".stack");
  return {
    mode: find("#app").dataset.mode, lead: textOf("#gloss"), note: textOf("#nearNote"), marks,
    currentNumber: numbers.filter((mark) => mark.hasAttribute("aria-current")).map((mark) => signOf(mark).textContent).join(), rows, here, border,
    said: textOf("#say"), seats: [...document.querySelectorAll("#modes [data-mode]")].filter(boxOf).map((seat) => seat.dataset.mode), list: find("#nearList").textContent, retryCount: document.querySelectorAll(".near-list__retry").length,
    place: (({ lat, lon } = {}) => `${lat},${lon}`)(JSON.parse(sessionStorage.getItem("konjaku-place-v1") ?? "{}")), isCreditOpen: find("#attrib").open,
    listArea: { top: scroller.getBoundingClientRect().top, bottom: (buttons?.top ?? card?.bottom) || 0 },
    isSliding: find("konjaku-map").hasAttribute("data-sliding"), mapPressCount: window.mapPressCount ?? 0,
    frame: { isMapOpen: [.1, .5, .9].some((x) => Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some((y) => document.elementFromPoint(innerWidth * x, innerHeight * y)?.closest("#map"))),
      width: innerWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), map: [map.left, map.top, innerWidth - map.right, innerHeight - map.bottom],
      cardLeft: card?.left ?? 0, cardFoot: card && !isWide ? tabs.top - card.bottom : 0, tabsFoot: isWide ? 0 : innerHeight - tabs.bottom },
  };
};

// 画面のほかの物の、真ん中。creditMargin は、出典の見えない押し代（札のすぐ上）
const readSpot = (name) => {
  const box = document.querySelector({ me: ".me", credit: "#attribText", creditMargin: "#attribText" }[name] ?? `#${name}`).getBoundingClientRect();
  return name === "creditMargin" ? { x: box.left + 12, y: box.top - 10 } : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const SHIFT = 8;
const withoutTown = ({ places, monuments, walks }) => ({ places, monuments, walks });   // 町の名は、画面に渡す土地には入れない

export const createNearPage = (page, replies) => {
  let steady, input, me, pressedAt = Date.now() / 1000, scale = 1;
  const read = () => page.evaluate(look), spotOf = (name) => page.evaluate(readSpot, name);
  // 押した時刻は、自分で書く。0.5 秒のうちに同じ所を押すと、続けて押した 2 回目になる。isSoon と書かなければ、待たずに、前の押しの 1 秒あとにする
  const pressAt = async ({ x, y }, { isSoon = false, hasShift = false, isFinger = false } = {}) => {
    input ??= await page.context().newCDPSession(page); pressedAt += isSoon ? .3 : 1;
    if (!isFinger) await page.mouse.move(x, y);
    for (const isDown of [true, false]) await (isFinger ? input.send("Input.dispatchTouchEvent", { type: isDown ? "touchStart" : "touchEnd", touchPoints: isDown ? [{ x, y }] : [], timestamp: pressedAt })
      : input.send("Input.dispatchMouseEvent", { type: isDown ? "mousePressed" : "mouseReleased", x, y, button: "left", clickCount: 1, modifiers: hasShift ? SHIFT : 0, timestamp: pressedAt }));
    await replies.waitForEnd();
  };
  const near = {
    read, spotOf, pressAt,
    /** 答えが出てから「近く」を押し、印と一覧が出そろうまで。ここから、描かれる姿を見張る。 */
    async open({ fontScale = scale, isHeldFine = false } = {}) {
      scale = fontScale;
      await page.evaluate((scale) => { document.documentElement.style.fontSize = `${scale * 100}%`; document.querySelector("#map").addEventListener("gotpointercapture", () => { window.mapPressCount = (window.mapPressCount ?? 0) + 1; }); }, fontScale);
      await replies.waitForEnd({ isHeldFine });
      steady = await watchSteady(page, look);
      await near.select("near", { isHeldFine }); me = await spotOf("me");
      must((await read()).mode === "near", "「近く」へ替わらない（この検査が何も見ていない）");
    },
    /** 見かたを替える。 */
    async select(mode, how) { await page.locator(`#modes [data-mode="${mode}"]`).click(); await replies.waitForEnd(how); },
    /** 現在地のボタンで、{ east, north } m の所へ動かす。 */
    async moveTo(at, how) {
      await page.evaluate(({ lat: latitude, lon: longitude }) => Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: (done) => done({ coords: { latitude, longitude } }) } }), pointAt(at));
      const before = (await read()).place;
      await page.locator("#here").click(); await replies.waitForEnd(how);
      must((await read()).place !== before, "場所が替わらない（この検査が何も見ていない）");
    },
    /** 説明を上げて、一覧の「もう一度」を押す。 */
    async retry() { await page.locator("#tall").click(); await page.locator(".near-list__retry").click(); await replies.waitForEnd(); },
    /** 土地の材料を替えて、開き直す。印 name の押す所が、画面の spot に来るようにする。create は、印の場所（{ east, north }）から土地の材料を作る。 */
    async reopenWith(name, spot, create) {
      const { marks } = await read(), [pressX, pressY] = /^\d/.test(name) ? [-14, 14] : [9, 0];
      must(marks[name], `${name} が出ていない（この検査が何も見ていない）`);
      await page.addInitScript((land) => { globalThis.fakeLand = land; }, createLand(withoutTown(create({ east: toMeters(spot.x - pressX - me.x), north: -toMeters(spot.y - pressY - me.y) }))));
      await page.goto(NEXT_BASE + CHOSEN_PATH); await near.open();
      const mark = (await read()).marks[name];
      must(mark && Math.hypot(mark.x - spot.x, mark.y - spot.y) < 6, `${name} が、決めた所に来ない（この検査が何も見ていない）: ${JSON.stringify([mark, spot])}`);
    },
    /** 境目の行を、板の下の 3 つのボタンの陰まで送る。 */
    async hideBorderRow() {
      await page.evaluate(() => { const row = document.querySelector(".near-list__item:has(.near-list__mark--border)"), buttons = document.querySelector(".act__row").getBoundingClientRect();
        for (const box of [document.querySelector("#card"), document.querySelector(".stack")]) { box.scrollTop = 0; box.scrollTop += row.getBoundingClientRect().bottom - buttons.bottom + 2; } });
      const { rows, listArea } = await read();
      must(rows.border && !rows.border.isSelected && rows.border.bottom > listArea.bottom + 10, `行が、ボタンの陰に無い（この検査が何も見ていない）: ${JSON.stringify({ rows, listArea })}`);
    },
    /** 地図の上の印を押す。name は "border"・"monument"・番号の字。on は、そこで押しが届くはずの先。 */
    async press(name, { on, ...how } = {}) {
      await steady.readyToPress(name, { toPressed: (seen) => ({ ...seen, mapPressCount: seen.mapPressCount + 1 }) });   // 地図は、押し始めで数える。行が選ばれるのは、離してから
      const mark = (await read()).marks[name];
      must(!on || mark.on === on, `${name} の押しが、${on} に届く形でない（この検査が何も見ていない）: ${mark.on}`);
      await pressAt(mark, how);
    },
    /** ここから見張り直す。印でない所を押すときに、押す前に呼ぶ。 */
    watchAgain: () => steady.start(),
    becomes: (...given) => steady.becomes(...given),
  };
  return near;
};
