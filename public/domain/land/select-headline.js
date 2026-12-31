// 見出しに、明治期の地図と、いまの地形のどちらを使うか。使えなかったわけも、いっしょに返す。
//   順は「昔なんだったか」への近さ。明治期の面 → いまの地形 → どちらも無ければ、そのわけ。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuSelectHeadline

/**
 * @typedef {"noLandform" | "landformUnread" | "bothUnread" | "line" | "noClass" | "absent" | "unread" | "unknownColor" | "coarse"} Gap
 *   noLandform: いまの地形の区分が無い ／ landformUnread: いまの地形を読めない ／ bothUnread: どちらも読めない
 *   line: 明治期の地図に、線の物だけが在る ／ noClass: 色が無い ／ absent: 地図が無い ／ unread: 読めない ／ unknownColor: 凡例に無い色
 *   coarse: いまの地形は、広い地図の区分
 * @typedef {object} Headline
 * @property {"landCover" | "landform" | null} from
 * @property {object | null} value  見出しに使う LandCover か Landform
 * @property {object | null} other  使わなかったほうの資料に在った物。無いか、読めなければ null
 * @property {Gap[]} gaps  見出しの下で言うこと。from が null なら、先頭が見出しになる
 */

// unknownColor は、読めなかったのでも、色が無いのでもない。state より先に見る
const landCoverGapOf = ({ state, reason, value }) =>
  value ? "line"
    : reason === "unknownColor" ? "unknownColor"
    : state === "unreachable" ? "unread"
    : state === "absent" ? "absent" : "noClass";

/**
 * どちらも答えの形（domain/answer.js）で受け取る。まだ届いていなければ null を渡す。1 つでも届いていなければ、返りも null。
 * @returns {Headline | null}
 */
const selectHeadline = (landform, landCover) => {
  if (!landform || !landCover) return null;
  const reading = landform.value, natural = reading?.natural ?? null, drawn = landCover.value;
  const landformGap = reading ? null : landform.state === "unreachable" ? "landformUnread" : "noLandform";
  const coarse = reading?.isCoarse ? ["coarse"] : [];

  // 線で描かれた物は、土地が何だったかの答えではない
  if (drawn && !drawn.isLine) return { from: "landCover", value: drawn, other: natural, gaps: landformGap ? [landformGap] : coarse };
  const landCoverGap = landCoverGapOf(landCover);
  if (natural) return { from: "landform", value: natural, other: drawn, gaps: [landCoverGap, ...coarse] };

  const isLandCoverUnread = landCoverGap === "unread";
  const gaps = !isLandCoverUnread ? [landformGap] : landformGap === "landformUnread" ? ["bothUnread"] : [landformGap, "unread"];
  return { from: null, value: null, other: drawn, gaps };
};

export { selectHeadline };
globalThis.KonjakuSelectHeadline = { selectHeadline };   // globalThis から引いている側（検査）のための橋
