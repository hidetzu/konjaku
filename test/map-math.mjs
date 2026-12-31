// 地図の計算。検査の側で、答え合わせに使う。
//
// public/domain/geo.js とは別に書く。あちらを借りて答えを出すと、あちらが間違っても検査が通る。
// ここが正しいことは、test/unit/map-math.test.mjs が、外の文書に載っている値で見る。
// tilePosition は、ほかの名前に頼らずに書く。字にして、画面の中へも渡すため。

export const EARTH_RADIUS_M = 6378137;                               // Web メルカトルの地球（EPSG:3857）
export const METERS_PER_DEGREE = EARTH_RADIUS_M * Math.PI / 180;     // 緯度 1 度

// 経緯度 → 段 z のタイルの位置 [x, y]。端数まで持つ。画素で要るときは、z に 8 を足す（256 = 2 の 8 乗）。
export const tilePosition = (lon, lat, z) => {
  const sin = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * 2 ** z, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** z];
};
export const tileNumber = (lon, lat, z) => tilePosition(lon, lat, z).map(Math.floor);

// 段 z のタイルの位置 → 経緯度 [lon, lat]。
export const placeAt = (x, y, z) =>
  [x / 2 ** z * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI];

// その緯度の、段 z の 1 画素が何 m か。
export const metersPerPixel = (lat, z) => 2 * Math.PI * EARTH_RADIUS_M * Math.cos(lat * Math.PI / 180) / 2 ** (z + 8);

// 東へ・北へ何 m かずらした所の、経緯度 [lon, lat]。
export const shiftPlace = (lon, lat, eastM, northM) =>
  [lon + eastM / (METERS_PER_DEGREE * Math.cos(lat * Math.PI / 180)), lat + northM / METERS_PER_DEGREE];
