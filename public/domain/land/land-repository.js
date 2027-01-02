// 地形と、明治期の土地の区分と、標高と、下地の地図を読む口の約束。型だけで、画面は読み込まない。どこから、どの拡大率で読むかは書かない。
//   同じ 1 枚は 1 回だけ読む。読めなかったことは覚えず、次に頼まれたら読み直す。
//   範囲で読む口（readWithin）は、掛かる枚を 1 枚ずつ onMap に渡し、全部渡し終えたら返す。
//   止める signal を渡すのは readWithin だけ。止めたら、まだの枚を頼まず、onMap も呼ばない。もう頼んだ物は止めない（控えに入り、次に使える）。
//   readWithin の返りが unreachable のときは、区分の表を読めず、1 枚も頼んでいない。

/**
 * @typedef {"detailed" | "coarse" | "artificial"} LandformDetail  詳しい地図、広い地図、盛土や埋立だけの地図
 * @typedef {import("./landform.js").Landform} Landform
 * @typedef {import("../answer.js").Answer<Landform>} LandformAnswer
 *
 * @typedef {object} LandformRepository
 * @property {(point: { lon: number, lat: number }, detail: LandformDetail) => Promise<LandformAnswer>} findAt  その点の区分
 *   empty の reason: noClass（区分が付いていない）、unknownCode（表に無い番号）
 *   unreachable: 区分の表か、その 1 枚を読めない。わけは errorCode
 *   evidence: ok と empty のとき、tile（読んだ住所）、zoom、code（区分の番号。無ければ null）
 * @property {(points: { lon: number, lat: number }[], detail: LandformDetail) => Promise<LandformAnswer[]>} findAlong  線に沿った点ごとの区分。渡した順。答えは findAt と同じ
 *   1 枚ずつ順に、1 枚に 1 回だけ頼む。読めない枚が在っても、残りの枚は頼む。読めなかった枚に入る点は、全部 unreachable
 * @property {(landform: Landform) => Promise<Origin>} readOrigin  その区分の成り立ち
 * @typedef {{ why: string, risk: string }} Origin  成り立ちと、起こりうること。国土地理院の文のまま。risk は空のことがある
 * @property {(point: { lon: number, lat: number }) => Promise<LandformSurroundings>} readAround  その点の 1 枚と、まわりの 8 枚。詳しい地図
 *
 * @property {(bounds: import("../point/bounds.js").Bounds, detail: LandformDetail, options: { signal?: AbortSignal, onMap: (map: import("../answer.js").Answer<LandformMap>) => void }) => Promise<ReadResult>} readWithin  範囲に掛かる枚。1 枚ずつ順に頼む
 * @typedef {{ state: "ok" | "unreachable", errorCode: import("../error-code.js").ErrorCode | null }} ReadResult
 *
 * @typedef {object} LandformFace  区分の面 1 つ。表に無い番号の面も消さない
 * @property {Landform | null} landform  表に無い番号か、表を読めなければ null
 * @property {string | null} unknownCode  landform が null のときの番号
 * @property {object} shape  GeoJSON の geometry
 * @typedef {{ bounds: import("../point/bounds.js").Bounds, faces: LandformFace[] }} LandformMap  1 枚。番号の無い面は入れない
 * @typedef {{ bounds: import("../point/bounds.js").Bounds, maps: import("../answer.js").Answer<LandformMap>[] }} LandformMosaic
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
 *   unreachable: その 1 枚を読めない。わけは errorCode
 *   evidence: ok と empty のとき、tile（読んだ住所）と pixel（[タイル x, タイル y, 画素 x, 画素 y]）。absent のときは tile だけ
 * @property {(bounds: import("../point/bounds.js").Bounds, options: { signal?: AbortSignal, onMap: (map: import("../answer.js").Answer<LandCoverPicture>) => void }) => Promise<ReadResult>} readWithin  範囲に掛かる枚。並べて頼み、届いた順に渡す
 *
 * @typedef {{ bounds: import("../point/bounds.js").Bounds, image: CanvasImageSource, map: import("./land-cover.js").LandCoverMap }} LandCoverPicture  1 枚。色が 1 つも無くても ok
 *   map は、image の画素を区分に直した物
 */

/**
 * @typedef {object} ElevationRepository
 * @property {(point: { lon: number, lat: number }) => Promise<import("../answer.js").Answer<number>>} findAt  その点の高さ（m）
 *   empty の reason: noValue（測っていない）
 *   absent: その点の地図が無い
 *   unreachable: 読めない地図が在り、「無い」と言い切れない。わけは errorCode
 *   evidence: ok のとき、tile（読んだ住所）、pixel（[タイル x, タイル y, 画素 x, 画素 y]）、raw（書いてあった字）、meshMeters（値と値の間）
 * @property {(points: { lon: number, lat: number }[]) => Promise<import("../answer.js").Answer<number>[]>} findAlong  線に沿った点ごとの高さ（m）。渡した順。状態の分け方は findAt と同じ
 *   5m おきの地図だけを読む。10m おきの値を混ぜると、高さの変わる所が、同じ場所でもずれる。absent は、5m おきの地図が無いこと
 * @property {(bounds: import("../point/bounds.js").Bounds, options: { zoom: number, signal?: AbortSignal, onMap: (map: import("../answer.js").Answer<ElevationMap>) => void }) => Promise<ReadResult>} readWithin  範囲に掛かる枚。並べて頼み、届いた順に渡す
 *   zoom は、見せる地図の拡大の段。細かすぎて高さの地図が無い段なら、在る中でいちばん細かい地図を読む
 *
 * @typedef {{ bounds: import("../point/bounds.js").Bounds, heights: Float32Array }} ElevationMap  1 枚。値が 1 つも無くても ok
 *   heights は、256×256 の画素ごとの高さ（m）。左上から右へ。値の無い所は NaN、海面より低ければ負
 */

/**
 * @typedef {object} BasemapRepository  下地の地図。ベクトルの地図と、それが読めないときの画像の地図
 * @property {(z: number, x: number, y: number) => Promise<import("../answer.js").Answer<Uint8Array>>} readTile  ベクトルの地図の 1 枚の中身。同じ枚には同じ物を返すので、書き換えないこと
 *   absent: 地図は読めたが、そこに 1 枚が無い（遠い海など）
 *   unreachable: 読めない。わけは errorCode。地図のファイルそのものが無いときも、こちら
 * @property {() => void} preload  場所が決まる前に、目次の頭を読み始める
 * @property {(z: number, x: number, y: number) => string} urlAt  画像の地図の 1 枚の住所
 */

export {};   // 型だけのファイルを、ほかから引けるようにする。無いと、名乗っても型が確かめられない
