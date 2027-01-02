// 線に沿った高さの、画面に出す字。地面の高さが変わる所を言う 1 文と、グラフの字と、グラフの読み上げ。
//   坂とも段とも、急かどうかも言わない。
//
// 環境: ブラウザと Node。import で読む

import { formatMessage, formatSentences } from "./format-message.js";
import { findLandformName } from "./land-names.js";

/**
 * 変わり目を 1 つに決められないときと、線の上に「ここ」が無いときは null。
 * @param {import("../domain/land/land-profile.js").LandProfile["summary"]} summary
 * @param {{ start: string, end: string }} sides  線の両端の向きの名（「西」と「東」など）
 */
const toLandChangeMessage = ({ change }, sides) => {
  if (!change?.seen) return null;
  const { side, direction, distance } = change.seen;
  return distance === 0
    ? { key: "landChange.fromHere", values: { side: sides[side] } }
    : { key: `landChange.${direction}`, values: { side: sides[side], distance: String(distance) } };
};

const LANGUAGE = "ja", MAX_READ_GAPS = 3;   // 切れている所を、これより多くは読み上げない
const say = (name, values) => formatMessage({ key: `landProfile.${name}`, values }, LANGUAGE);
const roundHeight = (height) => String(Number(height.toFixed(1)));

/** グラフの字。sides は、線の両端の向きの名。 @param {{ start: string, end: string }} sides */
const createLandProfileWords = (sides) => {
  // x は「ここ」からの m
  const placeOf = (x) => (x === 0 ? say("here") : say("place", { side: x < 0 ? sides.start : sides.end, distance: String(Math.abs(x)) }));
  return {
    height: (height) => say("height", { height: String(height) }),
    here: (height) => (height === null ? say("here") : say("hereWithHeight", { height: String(height) })),
    place: placeOf,
    gap: (state) => say(state === "absent" ? "absent" : "unread"),
    change: (direction) => say(direction),
    landform: findLandformName,
    /** ends と here の高さは、無ければ null。gaps は、「ここ」から測った from と to。 */
    reading({ length, ends, here, gaps, summary }) {
      const message = (name, values) => ({ key: `landProfile.reading.${name}`, values }), change = toLandChangeMessage(summary, sides);
      const endOf = (side) => (ends[side] === null ? [] : [message("end", { side: sides[side], height: roundHeight(ends[side]) })]);
      return formatSentences([
        message("line", { ...sides, length: String(length) }),
        ...endOf("start"), ...(here === null ? [] : [message("here", { height: String(here) })]), ...endOf("end"),
        ...(change ? [change] : []),
        ...gaps.slice(0, MAX_READ_GAPS).map(({ state, from, to }) => message(state === "absent" ? "absent" : "unread", { from: placeOf(from), to: placeOf(to) })),
        ...(gaps.length > MAX_READ_GAPS ? [message("moreGaps", { count: String(gaps.length - MAX_READ_GAPS) })] : []),
      ], LANGUAGE);
    },
  };
};

export { toLandChangeMessage, createLandProfileWords };
