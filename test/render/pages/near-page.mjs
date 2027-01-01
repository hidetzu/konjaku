// 地図画面の「近く」を、読む口と、操作する口。画面の中の名（selector）を知っているのは、ここだけ。
//   ここは、読んで、押すだけ。どうなるはずかは、検査の側に書く。
import { must } from "../lib.mjs";
import { watchSteady } from "../every/steady.mjs";

// いま見えている姿。画面の中で動くので、外の物を使わない
const look = () => {
  const find = (selector) => document.querySelector(selector), boxOf = (element) => { const box = element?.checkVisibility() ? element.getBoundingClientRect() : null; return box?.width && box.height ? box : null; };
  const isMapAt = (x, y) => { const top = document.elementFromPoint(x, y); return !!top?.closest("#map") && !top.closest("button,details,a"); };
  const textOf = (selector) => (boxOf(find(selector)) ? find(selector).textContent : "");
  const map = find("#map").getBoundingClientRect(), card = boxOf(find("#card")), tabs = find("#modes").getBoundingClientRect(), isWide = innerWidth >= 700;
  const marks = {};
  // 境目の印は、自分では押しを受けない。下の地図が受ける
  const border = boxOf(find(".near-dot--border"));
  if (border) { const x = border.x + border.width / 2, y = border.y + border.height / 2; marks.border = { x, y, canPress: isMapAt(x, y) }; }
  // 番号は、押せる広さの端で見る。地図も同じ押しを受けると、番号から外れた所へ動くので、分かる
  for (const number of document.querySelectorAll(".near-mark")) { const box = boxOf(number); if (box) { const x = box.x + 8, y = box.y + 36; marks[number.querySelector(".near-mark__n").textContent] = { x, y, canPress: number.contains(document.elementFromPoint(x, y)) }; } }
  const item = find(".near-list__item:has(.near-list__mark--border)"), row = boxOf(item) && boxOf(item.querySelector(".near-list__mark")) ? item.getBoundingClientRect() : null;
  // 背の低い画面で送るのは、板の外の器
  const scroller = card && find("#card").scrollHeight > find("#card").clientHeight + 1 && getComputedStyle(find("#card")).overflowY !== "visible" ? find("#card") : find(".stack");
  return {
    mode: find("#app").dataset.mode, lead: textOf("#gloss"), note: textOf("#nearNote"), marks,
    currentNumber: [...document.querySelectorAll(".near-mark[aria-current]")].filter((mark) => mark.checkVisibility()).map((mark) => mark.querySelector(".near-mark__n").textContent).join(),
    borderRow: row && { top: row.top, bottom: row.bottom, isSelected: !!item.querySelector("[aria-current]") },
    listArea: { top: scroller.getBoundingClientRect().top, bottom: find(".act__row").getBoundingClientRect().top },   // 一覧が、ボタンに隠れずに見える所
    isSliding: find("#map").hasAttribute("data-sliding"), mapPressCount: window.mapPressCount ?? 0,
    frame: { isMapOpen: [.1, .5, .9].some((x) => Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some((y) => document.elementFromPoint(innerWidth * x, innerHeight * y)?.closest("#map"))),
      width: innerWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), map: [map.left, map.top, innerWidth - map.right, innerHeight - map.bottom],
      cardLeft: card?.left ?? 0, cardFoot: card && !isWide ? tabs.top - card.bottom : 0, tabsFoot: isWide ? 0 : innerHeight - tabs.bottom },
  };
};

export const createNearPage = (page, replies) => {
  let steady;
  return {
    /** 答えが出てから「近く」を押し、印と一覧が出そろうまで。ここから、描かれる姿を見張る。 */
    async open({ fontScale = 1 } = {}) {
      await page.evaluate((scale) => { document.documentElement.style.fontSize = `${scale * 100}%`; document.querySelector("#map").addEventListener("gotpointercapture", () => { window.mapPressCount = (window.mapPressCount ?? 0) + 1; }); }, fontScale);
      await replies.waitForEnd();
      steady = await watchSteady(page, look);
      await page.locator('#modes [data-mode="near"]').click(); await replies.waitForEnd();
      must((await page.evaluate(look)).mode === "near", "「近く」へ替わらない（この検査が何も見ていない）");
    },
    /** 境目の行を、板の下の 3 つのボタンの陰まで送る。 */
    async hideBorderRow() {
      await page.evaluate(() => { const row = document.querySelector(".near-list__item:has(.near-list__mark--border)"), buttons = document.querySelector(".act__row").getBoundingClientRect();
        for (const box of [document.querySelector("#card"), document.querySelector(".stack")]) { box.scrollTop = 0; box.scrollTop += row.getBoundingClientRect().bottom - buttons.bottom + 2; } });
      const { borderRow, listArea } = await page.evaluate(look);
      must(borderRow && !borderRow.isSelected && borderRow.bottom > listArea.bottom + 10, `行が、ボタンの陰に無い（この検査が何も見ていない）: ${JSON.stringify({ borderRow, listArea })}`);
    },
    /** 地図の上の印を押す。name は "border" か、番号の字。 */
    async press(name) {
      await steady.readyToPress(name);
      const { x, y } = (await page.evaluate(look)).marks[name];
      await page.mouse.click(x, y); await replies.waitForEnd();
    },
    becomes: (...given) => steady.becomes(...given),
  };
};
