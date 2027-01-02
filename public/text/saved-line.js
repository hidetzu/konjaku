// 残す・外すを押した直後の 1 行を、お知らせの部品に渡す形にする。何が起きたかと、次にできることを 1 つだけ言う。
//
// 環境: ブラウザと Node。import で読む

import { SAVE } from "./answer.js";

/**
 * @param {import("../application/saved/saved-notice.js").SavedNotice} notice
 * @returns {{ key: "save", text: string, action?: { label: string, href?: string } } | null}  言うことが無ければ null
 */
const describeSavedLine = (notice) => {
  if (notice.kind === "quiet") return null;
  if (notice.kind === "saved") return { key: "save", text: SAVE.done, action: { label: SAVE.viewLink, href: "./saved" } };
  if (notice.kind === "removed") return { key: "save", text: SAVE[notice.note], action: { label: SAVE.restore } };   // 戻せなかったときも、もう一度押せる
  return { key: "save", text: SAVE[notice.reason] };
};

export { describeSavedLine };
