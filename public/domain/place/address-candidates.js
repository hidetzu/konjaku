// 住所検索の候補を、検索の字に合う順に並べて絞る。使うのは、返事に在る名前・種類・市区町村の番号・位置だけ。
//   届く順は都道府県の番号順なので、そのまま先頭を選ぶと別の土地に着く（「新宿」の新宿区は 13 番目）。
//
// 環境: ブラウザと Node。import で読む。まだ import していない側には、globalThis.KonjakuAddressCandidates

/** @typedef {{ readonly title: string, readonly point: import("../point/point.js").Point }} AddressCandidate */
/**
 * 住所を探す口の約束。どこに、どう聞くかは、実装（source/place/）だけが知る。
 * @typedef {object} AddressRepository
 * @property {(query: string) => Promise<import("../answer.js").Answer<AddressCandidate[]>>} searchAddress
 *   empty: 見つからない ／ unreachable の reason: serverError（evidence の status に番号）、badResponse、timeout、noConnection
 */
/** @typedef {"address" | "transport" | "facility" | "nature" | "block" | "other"} PlaceType  block は「渋谷二丁目」のような町字 */

const PREFECTURE = /^(北海道|東京都|京都府|大阪府|.{2,3}県)/;
const BLOCK_NUMBER = /[〇一二三四五六七八九十百千0-9０-９]+丁目$/;

// 一致の強さ。小さいほど先。駅や施設は、名前が丸ごと同じときだけ上げる（「渋谷」で渋谷駅を渋谷区より先に出さない）
const MATCH = { municipality: 0, town: 1, landmark: 2, partial: 3 };
// 行政区分の格。小さいほど先
const GRADES = new Map([["区", 0], ["市", 1], ["町", 2], ["村", 3]]), NO_GRADE = 4;
const gradeOf = (name) => GRADES.get(name.slice(-1)) ?? NO_GRADE;

/** 先頭から、区分の字で終わる所までを切る。1 字目は見ない（町田市）。続く区分の字は含める（四日市市）。 */
const splitUnit = (text, suffixes) => {
  const [, name, rest] = new RegExp(`^(.[^${suffixes}]*[${suffixes}]+)(.*)$`).exec(text) ?? [];
  return name ? { name, rest } : { name: "", rest: text };
};

/** 「大阪府大阪市北区梅田」→ { city: "大阪市", ward: "北区", town: "梅田" }。都道府県で始まらなければ null。 */
const parseAddress = (title) => {
  const prefecture = PREFECTURE.exec(title)?.[0];
  if (!prefecture) return null;
  const municipality = splitUnit(title.slice(prefecture.length), "市区町村");
  const city = municipality.name.replace(/^.+?郡/, "");
  const ward = city.endsWith("市") ? splitUnit(municipality.rest, "区") : { name: "", rest: municipality.rest };
  return { city, ward: ward.name, town: ward.rest.replace(/^(大字|字)/, "") };
};

const rankAddress = (title, query) => {
  const address = parseAddress(title);
  if (!address) return [MATCH.partial, NO_GRADE];
  const { city, ward, town } = address, matched = [ward, city].filter((name) => name && name.slice(0, -1) === query);
  if (matched.length) return [MATCH.municipality, Math.min(...matched.map(gradeOf))];
  return [town === query ? MATCH.town : MATCH.partial, gradeOf(ward || city)];
};

/** 並べる順。[一致の強さ, 行政区分の格] */
const rankOf = ({ title, type }, query) => {
  if (type === "address") return rankAddress(title, query);
  if (type === "block") return [title.replace(BLOCK_NUMBER, "") === query ? MATCH.town : MATCH.partial, NO_GRADE];
  // 駅は、終わりの「駅」を省いて呼ばれる（天王洲アイル）
  const isNamed = type !== "other" && (title === query || (type === "transport" && title === `${query}駅`));
  return [isNamed ? MATCH.landmark : MATCH.partial, NO_GRADE];
};

// 番号の無い物は、約 5km より近い、いちばん近い物と同じ区域と見る。近くに無ければ、名前ごとに 1 つの区域にする
const NEAR_DEGREES = 0.045;
const distance = (from, to) => Math.hypot(from.lat - to.lat, (from.lon - to.lon) * Math.cos(from.lat * Math.PI / 180));
const groupByArea = (places) => {
  const areas = new Map(), put = (area, place) => { areas.set(area, [...areas.get(area) ?? [], place]); };
  for (const place of places) if (place.cityCode) put(place.cityCode, place);
  for (const place of places) {
    if (place.cityCode) continue;
    let nearest = `title:${place.title}`, shortest = NEAR_DEGREES;
    for (const [area, members] of areas) for (const { point } of members) {
      const length = distance(place.point, point);
      if (length < shortest) { shortest = length; nearest = area; }
    }
    put(nearest, place);
  }
  return new Map([...areas].flatMap(([area, members]) => members.map((place) => [place, area])));
};

/**
 * @param {{ title: string, type: PlaceType, cityCode: string, point: import("../point/point.js").Point }[]} places  届いた順
 * @returns {AddressCandidate[]}
 */
const selectAddressCandidates = (places, query, limit = 8) => {
  // 同じ順なら、届いた順のまま（sort は順を保つ）
  const ranked = places.map((place) => ({ place, rank: rankOf(place, query) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);
  // 同じ物が、駅の出入口などで何度も返る。同じ区域の同じ名前は、先の 1 つだけにする
  const areas = groupByArea(places), kept = new Map();
  for (const { place } of ranked) {
    const key = JSON.stringify([place.title, areas.get(place)]);
    if (!kept.has(key)) kept.set(key, place);
  }
  return [...kept.values()].slice(0, limit).map(({ title, point }) => ({ title, point }));
};

export { selectAddressCandidates };
globalThis.KonjakuAddressCandidates = { selectAddressCandidates };   // まだ globalThis から引いている側（検査）のための橋
