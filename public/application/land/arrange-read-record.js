// くわしく画面のいちばん下、どこから読んだかの記録に、どの行を、どの順で出すか。読めなかった物が在るかも答える。
//   字は持たない。行の名と中身は、画面が source と state から決める。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuArrangeReadRecord

import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { unreadEras } = KonjakuPhotoHistory;

/**
 * @typedef {{ source: "landform" | "artificial" | "landCover" | "elevation" | "photos", state: "read" | "omitted" | "unread", evidence: object | null }} ReadRow
 *   read: 読んだ所を出す ／ unread: 読めなかったと言う
 *   omitted: 行を出さない。資料が無いか、控えから読んだ所の記録だけが欠けている。読めなかったとは言わない
 *   photos は、いつも read。読めなかった年代の数は、行の中で言う
 */

const createRow = (source, evidence, isUnread) => (evidence?.tile ? { source, state: "read", evidence } : { source, state: isUnread ? "unread" : "omitted", evidence: null });

/**
 * どれも答えの形で受け取る。elevation は、読めなかったとき null でもよい。
 * @returns {{ rows: ReadRow[], hasUnread: boolean }}
 */
const arrangeReadRecord = ({ landform, landCover, elevation, photoHistory }) => {
  // 区分が無いのと読めないのを分ける。区分が在れば、記録が欠けていても、読めなかったのではない
  const natural = landform.value, artificial = natural?.artificial;
  const rows = [
    createRow("landform", natural && landform.evidence, !natural && landform.state !== "empty" && landform.state !== "absent"),
    createRow("artificial", artificial?.value && artificial.evidence, artificial?.state === "unreachable"),
    createRow("landCover", landCover.evidence, landCover.state === "unreachable"),
    createRow("elevation", elevation?.evidence, !elevation || elevation.state === "unreachable"),
    { source: "photos", state: "read", evidence: null },
  ];
  return { rows, hasUnread: rows.some(({ state }) => state === "unread") || unreadEras(photoHistory).length > 0 };
};

export { arrangeReadRecord };
globalThis.KonjakuArrangeReadRecord = { arrangeReadRecord };   // globalThis から引いている側（検査）のための橋
