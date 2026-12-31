// 国土地理院の番号から、地形の区分を引く。番号 → 区分名は data/landform.json、区分名 → 資料キーは landform-keys.js。
//   いまの画面は、まだ使っていない。
//
// 環境: ブラウザと Node。<script src="./domain/land/landform-table.js"></script> → globalThis.KonjakuLandformTable（landform-keys.js と display-keys.js が先）
(function (g) {
  "use strict";

  const { findLandformKey } = g.KonjakuLandformKeys, { findDisplayKey } = g.KonjakuDisplayKeys;

  /** @typedef {{ readonly key: string, readonly displayKey: string }} Landform  key は資料キー、displayKey は今昔キー */

  /** namesByCode は data/landform.json の codes。返りは、番号から Landform を引く関数。表に無い番号は null。 */
  const createLandformTable = (namesByCode) => {
    const landforms = new Map(Object.entries(namesByCode).map(([code, name]) => {
      const key = findLandformKey(name);
      return [code, key && Object.freeze({ key, displayKey: findDisplayKey(key) })];
    }));
    return (code) => landforms.get(String(code ?? "")) ?? null;
  };

  g.KonjakuLandformTable = { createLandformTable };
})(typeof window === "undefined" ? globalThis : window);
