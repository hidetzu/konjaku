// くわしく画面で、読めなかった節と、調べ直す物を答え、押されたら、それだけを頼み直す。字は持たない。
//   数えるのは、取得先でなく節。同じ物が 2 つの節に出ることも、1 つの節に 2 つの物が出ることも在る。
//
// 環境: ブラウザと Node。import で読む

import { canRetry } from "../../domain/answer.js";
import { ERROR_CODE } from "../../domain/error-code.js";
import { unreadEras } from "../../domain/past/photo-history.js";

/**
 * @typedef {"head" | "time" | "height" | "why" | "ground" | "near"} Section  見出し・昔・土地の高さ・土地の成り立ち・地盤と揺れ・近く
 * @typedef {"landform" | "landCover" | "photoHistory" | "elevation" | "landProfile" | "soil" | "forecast" | "border" | "nearbyMonuments" | "area"} Name  答えの名
 */

/**
 * 届いた答えを全部受け取る。border と area は、読めなかったとき null でもよい。area は、範囲を作れない所でも null なので、読めなかったとは数えない。
 * 写真の絵だけが届かないことと、明治期の区分の説明が読めないことは、数えない。
 * @returns {{ sections: Section[], names: Name[], isAllNoConnection: boolean }}
 *   names は調べ直す物。isAllNoConnection は、わけが全部「つながらない」か。わけが分からない物が混ざれば false
 */
const arrangeUnread = ({ landform, landCover, photoHistory, elevation, landProfile, soil, forecast, border, nearbyMonuments, area }) => {
  const isUnread = (answer) => !answer || canRetry(answer), isLandformUnread = landform.state === "unreachable";
  const unreadPhotos = unreadEras(photoHistory).map(({ answer }) => answer);
  // 境目は足元の区分から測るので、足元を読めなければ、境目も読めない
  const unread = [
    isLandformUnread && { name: "landform", section: "head", codes: [landform.errorCode] },
    // 盛土や埋立だけを読めないことは、成り立ちの所で言う
    landform.state === "partial" && { name: "landform", section: "why", codes: [landform.errorCode] },
    isUnread(landCover) && { name: "landCover", section: "time", codes: [landCover.errorCode] },
    unreadPhotos.length && { name: "photoHistory", section: "time", codes: unreadPhotos.map(({ errorCode }) => errorCode) },
    isUnread(elevation) && { name: "elevation", section: "height", codes: [elevation?.errorCode] },
    isUnread(landProfile) && { name: "landProfile", section: "height", codes: [landProfile?.errorCode] },
    isUnread(soil) && { name: "soil", section: "ground", codes: [soil?.errorCode] },
    isUnread(forecast) && { name: "forecast", section: "ground", codes: [forecast?.errorCode] },
    (isLandformUnread || isUnread(border)) && { name: "border", section: "near", codes: [isLandformUnread ? landform.errorCode : border?.errorCode] },
    isUnread(nearbyMonuments.monuments) && { name: "nearbyMonuments", section: "near", codes: [nearbyMonuments.monuments.errorCode] },
    area?.tiles.unreachable && { name: "area", section: "time", codes: [area.errorCode] },
  ].filter(Boolean);
  return {
    sections: [...new Set(unread.map(({ section }) => section))],
    names: unread.map(({ name }) => name),
    isAllNoConnection: unread.length > 0 && unread.every(({ codes }) => codes.every((code) => code === ERROR_CODE.noConnection)),
  };
};

/**
 * 読めなかった物だけを、もう一度頼む口。終わるまでは、何度呼んでも 1 回。自動の 1 回は、外から読む口が付けるので、ここは知らない。
 * @param {object} ports
 * @param {Record<Name | "legend", object | null>} ports.found  届いた答え。全部がそろってから、まとめて入れ替える。途中で入れると、画面に新旧が混ざる
 * @param {() => { landform: Promise<object>, landCover: Promise<object> }} ports.readPoint  読めている分は、控えから返る
 * @param {Record<string, (found: object) => object | Promise<object>>} ports.readers  ほかの答えの、名 → 頼み方。渡すのは、そこまでの新しい答え。例外は出さない
 * @returns {() => Promise<(Name | "legend")[]>}  返すのは、替わった答えの名
 */
const createRetry = ({ found, readPoint, readers }) => {
  const readUnread = async () => {
    const { names } = arrangeUnread(found), next = { ...found }, isAsked = (name) => names.includes(name);
    const point = isAsked("landform") || isAsked("landCover") ? readPoint() : null;
    const ask = async (name) => { next[name] = await readers[name](next); };
    const askLandform = async () => {
      if (point) next.landform = await point.landform;
      // 足元を読めないままなら、境目も読めない。足元だけが読めていなかったのなら、境目はもう在る
      if (next.landform.state !== "unreachable" && (!next.border || canRetry(next.border))) await ask("border");
    };
    const askLandCover = async () => {
      if (point) next.landCover = await point.landCover;
      if (!next.legend) await ask("legend");   // 区分の説明。読めなくても節に数えないので、ほかの物と一緒に
    };
    await Promise.all([askLandform(), askLandCover(), ...names.filter((name) => !["landform", "landCover", "border"].includes(name)).map(ask)]);
    const changed = Object.keys(next).filter((name) => JSON.stringify(next[name]) !== JSON.stringify(found[name]));
    Object.assign(found, next);
    return changed;
  };
  let reading = null;
  return () => reading ??= readUnread().finally(() => { reading = null; });
};

export { arrangeUnread, createRetry };
