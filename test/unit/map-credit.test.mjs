// 地図の右下の出典の字。出典を出すことと、加工したと言うことは、利用の条件なので、組み合わせの全部を字で持つ。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeMapCredit } from "../../public/text/words.js";

const PLAIN = "出典 国土地理院", PROCESSED = "出典 国土地理院（加工）", NOTE = "名前は、いまのもの　";
const VECTOR = "国土地理院最適化ベクトルタイルを加工して作成", RASTER = "国土地理院の淡色地図", PHOTO = "国土地理院の空中写真";
const HEIGHT = "国土地理院の標高タイルを加工して作成";

// 下地、写真、重ねた名 → 札、1 行目、土地の高さの色が見えているときの札
const ROWS = [
  ["vector", false, false, PROCESSED, VECTOR, PROCESSED],
  ["vector", true, false, PROCESSED, `${VECTOR}。${PHOTO}`, PROCESSED],
  ["vector", true, true, NOTE + PROCESSED, `${VECTOR}。${PHOTO}`, NOTE + PROCESSED],
  ["raster", false, false, PLAIN, RASTER, PROCESSED],
  ["raster", true, false, PLAIN, `${RASTER}。${PHOTO}`, PROCESSED],
  [null, true, false, PLAIN, PHOTO, PROCESSED],
];
for (const [basemap, showsPhoto, showsPhotoLabels, label, materials, withHeight] of ROWS) {
  const name = `下地 ${basemap ?? "無し"}・写真 ${showsPhoto ? "在り" : "無し"}・重ねた名 ${showsPhotoLabels ? "在り" : "無し"}`;
  test(`${name}: 見えている物の出典を、全部言う`, () => {
    assert.deepEqual(describeMapCredit({ basemap, showsPhoto, showsPhotoLabels, showsHeight: false }), { label, details: [materials] });
  });
  test(`${name}: 土地の高さの色が見えているあいだは、加工したことと、標高の行を足す`, () => {
    assert.deepEqual(describeMapCredit({ basemap, showsPhoto, showsPhotoLabels, showsHeight: true }),
      { label: withHeight, details: [materials, HEIGHT] });
  });
}

test("知らない下地は、例外を出す。出典を欠いたまま出さない", () => {
  for (const basemap of ["satellite", "toString", undefined]) assert.throws(() => describeMapCredit({ basemap, showsPhoto: false, showsPhotoLabels: false, showsHeight: false }), RangeError);
});
