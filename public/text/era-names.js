// 空中写真の年代の呼び名と撮影者。年代の答えの並びを、画面が使う形に直す所もここに置く。
//
// 環境: ブラウザと Node。import で読む。橋は globalThis.KonjakuEraNames

import * as KonjakuPhotoHistory from "../domain/past/photo-history.js";

const { ERA_KEYS, remainingEras, unreadEras, selectEra } = KonjakuPhotoHistory;

// 撮影者は、出典の資料名に在る 2 つだけ
const ERA_NAMES = {
  1936: { label: "1936–42", sub: "陸軍撮影" },
  1945: { label: "1945–50", sub: "米軍撮影" },
  1961: { label: "1961–69", sub: "" },
  1974: { label: "1974–78", sub: "" },
  1979: { label: "1979–83", sub: "" },
  1984: { label: "1984–86", sub: "" },
  1987: { label: "1987–90", sub: "" },
};
// いまの写真。年代には数えない
const LATEST_NAME = { label: "現在", sub: "最新の空中写真" };

/** @typedef {{ key: string, label: string, sub: string }} EraView  残っている年代 1 つ */

/** 年代 1 つ（か、いまの写真 "latest"）の呼び名と撮影者。撮影者が分からなければ、sub は ""。 */
const findEraName = (key) => (key === "latest" ? LATEST_NAME : ERA_NAMES[key]);

/** @returns {EraView} */
const toEraView = ({ key }) => ({ key, ...ERA_NAMES[key] });

/**
 * 画面が並べる年代と、字に入れる数。failedCount は、読めなかった年代の数。
 * @returns {{ remaining: EraView[], failedCount: number, all: number }}  remaining は古い順
 */
const toPhotosView = (photoHistory) => ({
  remaining: remainingEras(photoHistory).map(toEraView),
  failedCount: unreadEras(photoHistory).length,
  all: ERA_KEYS.length,
});

/** 場所を替えたときに出す年代。1 つも残っていなければ null。 */
const findEraToShow = (photoHistory, selectedKey) => {
  const era = selectEra(photoHistory, selectedKey);
  return era && toEraView(era);
};

export { toPhotosView, findEraToShow, findEraName };
globalThis.KonjakuEraNames = { toPhotosView, findEraToShow, findEraName };   // globalThis から引いている側（検査）のための橋
