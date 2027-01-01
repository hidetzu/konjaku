// 共通の見張り。操作から結果までに描かれた姿を全部見て、決めた順にだけ進み、途中で崩れないことを確かめる。
//   画面の読み方（look）は、ページの側から受け取る。ここは、画面の中の名を 1 つも知らない。
//   look が返す物のうち、ここが見るのは frame（器の場所と、地図が押しを受けるか）と marks（印の名 → 押せるか）だけ。
import { must } from "../lib.mjs";
import { createPressRule, watchDrawn } from "../watch-drawn.mjs";

// 器が、決まった所に在る。器ごとずれるか、画面じゅうに何かがかぶさったら false
//   狭い幅は、地図が画面いっぱいで、板は下の帯のすぐ上。幅 700 からは板が左に 320px、1024 からは 400px。上の帯は字の 2.75 倍
const isFramed = ({ isMapOpen, width, rem, map, cardLeft, cardFoot, tabsFoot }) => {
  const expected = [width >= 1024 ? 400 : width >= 700 ? 320 : 0, width >= 700 ? 2.75 * rem : 0, 0, 0, 0, 0, 0];
  return isMapOpen && [...map, cardLeft, cardFoot, tabsFoot].every((value, i) => Math.abs(value - expected[i]) < .6);
};
// 同じ姿か。数は 1px まで
const isSame = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1
  : a && b && typeof a === "object" && typeof b === "object" ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => isSame(a[key], b[key])) : a === b);

export const watchSteady = async (page, look) => {
  const drawn = await watchDrawn(page, look); let before = null, pressed = null;
  return {
    /** いままでの姿は忘れて、いまの姿を、押す前の姿として覚える。 */
    async start() { await drawn.check("ここまで", () => true); before = await page.evaluate(look); pressed = null; },
    /**
     * 押すすぐ前に呼ぶ。印 name が、出たときからいままで、同じ所に在って、ずっと押せたか。いまの姿を、押す前の姿として覚える。
     *   押す所は、いま在る所を読んで決める。動いたのを許すと、ずれた印でも押せてしまい、気づかない
     *   toPressed は、押す前の姿から、押しただけで、まだ何も起きていない姿を作る。押してから離すまでに描かれることが在るので、becomes が、押す前の姿の次に 1 つだけ許す
     */
    async readyToPress(name, { toPressed = (seen) => seen } = {}) {
      const press = createPressRule(); let first = null;
      const isReady = (seen) => {
        const mark = seen.marks[name]; first ??= mark;
        return isFramed(seen.frame) && press.isAllowed({ canPress: mark?.canPress ?? null }) && (!mark || isSame(mark, first));
      };
      await drawn.check(`${name} を押すまで、同じ所で押せる`, isReady);
      before = await page.evaluate(look);   // 前に見てから何も替わっていなければ、控えは空。いまの姿も見る
      must(isReady(before), `${name} が、押すときに、同じ所で押せない: ${JSON.stringify([first, before.marks[name]])}`);
      pressed = toPressed(before);
      must(press.isShown(), `${name} が 1 度も出ていない（この検査が何も見ていない）`);
    },
    /**
     * 押したあと、isDone になるまで。描かれた姿は、押す前と同じ → 押しただけ → through（途中だけ在ってよい姿の並び）→ isDone の順にだけ進む。戻ったら落とす。
     *   返すのは、終わりの姿と、描かれた姿の全部（seen）。
     */
    async becomes(label, isDone, { through = [] } = {}) {
      const stages = [(one) => isSame(one, before), (one) => !!pressed && isSame(one, pressed), ...through, isDone], seen = []; let reached = 0;
      const end = await drawn.wait(label, (one) => isFramed(one.frame) && isDone(one), { isAllowed: (one) => {
        seen.push(one);
        const next = stages.findIndex((isStage, i) => i >= reached && isStage(one));
        if (next >= 0) reached = next;
        return isFramed(one.frame) && next >= 0;
      } });
      return { ...end, seen };
    },
  };
};
