// くわしく画面のいちばん上の、節へ動く 3 行。行は、節が出てから見せる。置き場所は、はじめから空けておく（あとから出ても、下が動かない）。
//   住所は替えない。替えると、戻る道が、節を 1 つずつ戻る。
import { formatMessage } from "../../text/format-message.js";

const ROWS = { past: { row: "#jumpPast", section: "#timeSec" }, land: { row: "#jumpLand", section: "#landSec" }, near: { row: "#jumpNear", section: "#nearSec" } };

/** root は読み物の器 */
const createJumpRows = (root) => {
  const $ = (selector) => root.querySelector(selector), nav = $("#jump");
  for (const { row, section } of Object.values(ROWS)) $(row).addEventListener("click", (event) => {
    event.preventDefault();
    const heading = $(`${section} > h2`);
    heading.scrollIntoView();
    heading.tabIndex = -1;   // 見出しは、ふだんは焦点を受けない
    heading.focus({ preventScroll: true });
  });
  return {
    /** 置き場所を空ける。 */
    open() { nav.hidden = false; },
    /** 1 行の字を替えて、見せる。 @param {"past" | "land" | "near"} name */
    show(name, message) {
      $(`${ROWS[name].row} span`).textContent = formatMessage(message, "ja");
      $(ROWS[name].row).classList.add("jump__row--ready");
    },
  };
};

export { createJumpRows };
