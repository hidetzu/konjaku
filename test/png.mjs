// PNG を、画素の色の並び（1 画素につき 赤・緑・青・透明度）にする。ブラウザを使わない検査のための口。
//   読めるのは、256 四方・1 画素 4 バイト・重ね書き無しの物だけ。国土地理院のタイルがこの形で、違えば投げる。
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";

export const toColors = (png) => {
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25], png[28]], [256, 256, 8, 6, 0]);
  const parts = [], WIDE = 256 * 4, colors = new Uint8Array(256 * WIDE);
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const lines = inflateSync(Buffer.concat(parts));
  const guess = (left, up, corner) => { const near = [left, up, corner], sum = left + up - corner, gaps = near.map((x) => Math.abs(sum - x)); return near[gaps.indexOf(Math.min(...gaps))]; };
  for (let y = 0; y < 256; y++) for (let x = 0; x < WIDE; x++) {
    const at = y * WIDE + x, left = x < 4 ? 0 : colors[at - 4], up = y ? colors[at - WIDE] : 0, corner = x < 4 || !y ? 0 : colors[at - WIDE - 4];
    colors[at] = lines[y * (WIDE + 1) + 1 + x] + [0, left, up, (left + up) >> 1, guess(left, up, corner)][lines[y * (WIDE + 1)]];
  }
  return colors;
};
