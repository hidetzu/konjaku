// 地形と、明治期の土地の区分を読む口の約束。型だけで、画面は読み込まない。どこから、どの拡大率で読むかは書かない。
//   同じ 1 枚は 1 回だけ読む。読めなかったことは覚えず、次に頼まれたら読み直す。
//   画面の範囲で読む口（readWithin）と、地図に置く絵（pictureOf）は、使う所を移すときに足す。
//   signal を渡すのは readWithin だけ。頼んだ物は止めず、まだの枚を頼まないだけ。

/**
 * @typedef {"detailed" | "coarse" | "artificial"} LandformDetail  詳しい地図、広い地図、盛土や埋立だけの地図
 * @typedef {import("./landform.js").Landform} Landform
 * @typedef {import("../answer.js").Answer<Landform>} LandformAnswer
 *
 * @typedef {object} LandformRepository
 * @property {(point: { lon: number, lat: number }, detail: LandformDetail) => Promise<LandformAnswer>} findAt  その点の区分
 *   empty の reason: noClass（区分が付いていない）、unknownCode（表に無い番号）
 *   unreachable の reason: tableUnread、tileUnread
 *   evidence: ok と empty のとき、tile（読んだ住所）、zoom、code（区分の番号。無ければ null）
 * @property {(landform: Landform) => Promise<Origin>} readOrigin  その区分の成り立ち
 * @typedef {{ why: string, risk: string }} Origin  成り立ちと、起こりうること。国土地理院の文のまま。risk は空のことがある
 * @property {(point: { lon: number, lat: number }) => Promise<LandformSurroundings>} readAround  その点の 1 枚と、まわりの 8 枚。詳しい地図
 *
 * @typedef {object} LandformFace  区分の面 1 つ。表に無い番号の面も消さない
 * @property {Landform | null} landform  表に無い番号か、表を読めなければ null
 * @property {string | null} unknownCode  landform が null のときの番号
 * @property {object} shape  GeoJSON の geometry
 * @typedef {{ bounds: import("../bounds.js").Bounds, faces: LandformFace[] }} LandformMap  1 枚。番号の無い面は入れない
 * @typedef {{ bounds: import("../bounds.js").Bounds, maps: import("../answer.js").Answer<LandformMap>[] }} LandformMosaic
 *   bounds は、読みに行った枚を合わせた範囲。maps の 1 つは ok ／ absent（地図が無い）／ unreachable（読めなかった）
 * @typedef {LandformMosaic & { here: import("../answer.js").Answer<LandformMap> }} LandformSurroundings  here は maps のうち、その点の 1 枚
 *
 * @typedef {{ natural: Landform, artificial: LandformAnswer, isCoarse: boolean, origins: { natural: Origin, artificial: Origin | null } }} LandformReading
 *   artificial は、無い（empty・absent）と読めない（unreachable）を分けて持つ
 */

/**
 * @typedef {import("./land-cover.js").LandCover} LandCover
 * @typedef {import("../answer.js").Answer<LandCover>} LandCoverAnswer
 *
 * @typedef {object} LandCoverRepository
 * @property {(point: { lon: number, lat: number }) => Promise<LandCoverAnswer>} findAt  その点の区分
 *   empty の reason: noClass（色が無い）、unknownColor（色は在るが、凡例のどれでもない）。「無い」と「読み取れない」を混ぜない
 *   unreachable の reason: tileUnread
 *   evidence: ok と empty のとき、tile（読んだ住所）と pixel（[タイル x, タイル y, 画素 x, 画素 y]）。absent のときは tile だけ
 */
