// 地図に塗った明治期の土地の、色の一覧。映っている所の画素を数えて、どの区分を、どの順で並べるか。
//   名と、いくつ出すかは、使う画面が決める。
//
// 環境: ブラウザと Node。import で読む

import { measureLandCover, restoreLandCover } from "../../domain/land/land-cover.js";
import { groupLegendRows } from "../../domain/land/legend-rows.js";
import { toCssColor } from "../place/map-screen.js";

/**
 * @param {{ map: import("../../domain/land/land-cover.js").LandCoverMap, left: number, top: number }[]} parts  映っている 1 枚ずつ。left・top は、映っている所の左上から見た位置
 * @param {{ width: number, height: number }} size  映っている所の大きさ
 * @param {{ currentKey: string | null }} now  いまいる所の区分。区分が無いか、読めていなければ null
 * @returns {{ color: string, keys: string[], isCurrent: boolean }[]}  いまいる所が先頭。残りは広い順で、線で描かれた物も、画素の数で並べる。映っていない区分は入れない
 */
const listLandCoverRows = (parts, size, { currentKey }) => {
  const { shares, lines } = measureLandCover(parts, size);
  return groupLegendRows([...shares, ...lines].map(({ landCover, pixelCount }) => [landCover.key, pixelCount]), { currentKey, findColor: (key) => toCssColor(restoreLandCover(key).color) });
};

export { listLandCoverRows };
