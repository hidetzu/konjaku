// 地形の区分を読む口の約束。型だけで、画面は読み込まない。どこから、どの拡大率で読むかは書かない。
//   同じ 1 枚は 1 回だけ読む。読めなかったことは覚えず、次に頼まれたら読み直す。
//   範囲で読む口（readWithin・readAround）は、使う所を移すときに足す。
//   signal を渡すのは readWithin だけ。頼んだ物は止めず、まだの枚を頼まないだけ。

/**
 * @typedef {"detailed" | "coarse" | "artificial"} LandformDetail  詳しい地図、広い地図、盛土や埋立だけの地図
 * @typedef {{ readonly key: string, readonly displayKey: string }} Landform  key は資料キー、displayKey は今昔キー
 * @typedef {import("../answer.js").Answer<Landform>} LandformAnswer
 *
 * @typedef {object} LandformRepository
 * @property {(point: { lon: number, lat: number }, detail: LandformDetail) => Promise<LandformAnswer>} findAt  その点の区分
 *   empty の reason: noClass（区分が付いていない）、unknownCode（表に無い番号）
 *   unreachable の reason: tableUnread、tileUnread
 *   evidence: ok と empty のとき、tile（読んだ住所）、zoom、code（区分の番号。無ければ null）
 *
 * @typedef {{ natural: Landform, artificial: LandformAnswer, isCoarse: boolean }} LandformReading
 *   artificial は、無い（empty・absent）と読めない（unreachable）を分けて持つ
 */
