// 土地の高さを、段に分ける計算と、段の境。色は知らない。
//
// 環境: ブラウザと Node。import で読む

/** 散歩道ごとの、段の境（m）。その町の高い所と低い所が分かれるように選んだ物で、ほかの町に当てると、町じゅうが 1 色になる。 @type {Readonly<Record<string, readonly number[]>>} */
const HEIGHT_BOUNDARIES = Object.freeze({ kanazawa: Object.freeze([10, 15, 20, 25, 30, 40, 50]) });

/**
 * 画素ごとの、何番目の段か。1 から数える。0 は、値の無い所。
 * @param {ArrayLike<number>} heights  画素ごとの高さ（m）。値の無い所は NaN。海面より低ければ負
 * @param {readonly number[]} boundaries  段の境（m）。低い順。境ちょうどは、上の段
 * @returns {Uint8Array}
 */
const toHeightLevels = (heights, boundaries) => {
  const levels = new Uint8Array(heights.length);
  for (let i = 0; i < levels.length; i++) {
    if (Number.isNaN(heights[i])) continue;
    let passed = 0;
    while (heights[i] >= boundaries[passed]) passed++;   // 境を全部過ぎたら、比べる相手が無くて止まる
    levels[i] = passed + 1;
  }
  return levels;
};

/**
 * 映っている枚を合わせて、高さを見せてよいか。
 *   unreachable: 1 枚でも読めない。残りだけ塗ると、色の無い所が「低い所」に見える ／ pending: まだの枚が在る ／ ok: 見せてよい ／ absent: どの枚も無い
 * @param {("ok" | "absent" | "unreachable" | "pending")[]} states  1 枚ずつの状態
 * @returns {"ok" | "absent" | "unreachable" | "pending"}
 */
const combineHeightStates = (states) => /** @type {const} */ (["unreachable", "pending", "ok"]).find((state) => states.includes(state)) ?? "absent";

export { HEIGHT_BOUNDARIES, toHeightLevels, combineHeightStates };
