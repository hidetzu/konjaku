// 線に沿った高さの、画面に出す字。地面の高さが変わる所を言う 1 文と、グラフの字と、グラフの読み上げ。
//   坂とも段とも、急かどうかも言わない。
//
// 環境: ブラウザと Node。import で読む

import { bearingNames } from "./answer.js";
import { formatMessage, formatSentences } from "./format-message.js";
import { findLandformName } from "./land-names.js";

const nameLine = (name, start, end) => ({ start: bearingNames[start], end: bearingNames[end], name: formatMessage({ key: `landProfile.${name}` }, "ja") });
/** 線の両端の向きの名と、線の名。 */
const PROFILE_LINES = { eastWest: nameLine("eastWest", "W", "E"), northSouth: nameLine("northSouth", "S", "N") };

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

/**
 * 線の高さを 1 文で言う。変わり目、ほぼ平ら、の順。どちらも言えなければ null。
 * @param {import("../domain/land/land-profile.js").LandProfile} profile
 * @param {{ start: string, end: string, name: string }} line  両端の向きの名と、線の名（「東西」など）
 */
const toLandProfileMessage = ({ summary, isFlat, lines }, { start, end, name }) => toLandChangeMessage(summary, { start, end })
  ?? (isFlat ? { key: "landProfile.flat", values: { line: name, length: (lines.at(-1).to / 1000).toFixed(1) } } : null);

const LANGUAGE = "ja", MAX_READ_GAPS = 3;   // 切れている所を、これより多くは言わない
const MIN_NOTED_GAP = 25;   // m。これより短い切れ目は、線の見た目だけにして、グラフの下では言わない
const say = (name, values) => formatMessage({ key: `landProfile.${name}`, values }, LANGUAGE);
const roundHeight = (height) => String(Number(height.toFixed(1)));

/** 「ここ」だけの標高の 1 文。グラフに値が無いときに使う。 */
const toHereHeightMessage = ({ value, evidence: { source } }) => ({ key: "landProfile.note.hereFrom", values: { height: String(value), source } });

/**
 * グラフの下の注。切れている所は、隠さずに言う。変わり目を決められないことも言う。黙ると、変わり目が無いと読まれる。
 * @param {import("../application/land/land-profile-graph.js").LandProfileReading} reading
 * @param {{ graph: { gaps: { state: string, from: number, to: number }[], ticks: { isStrong?: boolean }[], here: { x: number, y: number | null } }, line: { start: string, end: string, name: string }, elevation: { value: number | null, evidence: { source: string } } | null }} shown
 *   graph は、部品に渡した物。elevation は「ここ」だけの答え。グラフの線の上に「ここ」の値が無いときに使う。無いか読めなければ null
 */
const toProfileNote = ({ profile, isSettled }, { graph: { gaps, ticks, here }, line, elevation }) => {
  const long = gaps.filter(({ from, to }) => to - from > MIN_NOTED_GAP).map((gap) => ({ ...gap, from: gap.from - here.x, to: gap.to - here.x }));
  return `${formatSentences([
    { key: "landProfile.note.line", values: { line: line.name } },
    ...(ticks.some(({ isStrong }) => isStrong) ? [{ key: "landProfile.note.sea" }] : []),
    ...(here.y !== null ? [{ key: "landProfile.note.here", values: { height: String(here.y) } }] : elevation ? [toHereHeightMessage(elevation)] : []),
    ...createLandProfileWords(line).gaps(long),
    ...(isSettled && profile.summary.key === "unknown" ? [{ key: "landProfile.note.unknown" }] : []),
  ], LANGUAGE)}。`;
};

/** グラフの字。sides は、線の両端の向きの名。 @param {{ start: string, end: string }} sides */
const createLandProfileWords = (sides) => {
  // x は「ここ」からの m
  const placeOf = (x) => (x === 0 ? say("here") : say("place", { side: x < 0 ? sides.start : sides.end, distance: String(Math.abs(x)) }));
  // gaps は、「ここ」から測った from と to
  const gapMessages = (gaps) => [
    ...gaps.slice(0, MAX_READ_GAPS).map(({ state, from, to }) => ({ key: `landProfile.reading.${state === "absent" ? "absent" : "unread"}`, values: { from: placeOf(from), to: placeOf(to) } })),
    ...(gaps.length > MAX_READ_GAPS ? [{ key: "landProfile.reading.moreGaps", values: { count: String(gaps.length - MAX_READ_GAPS) } }] : []),
  ];
  return {
    height: (height) => say("height", { height: String(height) }),
    place: placeOf,   // 0 なら「ここ」
    gap: (state) => say(state === "absent" ? "absent" : "unread"),
    change: (direction) => say(direction),
    gaps: gapMessages,
    landform: findLandformName,
    /** ends と here の高さは、無ければ null。gaps は、「ここ」から測った from と to。 */
    reading({ length, ends, here, gaps, summary }) {
      const message = (name, values) => ({ key: `landProfile.reading.${name}`, values }), change = toLandChangeMessage(summary, sides);
      const endOf = (side) => (ends[side] === null ? [] : [message("end", { side: sides[side], height: roundHeight(ends[side]) })]);
      return formatSentences([
        message("line", { start: sides.start, end: sides.end, length: String(length) }),
        ...endOf("start"), ...(here === null ? [] : [message("here", { height: String(here) })]), ...endOf("end"),
        ...(change ? [change] : []),
        ...gapMessages(gaps),
      ], LANGUAGE);
    },
  };
};

export { PROFILE_LINES, toLandChangeMessage, toLandProfileMessage, toHereHeightMessage, toProfileNote, createLandProfileWords };
