// 選んだ場所の近くに、災害の碑・散歩道・土地の境目が在るか。資料の種類ごとに登録し、届いた分から、まとめて知らせる。
//   碑と散歩道は、場所を渡さずに全部を読む。渡すと、見ている地方が配信元へ伝わる。
//   答えは決まった形で、まだ届いていない物は null。「まだ」と「読めなかった」を混ぜない。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuFindNearby

import * as KonjakuPosition from "../position.js";
import * as KonjakuAnswerType from "../../domain/answer.js";
import * as KonjakuErrorCode from "../../domain/error-code.js";
import * as KonjakuNearby from "../../domain/nearby/nearby.js";

const { createChannel } = KonjakuPosition, { createAnswer } = KonjakuAnswerType, { ERROR_CODE } = KonjakuErrorCode;
const { MONUMENT_RANGES, selectNearestMonuments, isNearAnyWalk, findNearbyWalk, createBorderItem, sortByDistance, statesOf, combineStates, isNearestCertain } = KonjakuNearby;

/**
 * @template T
 * @typedef {import("../../domain/answer.js").Answer<T>} Answer
 */
/**
 * @typedef {import("../../domain/point/point.js").Point} Point
 * @typedef {import("../../domain/nearby/nearby.js").NearbyItem} NearbyItem
 * @typedef {import("../../domain/nearby/nearby.js").NearbyState} NearbyState
 * @typedef {() => Promise<Answer<import("../../domain/nearby/nearby.js").Monument[]>>} ReadMonuments  全国の碑
 * @typedef {() => Promise<Answer<{ walks: import("../../domain/nearby/nearby.js").Walk[], note: string }>>} ReadWalks  note は出典の字
 *
 * @typedef {object} NearbySource  資料の種類 1 つ
 * @property {"monuments" | "walk" | "border"} kind
 * @property {(point: Point, options: { isRetry: boolean }) => Answer<object> | Promise<Answer<object>>} find  もう読んである物なら、答えをすぐ返す。「まだ」を挟まない
 * @property {(value: object) => NearbyItem[]} [toItems]  一覧に並べる物。並べない種類には無い
 * @property {() => boolean} [hasFailed]  答えは出せていても、資料を読めていないか
 *
 * @typedef {object} NearbyFound
 * @property {Point | null} point  null なら、しまってある
 * @property {{ monuments: Answer<NearbyItem[]> | null, walk: Answer<import("../../domain/nearby/nearby.js").NearbyWalk & { note: string }> | null, border: Answer<import("../../domain/land/find-border.js").LandBorder> | null }} answers
 * @property {{ monuments: NearbyState, walk: NearbyState, border: NearbyState }} states
 * @property {NearbyState} summary  3 つを合わせた物
 * @property {NearbyItem[]} items  碑と境目を、近い順に
 * @property {boolean} isNearestCertain  先頭を「いちばん近い」と言い切れるか
 */

const createUnread = () => createAnswer({ errorCode: ERROR_CODE.badResponse });
// 値の無い答えを「読めない」にする。読めなかったわけが在れば残す
const toUnread = (answer) => (answer?.state === "unreachable" ? answer : createUnread());

/** 資料ごとの答えを、画面が使う形にまとめる。
 *  @returns {NearbyFound} */
const summarize = (point, answers, candidates) => {
  const states = statesOf(answers), items = sortByDistance(candidates);
  return { point, answers, states, summary: combineStates(...Object.values(states)), items, isNearestCertain: isNearestCertain(answers, items) };
};

/** 選んだ場所を受け取り、登録してある種類に渡し、届くたびに知らせる。資料の中身は知らない。 */
const createNearby = () => {
  const sources = new Map(), answers = new Map(), channel = createChannel();
  let place = null;   // 同じ点へ移しても、別の物になる。遅れて届いた前の答えを、見分けるため

  const notify = () => {
    const found = { monuments: null, walk: null, border: null, ...Object.fromEntries(answers) };
    const items = [...sources.values()].flatMap(({ kind, toItems }) => (toItems && found[kind]?.value ? toItems(found[kind].value) : []));
    channel.publish(summarize(place?.point ?? null, found, items));
  };
  const request = (source, isRetry) => {
    const { kind } = source, requestedPlace = place;
    const receive = (answer) => { if (requestedPlace === place && sources.get(kind) === source) { answers.set(kind, answer ?? createUnread()); notify(); } };
    answers.delete(kind);
    let answer;
    try { answer = source.find(place.point, { isRetry }); } catch { answer = createUnread(); }
    if (typeof answer?.then === "function") answer.then(receive, () => receive(null)); else answers.set(kind, answer ?? createUnread());
  };
  const needsRetry = ({ kind, hasFailed }) => statesOf({ [kind]: answers.get(kind) })[kind] === "unreachable" || !!hasFailed?.();

  return {
    /** @param {NearbySource} source  返すのは、解除する関数 */
    register(source) {
      if (sources.has(source.kind)) throw new Error(`registered twice: ${source.kind}`);
      sources.set(source.kind, source);
      if (place) { request(source, false); notify(); }
      return () => { if (sources.get(source.kind) !== source) return; sources.delete(source.kind); answers.delete(source.kind); if (place) notify(); };
    },
    /** @param {(found: NearbyFound) => void} listener  返すのは、解除する関数 */
    subscribe: channel.subscribe,
    /** 移ったその場で 1 回、あとは届くたびに知らせる。null なら、出ている物を全部しまう。 */
    moveTo(point) {
      place = point && { point };
      answers.clear();
      if (place) for (const source of sources.values()) request(source, false);
      notify();
    },
    /** 読めなかった物だけを、頼み直す。見つかっていて一部だけ読めない物は、頼み直さない。 */
    retry() {
      if (!place) return;
      for (const source of sources.values()) if (needsRetry(source)) request(source, true);
      notify();
    },
  };
};

