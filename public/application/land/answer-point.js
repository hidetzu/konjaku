// 選んだ点の、資料ごとの答えを取る順と、土地の境目。届くたびに、その時点の答えを全部渡す。
//   地形と明治期を同時に → 写真。順に頼むと往復が 2 回になり、全部を同時に頼むと、見出しが遅れる。
//   地形は、詳しい地図 → 無ければ広い地図 → 区分が在れば、盛土や埋立の地図。
//   画面の部品は「答えが出た」の知らせを聞いて描く。境目も、届いたら同じ知らせに入る。近くの物は、知らせを聞いて頼む。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuAnswerPoint

import * as KonjakuPosition from "../position.js";
import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuFindBorder from "../../domain/land/find-border.js";
import { restoreLandCover } from "../../domain/land/land-cover.js";
import * as KonjakuSelectHeadline from "../../domain/land/select-headline.js";
import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { createAnswer } = KonjakuAnswerType, { selectHeadline } = KonjakuSelectHeadline, { ERA_KEYS, remainingEras, unreadEras } = KonjakuPhotoHistory, { findBorder } = KonjakuFindBorder, { createChannel } = KonjakuPosition;
const { ERROR_CODE } = KonjakuErrorCode;
const createUnread = () => createAnswer({ errorCode: ERROR_CODE.badResponse });

/**
 * @param {{ landforms: import("../../domain/land/land-repository.js").LandformRepository }} ports
 * @returns {(point: { lon: number, lat: number }) => Promise<import("../../domain/answer.js").Answer<import("../../domain/land/land-repository.js").LandformReading>>}
 */
const createAnswerLandform = ({ landforms }) => async (point) => {
  const detailed = await landforms.findAt(point, "detailed");
  const isMissing = detailed.state === "empty" || detailed.state === "absent";
  const coarse = isMissing ? await landforms.findAt(point, "coarse") : null;
  // 広い地図も無ければ、詳しい地図の答え（区分が無いのか、地図が無いのか）を返す
  const natural = !coarse || coarse.state === "absent" ? detailed : coarse;
  if (natural.state !== "ok") return natural;

  const artificial = await landforms.findAt(point, "artificial");
  // 盛土や埋立だけを読めなくても、もとの地形は答える
  const isPartial = artificial.state === "unreachable";
  // 成り立ちの文も、答えと一緒に控える。分けると、控えが在るのに、文を読めない回が出る
  const origins = { natural: await landforms.readOrigin(natural.value), artificial: artificial.value && await landforms.readOrigin(artificial.value) };
  return {
    ...natural,
    state: isPartial ? "partial" : "ok",
    errorCode: isPartial ? artificial.errorCode : null,
    value: { natural: natural.value, artificial, isCoarse: natural === coarse, origins },
  };
};

/**
 * どの年代の空中写真が残っているか。例外は、その年代だけを、読めなかったことにする。
 * @param {{ photos: import("../../domain/past/photo-history.js").PhotoRepository }} ports
 * @returns {(point: { lon: number, lat: number }) => Promise<import("../../domain/past/photo-history.js").PhotoHistory>}
 */
const createAnswerPhotoHistory = ({ photos }) => async (point) => ({
  // 並べて頼む。順に頼むと、つながらないとき 7 倍待つ
  eras: await Promise.all(ERA_KEYS.map(async (key) => ({ key, answer: await photos.findAt(point, key).catch(createUnread) }))),
});
const createUnreadHistory = () => ({ eras: ERA_KEYS.map((key) => ({ key, answer: createUnread() })) });

/**
 * @typedef {import("../../domain/point/point.js").Point} Point
 * @typedef {"ok" | "absent" | "unreachable" | null} Availability  その見かたを選べるか。まだ届いていなければ null
 *
 * @typedef {object} PointAnswer  まだ届いていない物は null
 * @property {import("../../domain/answer.js").Answer<import("../../domain/land/land-repository.js").LandformReading> | null} landform
 * @property {import("../../domain/land/land-repository.js").LandCoverAnswer | null} landCover
 * @property {import("../../domain/past/photo-history.js").PhotoHistory | null} photoHistory
 * @property {{ landform: Availability, landCover: Availability, photo: Availability }} availability
 * @property {import("../../domain/land/select-headline.js").Headline | null} headline  地形と明治期の両方が届いてから
 */

