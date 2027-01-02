// ここを通る線（東西か南北）の高さを読んで答え、グラフに渡す形に直す。字は持たない。
//
// 環境: ブラウザと Node。import で読む

import { createAnswer, summarizeReads } from "../../domain/answer.js";
import { findLandformColor, findLandType } from "../../domain/land/landform.js";
import { buildLandProfile, createEastWestLine, createNorthSouthLine, sampleLandProfile } from "../../domain/land/land-profile.js";

/** @typedef {{ profile: import("../../domain/land/land-profile.js").LandProfile, here: number, isSettled: boolean }} LandProfileReading  here は「ここ」の x。isSettled は、区分まで届いたか */

const LINES = { eastWest: createEastWestLine, northSouth: createNorthSouthLine };

// 値が無いわけは、線に沿った計算が使う 2 つの名にする
const toMissing = ({ state }) => (state === "unreachable" ? "unreachable" : "absent");

/**
 * 標高が 1 点も無ければ、value は null。absent は 5m おきの標高の資料の外、empty は測っていない所。
 * 一部を読めなければ partial。区分を読めなかったことは、profile.isComplete.landforms が持つ。
 * @param {{ elevations: Pick<import("../../domain/land/land-repository.js").ElevationRepository, "findAlong">, landforms: Pick<import("../../domain/land/land-repository.js").LandformRepository, "findAlong"> }} ports
 * @returns {(point: import("../../domain/point/point.js").Point, options?: { direction?: "eastWest" | "northSouth", onHeights?: (answer: import("../../domain/answer.js").Answer<LandProfileReading>) => void }) => Promise<import("../../domain/answer.js").Answer<LandProfileReading>>}
 *   区分は枚ごとに順に頼むので、届かないと待たせる。onHeights には、標高だけで分かった分を先に渡す（isSettled が false）。
 *   そこで変わり目か、ほぼ平らと言えたなら、区分が届いても替わらない。
 */
const createAnswerLandProfile = ({ elevations, landforms }) => async (point, { direction = "eastWest", onHeights } = {}) => {
  const points = sampleLandProfile(LINES[direction](point)), places = points.map((sample) => sample.point), here = points[(points.length - 1) / 2].x;
  const found = await elevations.findAlong(places), { errorCode } = summarizeReads(found);
  if (!found.some(({ value }) => value !== null)) return createAnswer({ source: "elevation", ...(errorCode ? { errorCode } : { reason: "noValue" }) });
  const heights = found.map((answer) => answer.value ?? toMissing(answer));
  const answerWith = (classes, isSettled) => createAnswer({ source: "elevation", errorCode,
    value: { profile: buildLandProfile({ points, here, heights, landforms: classes, isWater: (landform) => findLandType(landform) === "water" }), here, isSettled } });
  onHeights?.(answerWith(places.map(() => "absent"), false));
  return answerWith((await landforms.findAlong(places, "detailed")).map((answer) => answer.value?.key ?? toMissing(answer)), true);
};

// 上下の枠。平らな所の小さなでこぼこを、山のように見せない
const MIN_HEIGHT = 10, MARGIN = .15;   // m と、上下に空ける割合
const MAX_TICKS = 4;
const toFrame = ({ min, max }) => {
  const height = Math.max(MIN_HEIGHT, (max - min) * (1 + 2 * MARGIN)), middle = (min + max) / 2;
  return { bottom: middle - height / 2, top: middle + height / 2 };
};
// 切りのよい高さ。1、2、5 の刻みのうち、多すぎないいちばん細かい物
const toTicks = ({ bottom, top }) => {
  const count = (step) => Math.floor(top / step) - Math.ceil(bottom / step) + 1;
  let step = 1;
  for (let i = 0; count(step) > MAX_TICKS; i++) step = [2, 5, 10][i % 3] * 10 ** Math.floor(i / 3);
  return Array.from({ length: count(step) }, (_, i) => (Math.ceil(bottom / step) + i) * step);
};

/**
 * @param {LandProfileReading} reading
 * @param {ReturnType<typeof import("../../text/land-profile-words.js").createLandProfileWords>} words
 * @returns {object}  グラフの部品の show に渡す物
 */
const toLineGraph = ({ profile, here }, words) => {
  const { lines, bands, range, summary } = profile, right = lines.at(-1).to, frame = toFrame(range);
  const heightAt = (x) => lines.flatMap(({ points }) => points).find((point) => point.x === x)?.height ?? null;
  // 切れ目は、両どなりの線の端まで
  const gaps = lines.flatMap(({ state, from, to }, i) => (state === "ok" ? [] : [{ state, from: lines[i - 1]?.to ?? from, to: lines[i + 1]?.from ?? to }]));
  const { change } = summary, hereHeight = heightAt(here);
  return {
    range: { left: 0, right, ...frame },
    lines: lines.filter(({ state }) => state === "ok").map(({ points }) => points.map(({ x, height }) => ({ x, y: height }))),
    gaps: gaps.map((gap) => ({ ...gap, label: words.gap(gap.state) })),   // state は、幅が足りずに字が消えた切れ目を、画面が下で言うため
    ticks: toTicks(frame).map((y) => ({ y, label: words.height(y), ...(y === 0 && { isStrong: true }) })),
    ends: { left: words.place(-here), right: words.place(right - here) },
    here: { x: here, y: hereHeight, label: words.place(0) },
    // 帯は、大きな変わり目が在るときだけ。区分の継ぎ目は、次の区分の始まりにそろえる
    bands: !change ? [] : bands.map((band, i) => ({ ...band, to: bands[i + 1]?.from ?? band.to })).filter(({ state }) => state === "ok")
      .map(({ landform, from, to }) => ({ from, to, color: findLandformColor(landform), label: words.landform(landform) })),
    marks: change ? [{ from: change.from, to: change.to, label: words.change(change.seen.direction) }] : [],
    label: words.reading({ length: right, ends: { start: heightAt(0), end: heightAt(right) }, here: hereHeight, summary,
      gaps: gaps.map(({ state, from, to }) => ({ state, from: from - here, to: to - here })) }),
  };
};

export { createAnswerLandProfile, toLineGraph };
