// 下地のベクトルタイル（PMTiles）の偽物。本物の代わりに page.route で返す。
//
// 本物は全国で約 17GB の 1 ファイル。ここでは、どの場所を聞かれても同じ 1 枚を返す小さなファイルを組み立てる。
//   組み立て方は公開されている仕様のとおり（PMTiles v3 と Mapbox Vector Tile 2）。国土地理院のデータは入れない。

const varint = (n) => { const b = []; for (; n >= 128; n = Math.floor(n / 128)) b.push((n % 128) | 128); b.push(n); return Buffer.from(b); };
const 数 = (番, n) => Buffer.concat([varint(番 << 3), varint(n)]);
const 塊 = (番, b) => Buffer.concat([varint((番 << 3) | 2), varint(b.length), b]);
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
const E = 4096;

// 層 1 つに、物 1 つ。属性は字か数
const 層 = (名, 種, 形, 属性 = {}) => {
  const 鍵 = Object.keys(属性), 値 = Object.values(属性);
  const 物 = Buffer.concat([塊(2, Buffer.concat(鍵.flatMap((_, i) => [varint(i), varint(i)]))), 数(3, 種),
    塊(4, Buffer.concat(形.map(varint)))]);
  return 塊(3, Buffer.concat([数(15, 2), 塊(1, Buffer.from(名)), 塊(2, 物),
    ...鍵.map((k) => 塊(3, Buffer.from(k))),
    ...値.map((v) => 塊(4, typeof v === "number" ? 数(4, v) : 塊(1, Buffer.from(v)))), 数(5, E)]));
};
const 全面 = [9, zig(0), zig(0), 26, zig(E), zig(0), zig(0), zig(E), zig(-E), zig(0), 15];
const 真ん中 = [9, zig(E / 2), zig(E / 2)];
// 1 枚（512px）の左上から (x, y) px の所に、町の名だけを置く
export const 字だけ = (x, y) => 層("Anno", 1, [9, zig(Math.round(x / 512 * E)), zig(Math.round(y / 512 * E))], { vt_code: 210, vt_text: 町 });

export const 町 = "偽物町";
export const タイル = {
  水と字: Buffer.concat([層("WA", 3, 全面), 層("Anno", 1, 真ん中, { vt_code: 210, vt_text: 町 })]),
  緑: 層("TpgphArea", 3, 全面),
  知らない層: 層("Mizu", 3, 全面),
};

// 縮尺 16 の画面が読む 15 と、14 の画面が読む 13 の、全部の場所に同じ 1 枚を置く。
//   前 は、タイルの前に挟む別の中身。版が替わると置き場がずれる、を作る
export const 地図 = ({ 中身 = タイル.水と字, 前 = Buffer.alloc(0), 縮尺 = [13, 15] } = {}) => {
  const 頭 = (4 ** 縮尺[0] - 1) / 3;
  const 番 = 縮尺.map((z) => (4 ** z - 1) / 3);
  const 目次 = Buffer.concat([varint(縮尺.length), ...番.map((n, i) => varint(i ? n - 番[i - 1] : 頭)),
    ...縮尺.map((z) => varint(4 ** z)), ...縮尺.map(() => varint(中身.length)), ...縮尺.map(() => varint(前.length + 1))]);
  const h = Buffer.alloc(127), メタ = Buffer.from("{}");
  h.write("PMTiles"); h[7] = 3;
  const タイル所 = 127 + 目次.length + メタ.length;
  [127, 目次.length, 127 + 目次.length, メタ.length, タイル所, 0, タイル所, 前.length + 中身.length, 1, 縮尺.length, 1]
    .forEach((v, i) => h.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  h[96] = 0; h[97] = 1; h[98] = 1; h[99] = 1; h[100] = Math.min(...縮尺); h[101] = Math.max(...縮尺);
  return Buffer.concat([h, 目次, メタ, 前, 中身]);
};

// Range に答える。本物と同じ見出しを付ける。版 が null なら、版を名乗らない
export const 返す = (route, 全体, 版 = "\"a\"") => {
  const [, a, b] = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range).map(Number);
  return route.fulfill({ status: 206, body: 全体.subarray(a, b + 1), headers: { ...(版 ? { etag: 版 } : {}),
    "content-type": "binary/octet-stream", "access-control-allow-origin": "*",
    "access-control-expose-headers": "etag,last-modified" } });
};
