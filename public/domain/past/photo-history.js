// 昔の空中写真が、その点に残っているか。年代ごとの答えの並びで持ち、1 つにまとめない。「現在」の写真は入れない。
//   写真を読む口（PhotoRepository）と、絵の住所を引く口（PhotoImages）の約束も、型だけここに置く。どこから、どの拡大率で読むかは書かない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuPhotoHistory

import * as KonjakuAnswerType from "../answer.js";
import * as KonjakuErrorCode from "../error-code.js";

const { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode;

/**
 * @typedef {"1936" | "1945" | "1961" | "1974" | "1979" | "1984" | "1987"} EraKey  撮り始めの年
 * @typedef {{ key: EraKey, answer: PhotoAnswer }} Era
 * @typedef {{ eras: Era[] }} PhotoHistory  いつも 7 つ。古い順
 */

/**
 * 読む口。絵そのものも、絵の住所も渡さない。絵は、画面が、絵の口（PhotoImages）で引いた住所から読む。
 * 読めなかったことは覚えず、次に頼まれたら読み直す。signal は渡さない（渡すのは、範囲で読む口だけ）。
 *
 * @typedef {true} Photo  在る、というだけ
 * @typedef {import("../answer.js").Answer<Photo>} PhotoAnswer
 *
 * @typedef {object} PhotoRepository
 * @property {(point: { lon: number, lat: number }, eraKey: EraKey) => Promise<PhotoAnswer>} findAt  その点の、その年代の写真
 *   ok: 写っている。白紙かを調べられなかったときも ok
 *   empty の reason: blank（1 枚は在るが、この点は白紙）
 *   absent: その年代の写真が無い
 *   unreachable: その 1 枚を読めない。わけは errorCode
 *   evidence: ok と empty のとき、tile（読んだ住所）、zoom
 *
 * 絵の口。年代のキーか "latest"（いまの写真）から、絵の並べ方を引く。
 * @typedef {object} PhotoImages
 * @property {(key: EraKey | "latest") => { zoom: number, urlAt: (z: number, x: number, y: number) => string }} of
 *   zoom は、ほかの絵と並べて見せるときの拡大率。urlAt は、1 枚の住所
 */

/** 古い順 */
const ERA_KEYS = Object.freeze(["1936", "1945", "1961", "1974", "1979", "1984", "1987"]);

// 約束した形か。控えが壊れていることが在る。欠けた年代も、知らない形も「読めなかった」に入れて、「無い」とは言わない。
//   2 つの画面が別々に受け取るので、数える前に必ず通る、ここで見る
//   在ることは、値が在ることだけで見る。前の形の値（絵の住所を持っていた）が控えに残っていても、在ると読む
const isKnown = (answer) => answer?.state === "ok" ? !!answer.value
  : answer?.state === "empty" ? answer.reason === "blank" : answer?.state === "absent" || answer?.state === "unreachable";
const erasOf = (photoHistory) => ERA_KEYS.map((key) => {
  const given = Array.isArray(photoHistory?.eras) ? photoHistory.eras.find((era) => era?.key === key) : null;
  return isKnown(given?.answer) ? given : { key, answer: createAnswer({ errorCode: ERROR_CODE.badResponse }) };
});

/** 写真が残っている年代。古い順。 */
const remainingEras = (photoHistory) => erasOf(photoHistory).filter(({ answer }) => answer.state === "ok");

/** 読めなかった年代。写真が無いことと、この点が白紙なことは、読めた答えなので入れない。 */
const unreadEras = (photoHistory) => erasOf(photoHistory).filter(({ answer }) => answer.state === "unreachable");

/** 場所を替えたときに出す年代。選んでいた年代が残っていなければ、いちばん古いもの。1 つも残っていなければ null。 */
const selectEra = (photoHistory, selectedKey) => {
  const remaining = remainingEras(photoHistory);
  return remaining.find(({ key }) => key === selectedKey) ?? remaining[0] ?? null;
};

/**
 * 写っていない白紙か。ほとんど白で、むらが無いときだけ。
 * @param {ArrayLike<number>} rgba  選んだ点のまわりの画素。1 つにつき 赤・緑・青・透明度 の 4 つ
 */
const isBlank = (rgba) => {
  const brightness = [];
  for (let i = 0; i < rgba.length; i += 4) brightness.push(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  const averageOf = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const mean = averageOf(brightness);
  return mean > 250 && Math.sqrt(averageOf(brightness.map((value) => (value - mean) ** 2))) < 1;
};

export { ERA_KEYS, remainingEras, unreadEras, selectEra, isBlank };
globalThis.KonjakuPhotoHistory = { ERA_KEYS, remainingEras, unreadEras, selectEra, isBlank };   // globalThis から引いている側（検査）のための橋
