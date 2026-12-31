// くわしく画面の、一帯の割合の下に出す断り。割合の丸めは、範囲の集計の検査が見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { areaCountNote } from "../../../public/text/answer.js";

const note = (more = {}, shares = {}) => areaCountNote({ transparentPixels: 0, omittedCount: 0, minPercent: 0.5, shares: { denominator: 1234567, line: [], ...shares }, ...more });
const BASE = "約 1.2km × 0.8km で数えた 1,234,567 画素の割合です。";

test("分母はいつも言う。ほかの断りは、在るときだけ、決まった順で続ける", () => {
  assert.equal(note(), BASE);
  assert.equal(note({ transparentPixels: 1 }), `${BASE}ほかに、色の付いていない画素が 1 ありました。「何も無かった」という意味ではありません。`);
  assert.equal(note({ omittedCount: 1 }), `${BASE}0.5% 未満の 1 区分は、省いています。`);
  assert.equal(note({}, { line: ["堤防"] }), `${BASE}堤防も描かれています。線なので、割合に入れていません。`);
  assert.equal(note({ transparentPixels: 98765, omittedCount: 3 }, { denominator: 1, line: ["堤防"] }),
    "約 1.2km × 0.8km で数えた 1 画素の割合です。ほかに、色の付いていない画素が 98,765 ありました。「何も無かった」という意味ではありません。0.5% 未満の 3 区分は、省いています。堤防も描かれています。線なので、割合に入れていません。");
});
