// 同じ場所の絵を、どの順で並べ、はじめにどれを見せるか。明治期の地図 → 空中写真が残る年代（古い順） → いま。
//   字は持たない。年代の名も説明も、画面が key から引く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuArrangePhotos

import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { remainingEras } = KonjakuPhotoHistory;

/**
 * @typedef {{ key: "landCover", tile: string, tilePixel: number[] }} LandCoverPicture  tilePixel は [タイルの x, y, その中の画素の x, y]
 * @typedef {{ key: import("../../domain/past/photo-history.js").EraKey }} EraPicture
 * @typedef {{ key: "latest" }} LatestPicture
 * @typedef {LandCoverPicture | EraPicture | LatestPicture} Picture
 */

/** 画素の位置まで分かっているときだけ、絵を出す。資料が作られていない地域では、タイルの住所は在っても、画素が無い。 */
const toLandCoverPicture = ({ evidence }) => evidence?.tile && Array.isArray(evidence.pixel) && evidence.pixel.length === 4
  ? [{ key: "landCover", tile: evidence.tile, tilePixel: evidence.pixel }] : [];

/**
 * @param {object} given
 * @param {import("../../domain/answer.js").Answer<object>} given.landCover  その点の明治期の答え
 * @param {import("../../domain/past/photo-history.js").PhotoHistory} given.photoHistory
 * @param {boolean} given.hasLatest  いまの写真も並べるか
 * @param {Picture["key"] | null} [given.selectedKey]  もう選んである絵。描き直しても、並びに在ればそのまま選ぶ
 * @returns {{ pictures: Picture[], first: Picture | null }}  first は、はじめに見せる 1 枚。1 枚も無ければ null
 */
const arrangePhotos = ({ landCover, photoHistory, hasLatest, selectedKey = null }) => {
  const pictures = [
    ...toLandCoverPicture(landCover),
    ...remainingEras(photoHistory).map(({ key }) => ({ key })),
    ...(hasLatest ? [{ key: "latest" }] : []),
  ];
  return { pictures, first: pictures.find(({ key }) => key === selectedKey) ?? pictures[0] ?? null };
};

export { arrangePhotos };
globalThis.KonjakuArrangePhotos = { arrangePhotos };   // globalThis から引いている側（検査）のための橋
