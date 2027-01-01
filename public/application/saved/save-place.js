// 場所を残す、外す、元に戻す手順。控えの写しと、いま言う 1 行を持つ。
//   先に場所だけを書き、区分と町名は届いてから書き足す。待っているあいだに閉じられても、場所は残る。
//   画面の字も、控えの置き場も知らない。
//
// 環境: ブラウザと Node。import で読む

import { isSamePoint } from "../../domain/point/point.js";
import { QUIET, toOutcome, afterSave, afterRemove, undoToRestore, afterRestore, dropIfStale, fillRecord, fillUndo } from "./saved-notice.js";

/**
 * @template T
 * @typedef {import("../../domain/answer.js").Answer<T>} Answer
 */
/**
 * @typedef {import("../../domain/point/point.js").Point} Point
 * @typedef {import("../../domain/place/place-name.js").PlaceName} PlaceName
 * @typedef {import("./saved-notice.js").SavedNotice} SavedNotice
 * @typedef {{ point: Point, landform: Answer<any> | null, landCover: Answer<any> | null }} ShownLand  画面に出ている答えと、その場所。届いていない資料は null
 * @typedef {{ value?: string, gloss?: string, meiji?: string }} SavedLand  控えに残す区分。言い切れない物は、欄ごと入れない
 */

/**
 * @param {object} ports
 * @param {object} ports.savedPlaces  { load, change, findAt, add, takeOut, putBack }。置き場は結んである。書けなかったとき、change の list は、置き場に触れない・順番が来ないなら []、控えが壊れていて読めないなら null
 * @param {(point: Point) => Promise<Answer<PlaceName>>} ports.findPlaceName
 * @param {(placeName: PlaceName | null) => string} ports.toSavedName  控えに残す 1 つの字。無ければ空
 * @param {(point: Point) => { landform: Promise<Answer<any>>, landCover: Promise<Answer<any>> }} ports.readLand
 * @param {(land: { landform: Answer<any> | null, landCover: Answer<any> | null }) => SavedLand} ports.toSavedLand
 * @param {() => number} ports.now
 * @param {() => void} ports.onChange  押した物を書き終えた。書けなかったときも呼ぶ
 * @param {() => void} ports.onSaved  足せた。外したときと、もう在ったときは呼ばない
 */
const createSavePlace = ({ savedPlaces, findPlaceName, toSavedName, readLand, toSavedLand, now, onChange, onSaved }) => {
  /** @type {SavedNotice} */
  let notice = QUIET;
  let restoring = null;   // 戻しているあいだの、押したときの 1 行。場所が替わって notice が消えても、届いた物を足せるように持つ
  let list = [], canRead = true, isWriting = false;
  let waitingAt = null;   // 残すのを書いているあいだの、押した場所。書き終える前に場所が替わったら null

  // 読めなかったときは、手持ちを捨てない
  const reload = () => {
    const loaded = savedPlaces.load();
    canRead = loaded.canWrite;
    if (canRead) list = loaded.list;
  };
  reload();

  // 書けなければ、手持ちも変えない。変えると、残っていないのに、残したと見える
  const write = async (change) => {
    const result = await savedPlaces.change(change), outcome = toOutcome(result);
    if (outcome === "written") list = result.list;
    if (outcome === "unreadable") canRead = false;
    return outcome;
  };
  // 押した物を書く。書き終えるまで、次の押しは受けない。印がまだ変わっていないので、2 度目も「足す」になる
  const writePressed = async (change) => {
    isWriting = true;
    try { return await write(change); } finally { isWriting = false; }
  };

  // あとから届いた物を、押した場所の 1 件に書き足す。外していれば、戻すほうにも足す
  const fill = async (point, more) => {
    await write((current) => {
      const filled = current.map((rec) => fillRecord(rec, point, more));
      return filled.some((rec, i) => rec !== current[i]) ? filled : current;
    });
    notice = fillUndo(notice, point, more);
    restoring = fillUndo(restoring, point, more);
  };
  const fillLand = async (point) => {
    const reading = readLand(point), [landform, landCover] = await Promise.all([reading.landform, reading.landCover]);
    const more = toSavedLand({ landform, landCover });
    if (Object.keys(more).length) await fill(point, more);
  };
  const fillName = async (point) => {
    const name = toSavedName((await findPlaceName(point)).value);
    if (name) await fill(point, { name });
  };

  const save = async (point, land) => {
    const rec = { ...point, name: null, value: null, meiji: null, gloss: "", ...(land && toSavedLand(land)), at: now() };
    waitingAt = point;
    const outcome = await writePressed((current) => savedPlaces.add(current, rec));
    notice = afterSave({ outcome, point });
    onChange();
    if (!list.includes(rec)) return;   // 書けなかったか、ほかのタブで先に残されていた
    onSaved();
    // 待たない。待つと、町名が届くまで、続けて外せない
    const isUnread = [land?.landform, land?.landCover].some((answer) => answer?.state === "unreachable");
    if (!land?.landform || !land.landCover || (isUnread && !waitingAt)) fillLand(point);   // 読めなかった物は、動いていたら聞き直す
    fillName(point);
  };
  const remove = async (point) => {
    let undo = null;   // 手持ちではなく、書くときの控えから取る。町名が、ほかのタブで入ることがある
    const outcome = await writePressed((current) => {
      const taken = savedPlaces.takeOut(current, point);
      undo = taken.undo;
      return taken.list;
    });
    notice = afterRemove({ outcome, point, undo });
    onChange();
  };

  return {
    /** 控えを読み直す。ほかのタブが変えたときと、しまわれていた画面が戻ったとき。 */
    reload,
    /** いまの場所の印と 1 行。前の場所の 1 行と、控えと食い違った 1 行は、ここで消える。
     *  @param {Point} point */
    update(point) {
      const isSaved = !!savedPlaces.findAt(list, point);
      if (waitingAt && !isSamePoint(waitingAt, point)) waitingAt = null;
      if (notice.kind !== "quiet" && !isSamePoint(notice.point, point)) notice = QUIET;
      notice = dropIfStale(notice, { isSaved, isUndoSaved: notice.kind === "removed" && !!savedPlaces.findAt(list, notice.undo.rec), canRead });
      return { isSaved, notice };
    },
    /** 足すか、外す。書き終えたら終わる。どちらにするかは、押した人が見ていた印で決める。
     *  @param {{ point: Point, land: ShownLand | null }} pressed  land がほかの場所の物なら、使わない */
    async toggle({ point, land }) {
      if (isWriting) return;
      if (savedPlaces.findAt(list, point)) await remove(point);
      else await save(point, land && isSamePoint(land.point, point) ? land : null);
    },
    /** 外した物を、時刻も名前もそのまま戻す。戻せなければ、もう一度押せる。 */
    async restore() {
      if (isWriting || notice.kind !== "removed") return;
      const started = restoring = notice;
      const outcome = await writePressed((current) => {
        const { rec, next } = undoToRestore(restoring, notice);
        return savedPlaces.putBack(current, rec, next);
      }).finally(() => { restoring = null; });
      notice = afterRestore({ outcome, started, current: notice });
      onChange();
    },
    /** 「保存しました」だけを消す。元に戻す口と、できなかった知らせは残す。 */
    dropSaved() { if (notice.kind === "saved") notice = QUIET; },
  };
};

export { createSavePlace };
globalThis.KonjakuSavePlace = { createSavePlace };   // 検査が、import を外して読むための橋
