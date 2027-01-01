// くわしく画面の「もう一度調べる」を、どこに出すか、何と添えるか、終わったら何と読み上げ、焦点をどこへ移すか。読めなかった節から決める。
//   画面は、ここの答えのとおりに置くだけ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuRetryWords

import { formatMessage } from "./format-message.js";

const LANGUAGE = "ja";
const format = (key, values) => formatMessage({ key, values }, LANGUAGE);

// 読めない節が 2 つ以上なら、見出しの下に 1 つだけ
const placeOf = (sections) => (sections.length > 1 ? "head" : sections[0] ?? null);

/**
 * @typedef {import("../application/land/arrange-unread.js").Section} Section
 * @param {{ sections: Section[], isAllNoConnection: boolean }} unread  読めなかった節。全部を読み終わってから渡す
 * @param {{ isOffline: boolean }} options  端末が圏外だと言っているか
 * @returns {{ place: Section, button: string, hint: string } | null}  place は、置く節。その節のいちばん下。head は見出しの下。読めなかった節が無ければ null
 */
const toRetryView = ({ sections, isAllNoConnection }, { isOffline }) => {
  const place = placeOf(sections);
  return place && { place, button: format("retry.button"), hint: format(isOffline && isAllNoConnection ? "error.hint.offline" : "error.hint.wait") };
};

/** 調べ直しているあいだ、ボタンの所に出し、読み上げる字。 */
const retryWaiting = () => format("retry.waiting");

/**
 * 調べ直したあと。
 * @param {{ sections: Section[] }} unread  まだ読めない節
 * @param {{ pressedAt: Section, nameOf: (section: Section) => string }} options  押したボタンが在った節と、節の見出しの字
 * @returns {{ said: string, focus: { to: "button" | "heading", section: Section } }}  said は読み上げる字。焦点は、押した所から離れた節へは移さない
 */
const toRetryResult = ({ sections }, { pressedAt, nameOf }) => {
  const place = placeOf(sections);
  const said = !place ? format("retry.done") : place === "head" ? format("retry.someLeft") : format("retry.oneLeft", { name: nameOf(place) });
  return { said, focus: place === "head" || (place && place === pressedAt) ? { to: "button", section: place } : { to: "heading", section: pressedAt } };
};

export { toRetryView, retryWaiting, toRetryResult };
globalThis.KonjakuRetryWords = { toRetryView, retryWaiting, toRetryResult };   // globalThis から引いている側（検査）のための橋
