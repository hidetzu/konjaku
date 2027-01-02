// 線の上で、地面の高さが変わる所を言う 1 文。坂とも段とも、急かどうかも言わない。
//
// 環境: ブラウザと Node。import で読む

/**
 * 変わり目を 1 つに決められないときと、線の上に「ここ」が無いときは null。
 * @param {import("../domain/land/land-profile.js").LandProfile["summary"]} summary
 * @param {{ start: string, end: string }} sides  線の両端の向きの名（「西」と「東」など）
 */
const toLandChangeMessage = ({ change }, sides) => {
  if (!change?.seen) return null;
  const { side, direction, distance } = change.seen;
  return distance === 0
    ? { key: "landChange.fromHere", values: { side: sides[side] } }
    : { key: `landChange.${direction}`, values: { side: sides[side], distance: String(distance) } };
};

export { toLandChangeMessage };