const hasValue = (answer) => answer?.state === "ok" && !!answer.value;

// 場所によらず 1 回だけ読む資料。失敗も覚え、頼み直すのは isRetry のときだけ
//   answerUnread: 資料が無くても言える答え。そのときも読む。読まないと、見ている地方が配信元へ伝わる
const createSourceOnce = ({ kind, read, toAnswer, answerUnread = () => null, toItems }) => {
  let loaded = null, loading = null;
  // 知らない形で届いた物も「読めない」にする
  const load = () => loading ??= Promise.resolve().then(() => read()).catch(() => null)
    .then((answer) => { loaded = hasValue(answer) ? answer : toUnread(answer); loading = null; });
  /** いま分かっている分で答える。まだなら null。通信はしない。 */
  const peek = (point) => answerUnread(point) ?? (loaded && hasValue(loaded) ? toAnswer(loaded.value, point) : loaded);
  return {
    kind, toItems, peek,
    /** 何度呼んでも、読むのは 1 回。 */
    load: () => { if (!loaded) load(); },
    hasFailed: () => !!loaded && !hasValue(loaded),
    find(point, { isRetry }) {
      if (isRetry && loaded && !hasValue(loaded)) loaded = null;
      if (loaded) return peek(point);
      const loadingNow = load();
      return peek(point) ?? loadingNow.then(() => peek(point));
    },
  };
};

/** 読めた碑から、範囲の中を選ぶ。1 つも無ければ empty。 */
const answerMonuments = (monuments, point, range) => {
  const items = selectNearestMonuments(monuments, point, range);
  return createAnswer(items.length ? { value: items } : { reason: "noMatch" });
};

/** 災害の碑。 @param {ReadMonuments} read */
const createMonumentSource = (read) => createSourceOnce({ kind: "monuments", read, toItems: (items) => items,
  toAnswer: (monuments, point) => answerMonuments(monuments, point, MONUMENT_RANGES.nearby) });

/** 散歩道。遠い所では、読む前でも、読めなくても「無い」。関係のない断りを出さない。 @param {ReadWalks} read */
const createWalkSource = (read) => createSourceOnce({ kind: "walk", read,
  answerUnread: (point) => (isNearAnyWalk(point) ? null : createAnswer({ reason: "noMatch" })),
  toAnswer: ({ walks, note }, point) => {
    const found = findNearbyWalk(walks, point);
    return createAnswer(found ? { value: { ...found, note } } : { reason: "noMatch" });
  } });

/** 土地の境目。頼むのは、板の 1 行と同じ 1 回。 @param {NearbySource["find"]} find */
const createBorderSource = (find) => ({ kind: "border", find, toItems: (border) => [createBorderItem(border)] });

/**
 * くわしく画面の、近くの碑。radius は探した広さ（m）。無いと言うときに、字が使う。
 * @param {{ readMonuments: ReadMonuments }} ports
 * @returns {(point: Point) => Promise<{ monuments: Answer<NearbyItem[]>, radius: number }>}
 */
const createFindNearbyMonuments = ({ readMonuments }) => async (point) => {
  const all = await Promise.resolve().then(() => readMonuments()).catch(() => null);
  return { monuments: hasValue(all) ? answerMonuments(all.value, point, MONUMENT_RANGES.detail) : toUnread(all), radius: MONUMENT_RANGES.detail.radius };
};

export { createNearby, createMonumentSource, createWalkSource, createBorderSource, createFindNearbyMonuments };
globalThis.KonjakuFindNearby = { createNearby, createMonumentSource, createWalkSource, createBorderSource, createFindNearbyMonuments };   // globalThis から引いている側（検査）のための橋
