// 地図の右下の出典の板。出典を出すことと、加工したと言うことは、利用の条件なので、組み合わせの全部を字で持つ。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeMapCredit } from "../../public/text/words.js";

const NOTE = "名前は、いまのもの", VECTOR = "国土地理院最適化ベクトルタイルを加工して作成", RASTER = "国土地理院の淡色地図";
const PHOTO = "国土地理院の空中写真", HEIGHT = "国土地理院の標高タイルを加工して作成";

// 下地、写真、重ねた名 → 行
const ROWS = [
  ["vector", false, false, [VECTOR]],
  ["vector", true, false, [VECTOR, PHOTO]],
  ["vector", true, true, [NOTE, VECTOR, PHOTO]],
  ["raster", false, false, [RASTER]],
  ["raster", true, false, [RASTER, PHOTO]],
  [null, true, false, [PHOTO]],
];
for (const [basemap, showsPhoto, showsPhotoLabels, lines] of ROWS) {
  const name = `下地 ${basemap ?? "無し"}・写真 ${showsPhoto ? "在り" : "無し"}・重ねた名 ${showsPhotoLabels ? "在り" : "無し"}`;
  test(`${name}: 見えている物の出典を、1 つ 1 行で全部言う`, () => {
    assert.deepEqual(describeMapCredit({ basemap, showsPhoto, showsPhotoLabels, showsHeight: false }), lines);
  });
  test(`${name}: 土地の高さの色が見えているあいだは、終わりに標高の行を足す`, () => {
    assert.deepEqual(describeMapCredit({ basemap, showsPhoto, showsPhotoLabels, showsHeight: true }), [...lines, HEIGHT]);
  });
}

test("加工した物が見えていれば、どの組み合わせでも、加工したと言う行が在る。無ければ言わない", () => {
  for (const basemap of ["vector", "raster", null]) for (const showsPhoto of [true, false]) for (const showsPhotoLabels of [true, false]) for (const showsHeight of [true, false]) {
    const lines = describeMapCredit({ basemap, showsPhoto, showsPhotoLabels, showsHeight });
    assert.equal(lines.some((line) => line.includes("加工して作成")), basemap === "vector" || showsHeight, JSON.stringify({ basemap, showsPhoto, showsPhotoLabels, showsHeight, lines }));
  }
});

test("知らない下地は、例外を出す。出典を欠いたまま出さない", () => {
  for (const basemap of ["satellite", "toString", undefined]) assert.throws(() => describeMapCredit({ basemap, showsPhoto: false, showsPhotoLabels: false, showsHeight: false }), RangeError);
});
