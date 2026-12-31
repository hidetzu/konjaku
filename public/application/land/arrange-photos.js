// 同じ場所の絵を、どの順で並べ、はじめにどれを見せるか。明治期の地図 → 空中写真が残る年代（古い順） → いま。
//   字は持たない。年代の名も説明も、画面が key から引く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuArrangePhotos

import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { remainingEras } = KonjakuPhotoHistory;
const LATEST_ZOOM = 16;   // ほかの絵と同じ広さに見える拡大率

/**
 * @typedef {{ key: "landCover", tile: string, tilePixel: number[] }} LandCoverPicture  tilePixel は [タイルの x, y, その中の画素の x, y]
 * @typedef {{ key: import("../../domain/past/photo-history.js").EraKey } & import("../../domain/past/photo-history.js").Photo} EraPicture
 * @typedef {{ key: "latest", zoom: number }} LatestPicture
 * @typedef {LandCoverPicture | EraPicture | LatestPicture} Picture
 */

/** 画素の位置まで分かっているときだけ、絵を出す。資料が作られていない地域では、タイルの住所は在っても、画素が無い。 */
const toLandCoverPicture = ({ evidence }) => evidence?.tile && Array.isArray(evidence.pixel) && evidence.pixel.length === 4
  ? [{ key: "landCover", tile: evidence.tile, tilePixel: evidence.pixel }] : [];

/**
 * @param {object} given
 * @param {import("../../domain/answer.js").Answer<object>} given.landCover  その点の明治期の答え
 * @param {import("../../domain/past/photo-history.js").PhotoHistory} given.photoHistory
 * @param {{ min: number, max: number } | null} given.latest  いまの写真が在る拡大率の幅。使わないなら null
 * @param {Picture["key"] | null} [given.selectedKey]  もう選んである絵。描き直しても、並びに在ればそのまま選ぶ
 * @returns {{ pictures: Picture[], first: Picture | null }}  first は、はじめに見せる 1 枚。1 枚も無ければ null
 */
const arrangePhotos = ({ landCover, photoHistory, latest, selectedKey = null }) => {
  const pictures = [
    ...toLandCoverPicture(landCover),
    ...remainingEras(photoHistory).map(({ key, answer: { value: { baseUrl, ext, zoom } } }) => ({ key, baseUrl, ext, zoom })),
    ...(latest ? [{ key: "latest", zoom: Math.min(Math.max(LATEST_ZOOM, latest.min), latest.max) }] : []),
  ];
  return { pictures, first: pictures.find(({ key }) => key === selectedKey) ?? pictures[0] ?? null };
};

export { arrangePhotos };
globalThis.KonjakuArrangePhotos = { arrangePhotos };   // globalThis から引いている側（検査）のための橋
