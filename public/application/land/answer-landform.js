// 選んだ点の地形に答える。詳しい地図 → 無ければ広い地図 → 区分が在れば、盛土や埋立の地図。
//
// 環境: ブラウザと Node。<script src="./application/land/answer-landform.js"></script> → globalThis.KonjakuAnswerLandform
(function (g) {
  "use strict";

  /**
   * @param {{ landforms: import("../../domain/land/landform-repository.js").LandformRepository }} ports
   * @returns {(point: { lon: number, lat: number }) => Promise<import("../../domain/answer.js").Answer<import("../../domain/land/landform-repository.js").LandformReading>>}
   */
  const createAnswerLandform = ({ landforms }) => async (point) => {
    const detailed = await landforms.findAt(point, "detailed");
    const isMissing = detailed.state === "empty" || detailed.state === "absent";
    const coarse = isMissing ? await landforms.findAt(point, "coarse") : null;
    // 広い地図も無ければ、詳しい地図の答え（区分が無いのか、地図が無いのか）を返す
    const natural = !coarse || coarse.state === "absent" ? detailed : coarse;
    if (natural.state !== "ok") return natural;

    const artificial = await landforms.findAt(point, "artificial");
    // 盛土や埋立だけを読めなくても、もとの地形は答える
    const isPartial = artificial.state === "unreachable";
    return {
      ...natural,
      state: isPartial ? "partial" : "ok",
      reason: isPartial ? "artificialUnread" : null,
      value: { natural: natural.value, artificial, isCoarse: natural === coarse },
    };
  };

  g.KonjakuAnswerLandform = { createAnswerLandform };
})(typeof window === "undefined" ? globalThis : window);
