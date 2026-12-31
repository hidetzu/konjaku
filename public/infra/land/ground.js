// この一帯の地盤と、揺れの見込み。DOM も地図も持たない。Node から呼べる。
//
// 出どころは防災科学技術研究所 J-SHIS の Web API。
//   表層地盤     微地形区分（JNAME）／ 表層地盤増幅率（ARV）
//   揺れの見込み 今後 30 年の震度超過確率（4 段）
//
// 生の応答をそのまま第三者へ配らない。この口が返すのは要る項目だけで、応答を丸ごと通す道は作らない。
//
// 微地形と、揺れの見込みは、別々に並べる。因果でつながない。
//   揺れの見込みは、その土地の地盤だけで決まらない。同じ埋立地でも、震度6弱以上の見込みは 3 倍近く違う。
//
// 2 つのメッシュは別の格子で、範囲の重なりも一定ではない。
//   「同じ 250m 四方の値」とは言えない。言えるのは「その点を含む、別々の約 250m 四方の値」まで。
//
// 「無い」と「取れなかった」を分ける:
//   404 で、中身に NOT_FOUND の印  その範囲にデータが無い（海の上がこれ。陸のデータなので正しい）
//   印の無い 404  取れなかった。口の住所が変わったか、途中の機械が返したもの
//   それ以外の失敗 取れなかった
//   200 なのに中身が無い  壊れた返事。データの無い所はいつも印の付いた 404 で返るので、取れなかったのと同じ

// 画面に出す版の名は GROUND.credit。ここの版を替えたら、そちらも替える
const BASE = "https://www.j-shis.bosai.go.jp/map/api";
const surfaceGround = `${BASE}/sstrct/V2/meshinfo.geojson`;
const shaking = `${BASE}/pshm/Y2024/AVR/TTL_MTTL/meshinfo.geojson`;

// 出す 4 段。1 つだけ出すと切り取りになる。
//   field は J-SHIS の項目名で、ここから外へ出さない。画面に出す字は GROUND.intensity が、強さの名から決める。
const levels = [["T30_I45_PS", "lower5"], ["T30_I50_PS", "upper5"], ["T30_I55_PS", "lower6"], ["T30_I60_PS", "upper6"]].map(([field, intensity]) => ({ field, intensity }));

// 数か、数の字だけを通す。空の字や null を Number に渡すと 0 になり、「値が無い」が「ごくわずか」に化ける
const toNumber = (v) => {
  const n = typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
// 空白だけの名は、名が無いのと同じ。在る名は、前後の空白も含めて、届いた字のまま返す
const toName = (v) => (typeof v === "string" && v.trim() ? v : null);

// 印の付いた 404 だけが「無い」
const isNotFound = async (response) => response.status === 404 && (await response.json())?.error?.code === "NOT_FOUND";
const propertiesOf = (reply) => {
  const properties = Array.isArray(reply.features) ? reply.features[0]?.properties : null;
  if (!properties) throw new TypeError("no properties");
  return properties;
};

const toSoil = (reply) => {
  const { JNAME, ARV } = propertiesOf(reply), soil = { microLandform: toName(JNAME), amplification: toNumber(ARV) };
  // 名も値も無ければ、出すものが無い。黙らずに、取れなかったと言う
  return soil.microLandform === null && soil.amplification === null ? null : soil;
};
const toForecast = (reply) => {
  const properties = propertiesOf(reply), forecast = levels.map(({ field, intensity }) => ({ intensity, probability: toNumber(properties[field]) }));
  // 4 段そろわないなら出さない。切り取りになる。
  return forecast.some(({ probability }) => probability === null) ? null : forecast;
};

/**
 * 場所は住所に入るので、答えの evidence には入れない。
 * @param {{ readOutside: (url: string, options: import("../outside-reader.js").ReadOptions) => Promise<import("../../domain/answer.js").Answer<any>> }} ports
 * @returns {import("../../domain/land/ground.js").GroundRepository}
 */
const createGround = ({ readOutside }) => {
  const read = (url, { lon, lat }, source, parse) => readOutside(`${url}?position=${lon},${lat}&epsg=4612`, { source, parse, isNotFound });
  return {
    findSoilAt: (point) => read(surfaceGround, point, "soil", toSoil),
    findForecastAt: (point) => read(shaking, point, "forecast", toForecast),
  };
};

export { surfaceGround, shaking, levels as level, createGround };
globalThis.KonjakuGround = { surfaceGround, shaking, level: levels, createGround };   // まだ import していない側のための橋
