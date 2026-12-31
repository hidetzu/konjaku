// 下地のベクトルタイル（PMTiles）の偽物。本物の代わりに page.route で返す。
//
// 本物は全国で約 17GB の 1 ファイル。ここでは、どの場所を聞かれても同じ 1 枚を返す小さなファイルを組み立てる。
//   組み立て方は公開されている仕様のとおり（PMTiles v3 と Mapbox Vector Tile 2）。国土地理院のデータは入れない。

const varint = (n) => { const b = []; for (; n >= 128; n = Math.floor(n / 128)) b.push((n % 128) | 128); b.push(n); return Buffer.from(b); };
const countOf = (number, n) => Buffer.concat([varint(number << 3), varint(n)]);
const chunk = (number, b) => Buffer.concat([varint((number << 3) | 2), varint(b.length), b]);
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
const E = 4096;

// 層 1 つに、物 1 つ。属性は字か数
const intoLayer = (name, type, things) => {
  const key = [], valueList = [];
  const feature = things.map(([shape, attributes]) => chunk(2, Buffer.concat([
    chunk(2, Buffer.concat(Object.entries(attributes).flatMap(([k, v]) => [varint(key.push(k) - 1), varint(valueList.push(v) - 1)]))), countOf(3, type),
    chunk(4, Buffer.concat(shape.map(varint)))])));
  return chunk(3, Buffer.concat([countOf(15, 2), chunk(1, Buffer.from(name)), ...feature,
    ...key.map((k) => chunk(3, Buffer.from(k))),
    ...valueList.map((v) => chunk(4, typeof v === "number" ? countOf(4, v) : chunk(1, Buffer.from(v)))), countOf(5, E)]));
};
const layer = (name, type, shape, attributes = {}) => intoLayer(name, type, [[shape, attributes]]);
const eye = (px) => zig(Math.round(px / 512 * E));
const fullArea = [9, zig(0), zig(0), 26, zig(E), zig(0), zig(0), zig(E), zig(-E), zig(0), 15];
const middle = [9, zig(E / 2), zig(E / 2)];
// 1 枚（512px）の左上から (x, y) px の所に、町の名だけを置く
// 注記を並べる。[x, y, 番号, 字]。記号には字が無い
export const annotation = (listItems) => intoLayer("Anno", 1, listItems.map(([x, y, vt_code, vt_text]) => [[9, eye(x), eye(y)], { vt_code, ...(vt_text && { vt_text }) }]));
export const textOnly = (x, y) => annotation([[x, y, 210, town]]);
export const building = (x, y, width) => layer("BldA", 3, [9, eye(x), eye(y), 26, eye(width), 0, 0, eye(width), eye(-width), 0, 15]);

export const town = "偽物町";
export const tile = {
  waterAndText: Buffer.concat([layer("WA", 3, fullArea), layer("Anno", 1, middle, { vt_code: 210, vt_text: town })]),
  green: layer("TpgphArea", 3, fullArea),
  // 左半分が水。その真ん中を、道が横切る
  riverAndBridge: Buffer.concat([layer("WA", 3, [9, zig(0), zig(0), 26, zig(E / 2), zig(0), zig(0), zig(E), zig(-E / 2), zig(0), 15]),
    layer("RdCL", 2, [9, zig(0), zig(E / 2), 10, zig(E), zig(0)], { vt_rdctg: "国道", vt_rnkwidth: "19.5m以上" })]),
  // 縁が画素にそろわない形
  slantedRiverAndBridge: Buffer.concat([layer("WA", 3, [9, zig(0), zig(0), 26, zig(1640), zig(0), zig(820), zig(E), zig(-2460), zig(0), 15]),
    layer("RdCL", 2, [9, zig(0), zig(E / 4), 10, zig(E), zig(E / 2 + 100)], { vt_rdctg: "国道", vt_rnkwidth: "19.5m以上" })]),
  unknownLayer: layer("Mizu", 3, fullArea),
};

// 縮尺 16 の画面が読む 15 と、14 の画面が読む 13 の、全部の場所に同じ 1 枚を置く。
//   前 は、タイルの前に挟む別の中身。版が替わると置き場がずれる、を作る
export const map = ({ content = tile.waterAndText, before = Buffer.alloc(0), zoom = [13, 15] } = {}) => {
  const header = (4 ** zoom[0] - 1) / 3;
  const numbers = zoom.map((z) => (4 ** z - 1) / 3);
  const directory = Buffer.concat([varint(zoom.length), ...numbers.map((n, i) => varint(i ? n - numbers[i - 1] : header)),
    ...zoom.map((z) => varint(4 ** z)), ...zoom.map(() => varint(content.length)), ...zoom.map(() => varint(before.length + 1))]);
  const h = Buffer.alloc(127), metadata = Buffer.from("{}");
  h.write("PMTiles"); h[7] = 3;
  const tileSpot = 127 + directory.length + metadata.length;
  [127, directory.length, 127 + directory.length, metadata.length, tileSpot, 0, tileSpot, before.length + content.length, 1, zoom.length, 1]
    .forEach((v, i) => h.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  h[96] = 0; h[97] = 1; h[98] = 1; h[99] = 1; h[100] = Math.min(...zoom); h[101] = Math.max(...zoom);
  return Buffer.concat([h, directory, metadata, before, content]);
};

// Range に答える。本物と同じ見出しを付ける。版 が null なら、版を名乗らない
export const respondWith = (route, wholeText, version = "\"a\"") => {
  const [, a, b] = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range).map(Number);
  return route.fulfill({ status: 206, body: wholeText.subarray(a, b + 1), headers: { ...(version ? { etag: version } : {}),
    "content-type": "binary/octet-stream", "access-control-allow-origin": "*",
    "access-control-expose-headers": "etag,last-modified" } });
};

// 下地の絵は、描き終えた 1 枚として置かれ、じかには画素を読めない。写しを読む口 copyOf(canvas) を、ページに足す
export const addCopyOf = (page) => page.addInitScript(() => { globalThis.copyOf = (c) => { const to = document.createElement("canvas"); to.width = c.width; to.height = c.height; const p = to.getContext("2d"); p.drawImage(c, 0, 0); return p; }; });
