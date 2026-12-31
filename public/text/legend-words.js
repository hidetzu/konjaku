// 色の説明の字。並べた行（資料キーと色）と、出せる行の数を渡すと、小さい一覧と、押して開く一覧と、続きのボタンの字が返る。
//
// 環境: ブラウザと Node。import で読む。DOM は持たない

import { formatMessage } from "./format-message.js";
import { findLandformName, findLandCoverName } from "./land-names.js";

const LANGUAGE = "ja";
const write = (key, values) => formatMessage({ key, values }, LANGUAGE);
const nameOf = (key) => findLandformName(key) ?? findLandCoverName(key);
const markCurrent = (name) => write("legend.current", { name });

/** 名を 1 つだけ出す。省いた名が在ることは「など」で言う。「ここ」の行は、いまいる所の名だけを言う。「等」で終わる名には、重ねない。 */
const writeShort = ({ keys, isCurrent }) => {
  const name = nameOf(keys[0]);
  if (isCurrent) return markCurrent(name);
  return keys.length > 1 && !name.endsWith("等") ? write("legend.merged", { name }) : name;
};
const writeFull = ({ keys, isCurrent }) => keys.map((key, i) => isCurrent && i === 0 ? markCurrent(nameOf(key)) : nameOf(key))
  .reduce((names, name) => write("legend.names", { names, name }));

/**
 * @typedef {{ color: string, label: string, isCurrent: boolean }} LegendRow
 * @param {{ color: string, keys: string[], isCurrent: boolean }[]} rows  全部の行。isCurrent の行は、keys の先頭がいまいる所
 * @param {{ limit: number, shouldListNames?: boolean }} options  limit は、出せる行の数。shouldListNames は、小さい一覧でも名を全部並べるか（広い画面）
 * @returns {{ shown: LegendRow[], all: LegendRow[], moreText: string | null }}  moreText は、行も名も省いていなければ null
 */
const composeLegend = (rows, { limit, shouldListNames = false }) => {
  const compose = (group, writeLabel) => group.map((row) => ({ color: row.color, label: writeLabel(row), isCurrent: row.isCurrent }));
  const shownRows = rows.slice(0, limit), restCount = rows.length - shownRows.length;
  const hasHiddenName = !shouldListNames && rows.some(({ keys }) => keys.length > 1);
  return {
    shown: compose(shownRows, shouldListNames ? writeFull : writeShort),
    all: compose(rows, writeFull),
    moreText: restCount ? write("legend.moreColors", { count: restCount }) : hasHiddenName ? write("legend.showAll") : null,
  };
};

export { composeLegend };