// 約束した形か。控えが壊れていたり、知らない形が来たら「読めない」にする。「無い」と言うのは、無いと確かめたときだけ
const EMPTY_REASONS = ["noClass", "unknownCode", "unknownColor"];
const HAS_VALUE = {
  landform: (value) => !!(value?.natural?.key && value.natural.displayKey) && typeof value.isCoarse === "boolean",
  landCover: (value) => restoreLandCover(value?.key) !== null,
};
const isKnown = (name, answer) => answer?.state === "ok" || answer?.state === "partial" ? HAS_VALUE[name](answer.value)
  : answer?.state === "empty" ? EMPTY_REASONS.includes(answer.reason) : answer?.state === "absent" || answer?.state === "unreachable";

// 地図が在れば、この点に区分が無くても選べる。まわりには在る
const availabilityOf = (answer) => !answer ? null
  : answer.state === "absent" || answer.state === "unreachable" ? answer.state : "ok";
// 1 つも残っていなくても、読めなかった年代が在れば「無い」とは言えない
const photoAvailabilityOf = (photoHistory) => {
  if (photoHistory === null) return null;
  return remainingEras(photoHistory).length ? "ok" : unreadEras(photoHistory).length ? "unreachable" : "absent";
};

/**
 * 3 つとも、point を受け取って答えを返す関数。例外は、読めなかったことにする。
 * answerPhotoHistory は、渡さなければ頼まない。
 * photosAfter は、写真を頼み始める時。画面ごとに決める。
 *   landform: 地形が届いたら。地図画面。写真を選べるかを、明治期を待たずに出す
 *   headline: 地形と明治期の両方のあと。くわしく画面。写真の見出しが、明治期の地図を見せたかで替わる
 * @param {{ answerLandform: Function, findLandCover: Function, answerPhotoHistory?: Function, photosAfter?: "landform" | "headline" }} ports
 * @returns {(point: Point, options?: { onUpdate?: (found: PointAnswer) => void, signal?: AbortSignal }) => { landform: Promise<object>, landCover: Promise<object>, photoHistory: Promise<object | null>, done: Promise<void> }}
 *   signal が止まったら、まだの物を頼まず、onUpdate も呼ばない。もう頼んだ物は止めない（控えに入り、次に使える）。
 *   返す landform と landCover は、止めても答えが届く。先に保存した場所へ、あとから書き足すため。
 *   photoHistory は、頼まなかったら null。done と分けるのは、写真を出すのに明治期を待たせないため
 */
const createAnswerPoint = ({ answerLandform, findLandCover, answerPhotoHistory, photosAfter }) => (point, { onUpdate = () => {}, signal } = {}) => {
  const found = { landform: null, landCover: null, photoHistory: null };
  const isStopped = () => signal?.aborted ?? false;
  const receive = (name, answer) => {
    if (isStopped()) return answer;
    found[name] = answer;
    const { landform, landCover, photoHistory } = found;
    onUpdate({
      ...found,
      availability: { landform: availabilityOf(landform), landCover: availabilityOf(landCover), photo: photoAvailabilityOf(photoHistory) },
      headline: selectHeadline(landform, landCover),
    });
    return answer;
  };
  const ask = (name, read) => read(point).then((answer) => isKnown(name, answer) ? answer : createUnread(), createUnread).then((answer) => receive(name, answer));

  const landform = ask("landform", answerLandform), landCover = ask("landCover", findLandCover);
  const readPhotos = async () => {
    if (!answerPhotoHistory) return null;
    await (photosAfter === "landform" ? landform : Promise.all([landform, landCover]));
    return isStopped() ? null : receive("photoHistory", await answerPhotoHistory(point).catch(() => null) ?? createUnreadHistory());
  };
  const photoHistory = readPhotos();
  return { landform, landCover, photoHistory, done: Promise.all([landform, landCover, photoHistory]).then(() => {}) };
};

