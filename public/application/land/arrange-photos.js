// 「昔」に並べる絵。明治期の地図 → 空中写真が残る年代（古い順） → いま。大きく並べるのは、昔といまの 2 枚。
//   字は持たない。年代の名も説明も、画面が key から引く。
//
// 環境: ブラウザと Node。import で読む

import { NO_CLASS } from "../../domain/land/land-cover.js";
import { remainingEras, selectEra } from "../../domain/past/photo-history.js";

/**
 * @typedef {{ key: "landCover", tile: string }} LandCoverPicture
 * @typedef {{ key: import("../../domain/past/photo-history.js").EraKey }} EraPicture
 * @typedef {{ key: "latest" }} LatestPicture
 */

/** 画素の位置まで分かっていて、色が在るときだけ、絵を出す。資料が作られていない地域では、タイルの住所は在っても、画素が無い。 */
const toLandCoverPicture = ({ reason, evidence }) => evidence?.tile && Array.isArray(evidence.pixel) && evidence.pixel.length === 4 && reason !== NO_CLASS.key
  ? [{ key: "landCover", tile: evidence.tile }] : [];

/**
 * @param {object} given
 * @param {import("../../domain/answer.js").Answer<object>} given.landCover  その点の明治期の答え
 * @param {import("../../domain/past/photo-history.js").PhotoHistory} given.photoHistory
 * @param {string | null} [given.selectedKey]  押して選んだ昔の絵。並びに無くなっていれば、選んでいないのと同じ
 * @returns {{ past: LandCoverPicture | EraPicture | null, latest: LatestPicture, choices: (LandCoverPicture | EraPicture)[] }}
 *   past は、大きく出す昔の 1 枚。選んでいなければ、いちばん古い写真。写真が無ければ明治期の地図。null なら、並べるのはいまの 1 枚だけ。
 *   choices は、押して選べる昔の絵。選びようが無ければ空
 */
const arrangePhotos = ({ landCover, photoHistory, selectedKey = null }) => {
  const pictures = [...toLandCoverPicture(landCover), ...remainingEras(photoHistory).map(({ key }) => ({ key }))];
  const keyToShow = pictures.some(({ key }) => key === selectedKey) ? selectedKey : selectEra(photoHistory, null)?.key;
  return { past: pictures.find(({ key }) => key === keyToShow) ?? pictures[0] ?? null, latest: { key: "latest" }, choices: pictures.length > 1 ? pictures : [] };
};

export { arrangePhotos };
