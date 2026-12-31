// その点の市区町村と町名を聞く口の約束。型だけで、画面は読み込まない。どこに聞くかは書かない。
//   場所を外へ送る。呼ぶのは、保存したときだけ。

/**
 * @typedef {{ municipality: string | null, town: string | null }} PlaceName  両方 null にはならない
 *
 * @typedef {object} PlaceNameRepository
 * @property {(point: import("../point/point.js").Point) => Promise<import("../answer.js").Answer<PlaceName>>} findAt
 *   empty の reason: noName（海の上など）
 *   partial: 町名は読めたが、市区町村の表を読めない。municipality は null ／ unreachable: 1 つも読めない。わけは errorCode
 */