/**
 * 土地の境目。地図を 9 枚読むので、見出しのあとに頼む。
 * @param {Pick<import("../../domain/land/land-repository.js").LandformRepository, "readAround">} landforms
 * @returns {(point: { lon: number, lat: number }) => Promise<import("../../domain/answer.js").Answer<import("../../domain/land/find-border.js").LandBorder>>}
 */
const createAnswerBorder = ({ readAround }) => async (point) => {
  // 届いた面の形が崩れていて計算できないときは、読めなかったことにする
  try { return findBorder(await readAround(point), point); }
  catch { return createAnswer({ errorCode: ERROR_CODE.badResponse, source: "landform" }); }
};

// 明治期の答えを、控えの在る口に包む。控えに書くのは、区分を見分ける字だけ。読んだら、表の区分に戻す。知らない字なら値は null で、「読めない」になる
const toKept = (answer) => (answer.value ? { ...answer, value: { key: answer.value.key, displayKey: answer.value.displayKey, isLine: answer.value.isLine } } : answer);
const fromKept = (answer) => (answer?.value ? { ...answer, value: restoreLandCover(answer.value.key) } : answer);
const keepLandCover = (keep, findAt) => {
  const read = keep("landCover", async (point) => toKept(await findAt(point)));
  return async (point) => fromKept(await read(point));
};

/**
 * 1 点の答えを作る部品。地図画面とくわしく画面が、同じ物を使う（控えも同じ所）。写真をいつ頼むかは、画面ごとに違うので、ここでは決めない。
 *   landforms は、境目と同じ 1 つを使う。もう 1 つ作ると、同じタイルを 2 回読む。
 *   answerLand は、写真を頼まない。
 * @param {object} ports
 * @param {import("../../domain/land/land-repository.js").LandformRepository} ports.landforms
 * @param {import("../../domain/land/land-repository.js").LandCoverRepository} ports.landCovers
 * @param {import("../../domain/past/photo-history.js").PhotoRepository} ports.photos
 * @param {(name: string, read: Function) => Function} ports.keep  答えを、控えの在る口に包む
 * @param {(read: Function) => Function} ports.mergeRequests  同じ頼みを、1 回にまとめる
 */
const createLandAnswers = ({ landforms, landCovers, photos, keep, mergeRequests }) => {
  const answerLandform = keep("landform", createAnswerLandform({ landforms })), findLandCover = keepLandCover(keep, landCovers.findAt);
  const answerPhotoHistory = mergeRequests(keep("photoHistory", createAnswerPhotoHistory({ photos })));
  return { answerLandform, findLandCover, answerPhotoHistory, answerBorder: createAnswerBorder(landforms), answerLand: createAnswerPoint({ answerLandform, findLandCover }) };
};

// 足元の区分が無ければ境目も無く、読めなければ境目も読めない
const borderWithoutLandform = ({ state, errorCode }) => createAnswer(state === "unreachable"
  ? { errorCode: errorCode ?? ERROR_CODE.badResponse, source: "landform" } : { reason: "noLandformHere", source: "landform" });

/**
 * @typedef {import("../../domain/answer.js").Answer<import("../../domain/land/find-border.js").LandBorder>} BorderAnswer
 * @typedef {import("../../domain/answer.js").Answer<import("../../domain/point/displacement.js").Displacement>} NearestWaterAnswer
 *
 * @typedef {PointAnswer & { point: Point, signal: AbortSignal, border: BorderAnswer | null, nearestWater: NearestWaterAnswer | null, findBorder: FindBorder | null }} AnswerNotice
 *   signal は、同じ場所の知らせで同じ物。次の場所が決まると止まる。findBorder は、地形が届くまで null。
 *   border と nearestWater（いちばん近い昔の水面）は、まだ届いていなければ null
 * @typedef {(options?: { isRetry?: boolean }) => Promise<BorderAnswer>} FindBorder
 *   だれが何度呼んでも、頼むのは 1 回。頼み直すのは isRetry のときだけ
 */

