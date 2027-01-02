// 同じ場所の絵を、どの順で並べ、はじめにどれを見せるか。明治期の地図 → 空中写真が残る年代（古い順） → いま。
//   空中写真だけを、昔といまの 2 枚に並べるときの選び方も、ここに置く。
//   字は持たない。年代の名も説明も、画面が key から引く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuArrangePhotos

import * as KonjakuPhotoHistory from "../../domain/past/photo-history.js";

const { remainingEras, unreadEras, selectEra } = KonjakuPhotoHistory;

/**
 * @typedef {{ key: "landCover", tile: string }} LandCoverPicture
 * @typedef {{ key: import("../../domain/past/photo-history.js").EraKey }} EraPicture
 * @typedef {{ key: "latest" }} LatestPicture
 * @typedef {LandCoverPicture | EraPicture | LatestPicture} Picture
 */

/** 画素の位置まで分かっているときだけ、絵を出す。資料が作られていない地域では、タイルの住所は在っても、画素が無い。 */
const toLandCoverPicture = ({ evidence }) => evidence?.tile && Array.isArray(evidence.pixel) && evidence.pixel.length === 4
  ? [{ key: "landCover", tile: evidence.tile }] : [];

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

/**
 * 昔といまの 2 枚。昔は、押して選んだ年代か、残っている中でいちばん古い年代。
 * @param {{ photoHistory: import("../../domain/past/photo-history.js").PhotoHistory, selectedKey?: string | null }} given
 * @returns {{ past: EraPicture | null, latest: LatestPicture, choices: EraPicture[], hasUnread: boolean }}
 *   past が null なら、並べるのはいまの 1 枚だけ。choices は押して選べる年代で、選びようが無ければ空。
 *   hasUnread は、読めなかった年代が在るか。在るときは、残っていないとも、これがいちばん古いとも言えない
 */
const selectPhotoPair = ({ photoHistory, selectedKey = null }) => {
  const toPicture = ({ key }) => ({ key }), remaining = remainingEras(photoHistory), past = selectEra(photoHistory, selectedKey);
  return { past: past && toPicture(past), latest: { key: "latest" }, choices: remaining.length > 1 ? remaining.map(toPicture) : [], hasUnread: unreadEras(photoHistory).length > 0 };
};

export { arrangePhotos, selectPhotoPair };
globalThis.KonjakuArrangePhotos = { arrangePhotos };   // globalThis から引いている側（検査）のための橋
