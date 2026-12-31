// 選んだ点の、資料ごとの答えを取る順。届くたびに、その時点の答えを全部渡す。
//   地形と明治期を同時に → 写真。順に頼むと往復が 2 回になり、全部を同時に頼むと、見出しが遅れる。
//   地形の地図の選び方は answer-landform.js。いまの画面が使うのはそちらだけなので、この部品をつなぐときに、ここへ入れる。
//   境目と近くの物は、使う所を移すときに、見出しのあとへ足す。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuAnswerPoint

import * as KonjakuSelectHeadline from "../../domain/land/select-headline.js";

const { selectHeadline } = KonjakuSelectHeadline;

/**
 * @typedef {import("../../domain/point.js").Point} Point
 * @typedef {"ok" | "absent" | "unreachable" | null} Availability  その見かたを選べるか。まだ届いていなければ null
 *
 * @typedef {object} PointAnswer  まだ届いていない物は null
 * @property {import("../../domain/answer.js").Answer<import("../../domain/land/land-repository.js").LandformReading> | null} landform
 * @property {import("../../domain/land/land-repository.js").LandCoverAnswer | null} landCover
 * @property {{ eras: { key: string, answer: import("../../domain/answer.js").Answer<object> }[] } | null} photoHistory
 * @property {{ landform: Availability, landCover: Availability, photo: Availability }} availability
 * @property {import("../../domain/land/select-headline.js").Headline | null} headline  地形と明治期の両方が届いてから
 */

// 地図が在れば、この点に区分が無くても選べる。まわりには在る
const availabilityOf = (answer) => !answer ? null
  : answer.state === "absent" || answer.state === "unreachable" ? answer.state : "ok";
// 1 つも残っていなくても、読めなかった年代が在れば「無い」とは言えない
const photoAvailabilityOf = (photoHistory) => {
  if (!photoHistory) return null;
  const states = photoHistory.eras.map(({ answer }) => answer.state);
  return states.includes("ok") ? "ok" : states.includes("unreachable") ? "unreachable" : "absent";
};

/**
 * 3 つとも、point を受け取って答えを返す関数。読めなかったことも答えで返し、例外にしない。
 * photosAfter は、写真を頼み始める時。画面ごとに決める。
 *   landform: 地形が届いたら。地図画面。写真を選べるかを、明治期を待たずに出す
 *   headline: 地形と明治期の両方のあと。くわしく画面。写真の見出しが、明治期の地図を見せたかで替わる
 * @param {{ answerLandform: Function, findLandCover: Function, answerPhotoHistory: Function, photosAfter: "landform" | "headline" }} ports
 * @returns {(point: Point, options: { onUpdate: (found: PointAnswer) => void, signal?: AbortSignal }) => Promise<void>}
 *   signal が止まったら、まだの物を頼まず、onUpdate も呼ばない。もう頼んだ物は止めない（控えに入り、次に使える）
 */
const createAnswerPoint = ({ answerLandform, findLandCover, answerPhotoHistory, photosAfter }) => async (point, { onUpdate, signal }) => {
  const found = { landform: null, landCover: null, photoHistory: null };
  const isStopped = () => signal?.aborted ?? false;
  const receive = (name, answer) => {
    if (isStopped()) return;
    found[name] = answer;
    const { landform, landCover, photoHistory } = found;
    onUpdate({
      ...found,
      availability: { landform: availabilityOf(landform), landCover: availabilityOf(landCover), photo: photoAvailabilityOf(photoHistory) },
      headline: selectHeadline(landform, landCover),
    });
  };

  const landform = answerLandform(point).then((answer) => receive("landform", answer));
  const landCover = findLandCover(point).then((answer) => receive("landCover", answer));
  const readPhotos = async () => {
    await (photosAfter === "landform" ? landform : Promise.all([landform, landCover]));
    if (!isStopped()) receive("photoHistory", await answerPhotoHistory(point));
  };
  await Promise.all([landform, landCover, readPhotos()]);
};

export { createAnswerPoint };
globalThis.KonjakuAnswerPoint = { createAnswerPoint };   // globalThis から引いている側（検査）のための橋