/** いちばん近い昔の水面。画面が塗った地図から見つけた隔たりを、答えの形にする。 @returns {NearestWaterAnswer} */
const createNearestWater = (/** @type {import("../../domain/point/displacement.js").Displacement} */ displacement) => createAnswer({ value: displacement, source: "landCover" });

/**
 * 「答えが出た」の知らせ。場所が決まったら調べ、届くたびに（地形・明治期・写真・境目）、そこまでの答えを新しい 1 つにして知らせる。選んでいる途中は知らせない。
 *   前の場所の答えは、次が決まったあとには届かない。先に保存した場所へ書き足すときは、readLatest の約束を持っておく。
 * @param {object} ports
 * @param {(listener: (place: import("../position.js").SelectedPlace) => void) => void} ports.onPlace
 * @param {ReturnType<typeof createAnswerPoint>} ports.answerPoint
 * @param {ReturnType<typeof createAnswerBorder>} ports.answerBorder
 */
const createAnswerNotice = ({ onPlace, answerPoint, answerBorder }) => {
  const channel = createChannel();
  let latest = null, putLatest = () => {};
  onPlace(({ state, point, signal }) => {
    if (state !== "selected") return;
    let border = null, answers = null;
    let found = { point, signal, landform: null, landCover: null, photoHistory: null, border: null, nearestWater: null,
      availability: { landform: null, landCover: null, photo: null }, headline: null, findBorder: null };
    const put = (more) => { if (!signal.aborted) channel.publish(found = { ...found, ...more }); };
    const askBorder = (isRetry) => {
      if (isRetry) return answerBorder(point);
      // 頼む順は、写真 → 境目。写真も、この約束を待って頼まれる
      return found.landform.value ? answers.landform.then(() => answerBorder(point)) : Promise.resolve(borderWithoutLandform(found.landform));
    };
    const findBorder = ({ isRetry = false } = {}) => {
      if (border && !isRetry) return border;
      const asked = border = askBorder(isRetry);
      asked.then((answer) => { if (asked === border) put({ border: answer }); });   // 頼み直したあとに届いた、前の頼みの答えは入れない
      return asked;
    };
    putLatest = (target, more) => { if (target === signal) put(more); };
    answers = answerPoint(point, { signal, onUpdate: (more) => {
      put({ ...more, findBorder: more.landform && findBorder });
      if (more.landform && !signal.aborted) findBorder();   // 受け手の中で、次の場所が決まっていることがある
    } });
    latest = { point, landform: answers.landform, landCover: answers.landCover, photoHistory: answers.photoHistory };
  });
  return {
    /** @type {(listener: (answer: AnswerNotice) => void) => (() => void)}  返すのは、解除する関数 */
    onAnswer: channel.subscribe,
    /** 画面が見つけた物を、答えに入れて知らせる。signal は、どの場所の物か。その場所がもう替わっていれば、入れない。 */
    put: (/** @type {AbortSignal} */ signal, /** @type {{ nearestWater: NearestWaterAnswer }} */ { nearestWater }) => putLatest(signal, { nearestWater }),
    /** いちばん新しい調べ物。landform・landCover・photoHistory は約束で、次の場所が決まっても届く。まだ無ければ null。 */
    readLatest: () => latest,
  };
};

export { createAnswerLandform, createAnswerPhotoHistory, createAnswerPoint, createAnswerBorder, createLandAnswers, createNearestWater, createAnswerNotice };
globalThis.KonjakuAnswerPoint = { createAnswerLandform, createAnswerPhotoHistory, createAnswerPoint, createAnswerBorder, createLandAnswers, createNearestWater, createAnswerNotice };   // globalThis から引いている側（検査）のための橋
