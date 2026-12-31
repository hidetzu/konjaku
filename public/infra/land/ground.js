// この一帯の地盤と、揺れの見込み。DOM も地図も持たない。Node から呼べる。
//
// 出どころは防災科学技術研究所 J-SHIS の Web API。
//   表層地盤     微地形区分（JNAME）／ 表層地盤増幅率（ARV）／ AVS30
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
//   キーは J-SHIS の項目名。画面に出す字は GROUND.intensity が、キーから決める。
const levels = ["T30_I45_PS", "T30_I50_PS", "T30_I55_PS", "T30_I60_PS"].map((key) => ({ key }));

// 丸めると 0% になる値がある（例: 0.000261 は、小数第 1 位で丸めると 0.0%）。
//   「0%」は「起きない」と読まれる。だから数にしない。同じ理由で、99.5% 以上も「100%」にしない。
const negligible = 0.005;
const nearlyCertain = 0.995;

const toNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// 1 つの口を叩く。印の付いた 404 だけが「無い」、それ以外の失敗は「取れなかった」。
async function fetchPoint(url, { lon, lat }, fetchFile) {
  let r;
  try {
    r = await fetchFile(`${url}?position=${lon},${lat}&epsg=4612`);
  } catch (e) {
    // 投げ分けてもらう。呼ぶ側が status と、中身（JSON で読めたとき）を載せる。
    return e?.status === 404 && e.content?.error?.code === "NOT_FOUND" ? { state: "absent" } : { state: "unreachable" };
  }
  const f = r && Array.isArray(r.features) ? r.features[0] : null;
  if (!f || !f.properties) return { state: "unreachable" };
  return { state: "ok", p: f.properties };
}

// この一帯の地盤と、揺れの見込みを引く。
//   2 つは別の口。片方だけ取れることがあるので、まとめて 1 つの状態に潰さない。
async function nearby(point, fetchFile) {
  const [s, p] = await Promise.all([fetchPoint(surfaceGround, point, fetchFile), fetchPoint(shaking, point, fetchFile)]);

  const soil = s.state === "ok"
    ? { state: "ok", microLandform: s.p.JNAME ?? null, amplification: toNumber(s.p.ARV), AVS30: toNumber(s.p.AVS) }
    : { state: s.state };

  // 名も値も無ければ、出すものが無い。黙らずに、取れなかったと言う
  if (soil.state === "ok" && soil.microLandform === null && soil.amplification === null) soil.state = "unreachable";

  const forecast = p.state === "ok"
    ? { state: "ok", level: levels.map((x) => ({ key: x.key, probability: toNumber(p.p[x.key]) }))
          .filter((x) => x.probability !== null) }
    : { state: p.state };

  // 4 段そろわないなら出さない。切り取りになる。
  if (forecast.state === "ok" && forecast.level.length !== levels.length)
    forecast.state = "unreachable", forecast.level = [];

  return { soil, forecast };
}

export { surfaceGround, shaking, levels as level, negligible, nearlyCertain, nearby };
globalThis.KonjakuGround = { surfaceGround, shaking, level: levels, negligible, nearlyCertain, nearby };   // まだ import していない側のための橋
