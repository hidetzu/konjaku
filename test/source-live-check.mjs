// 外のデータ（国土地理院と J-SHIS）を、いまも読めるかを確かめる。画面は開かず、本番の読む部品をじかに呼ぶ。
//   国土地理院 18 本、J-SHIS 4 本の、計 22 本。1 本ずつ、間をあけて頼む。
//
// 実行: node test/source-live-check.mjs   （引数は取らない。場所や言葉を足せると、だれかの場所を送れてしまう）
//   週 1 回と手動のときだけ（check.yml）。PR と push では走らせない。赤でも、本番に出すのは止めない。
//
// 値は見ない。相手が直すことがある。字で出すだけ。
//   赤にするのは、届かないときと、形が替わったとき（知らない番号、知らない色、消えた項目、在るはずの物が無い）。
//   ブラウザではないので、別のサイトから読む許可（CORS）が外されたことは、ここでは分からない。
import { readFile } from "node:fs/promises";
import { ERROR_CODE } from "../public/domain/error-code.js";
import { position } from "../public/domain/point/geo.js";
import { createGround } from "../public/infra/land/ground.js";
import { createGsiElevation } from "../public/infra/land/gsi-elevation.js";
import { createGsiLandCover } from "../public/infra/land/gsi-land-cover.js";
import { createGsiLandform } from "../public/infra/land/gsi-landform.js";
import { createOutsideReader } from "../public/infra/outside-reader.js";
import { createGsiPhotos } from "../public/infra/past/gsi-photos.js";
import { createGsiAddressSearch } from "../public/infra/place/gsi-address-search.js";
import { GSI, TIMEOUT_MS } from "../public/infra/verify.js";
import { findShapeFault } from "./answer-shape.mjs";
import { toColors } from "./png.mjs";

export const REQUEST_COUNT = 22;
const TILE_SIZE = 256;
const GAP_MS = 1500, RETRY_WAIT_MS = 60_000;
// 頼み直しを全部入れた上限。22 本と、住所検索の部品が自分で頼み直す 2 本と、届かなかった 20 本
const MAX_REQUESTS = 44;
// 頼む相手。断られたら、同じ組織のほかのサーバーにも、もう頼まない
const OWNERS = { "maps.gsi.go.jp": "国土地理院", "cyberjapandata.gsi.go.jp": "国土地理院", "msearch.gsi.go.jp": "国土地理院", "www.j-shis.bosai.go.jp": "J-SHIS" };
const LANDFORM_TABLE = "./data/landform.json";

// 公の場所だけ。水ぎわは、5m ごとの標高では測っていなくて、10m ごとには数が在る所（2026-12-30 に読んだ物で確かめた）
const TOYOSU = { lon: 139.7967, lat: 35.6553 }, KARUIZAWA = { lon: 138.6353, lat: 36.3418 };
const DAIBA_WATERSIDE = { lon: 139.77998, lat: 35.63531 }, SEA_OF_JAPAN = { lon: 135, lat: 40 };

const waitFor = (ms) => new Promise((done) => setTimeout(done, ms));

// 外へ出る、ただ 1 つの口。1 本ずつ、前の返事を読み終えてから間をあけて頼む。403 か 429 を返されたら、その組織にはもう頼まない
const openGate = ({ fetch, sleep }) => {
  const asked = new Set(), stopped = new Map(), faults = [], sent = [];   // sent は、頼んだ 1 本ごとの、相手・番号・秒
  let count = 0, held = 0, bytes = 0, last = Promise.resolve();
  const send = async (url) => {
    const { host } = new URL(url), owner = OWNERS[host];
    if (!owner) { faults.push(`頼む相手に入っていない ${host} へ頼もうとした`); throw new Error("unknown host"); }
    asked.add(url);
    if (stopped.has(owner)) { held++; return new Response(null, { status: stopped.get(owner) }); }
    if (count >= MAX_REQUESTS) { faults.push(`${MAX_REQUESTS} 本を超えて頼もうとした`); throw new Error("too many requests"); }
    if (count++) await sleep(GAP_MS);
    // 待つ上限は、順番が来てから数える。ほかの住所へ回されても、付いて行かない
    const record = { host, status: "返事なし", start: performance.now(), seconds: 0 };
    sent.push(record);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual" }), { status } = response;
      record.status = status;
      if (status === 403 || status === 429) stopped.set(owner, status);
      const body = await response.arrayBuffer();
      bytes += body.byteLength;
      return new Response(body.byteLength ? body : null, { status });
    } finally { record.seconds = (performance.now() - record.start) / 1000; }
  };
  return {
    asked, faults, sent, isStopped: (url) => stopped.has(OWNERS[new URL(url).host]), total: () => ({ count, held, bytes }),
    fetch: (url) => { const turn = last.then(() => send(url)); last = turn.catch(() => {}); return turn; },
  };
};

// 絵は画素の並びにする。JPEG は画素にできないので、JPEG であることだけを見る（白紙かは分からない）
const toImage = async (blob, url) => {
  const bytes = Buffer.from(await blob.arrayBuffer());
  if (!url.endsWith(".jpg")) return { colors: toColors(bytes) };
  if (bytes.readUIntBE(0, 3) !== 0xffd8ff) throw new TypeError("not a JPEG");
  return {};
};
const readPixels = ({ colors }, { left, top, size }) => {
  if (!colors) throw new TypeError("no pixels");
  return Array.from({ length: size * size }, (_, i) => {
    const x = left + i % size, y = top + Math.floor(i / size), at = (y * TILE_SIZE + x) * 4;
    return x < TILE_SIZE && y < TILE_SIZE ? [...colors.subarray(at, at + 4)] : [0, 0, 0, 0];
  }).flat();
};

const openSources = (gate) => {
  // 渡される時間切れの合図は、順番を待つあいだも進むので使わない。1 本ごとの上限は、上の口が持つ
  const reader = createOutsideReader({ timeoutMs: TIMEOUT_MS,
    fetch: async (url) => (url === LANDFORM_TABLE ? new Response(await readFile(new URL("../public/data/landform.json", import.meta.url))) : gate.fetch(url)) });
  const replies = new Map();   // 住所 → 答え。標高の 1 枚目が何と言ったかは、部品の答えに出ない
  const readOutside = async (url, options) => { const answer = await reader.read(url, options); if (url !== LANDFORM_TABLE) replies.set(url, answer); return answer; };
  const readImage = (url, source) => readOutside(url, { source, as: "blob", parse: (blob) => toImage(blob, url), isNotFound: ({ status }) => status === 404 });
  const images = { tilesUrl: GSI, readImage, readPixels };
  return { replies, landforms: createGsiLandform({ readOutside }), landCovers: createGsiLandCover(images), photos: createGsiPhotos(images), elevation: createGsiElevation({ tilesUrl: GSI, readOutside }),
    ground: createGround({ readOutside }), addresses: createGsiAddressSearch({ readOutside }) };
};

// ---- 読めた答えの見かた。おかしければ、わけを投げる。よければ、読めた値を字で返す ----
class ShapeError extends Error {}
const must = (isGood, why) => { if (!isGood) throw new ShapeError(why); };
const mustBeAbsent = ({ state }) => { must(state === "absent", "無いはずの物が在る。地図が広がったのなら、場所を選び直す"); return "無い"; };
const mustHaveClass = ({ state, reason, value, evidence }) => {
  must(state !== "absent", "在るはずの地図が無い");
  must(reason !== "unknownCode", `区分の表に無い番号 ${evidence?.code}`);
  must(state === "ok", "区分の番号が読めない");
  return `${value.key}（番号 ${evidence.code}）`;
};
const mustHaveColor = ({ state, reason, value, evidence }) => {
  must(state !== "absent", "在るはずの地図が無い");
  must(reason !== "unknownColor", `凡例に無い色（画素 ${evidence?.pixel}）`);
  return state === "ok" ? value.key : "区分なし";
};
const mustBePhoto = ({ state, value }) => {
  must(state !== "absent", "在るはずの写真が無い");
  must(state === "ok", "写真が白紙");
  return value.ext === "jpg" ? "在る（白紙かは見ていない）" : "在る";
};
// 空の値を 0 と読む部品も在るので、0 も数とみなさない
const isPositive = (value) => typeof value === "number" && value > 0;
const mustHaveSoil = ({ state, value }) => {
  must(state === "ok", "在るはずの地盤が無い");
  must(typeof value.microLandform === "string" && value.microLandform, "微地形の名（JNAME）が無い");
  must(isPositive(value.amplification), "増幅率（ARV）が数でない");
  return `${value.microLandform}、増幅率 ${value.amplification}`;
};
const mustHaveForecast = ({ state, value }) => {
  must(state === "ok", "在るはずの揺れの見込みが無い");
  must(value.length === 4 && value.every(({ probability }) => isPositive(probability) && probability <= 1), "見込みが、0 より大きく 1 までの数でない");
  return value.map(({ probability }) => probability).join("・");
};
const mustHavePlaces = ({ state, value }) => {
  must(state === "ok" && value.length > 1, "1 件より多く返るはずの言葉で、返らない");
  must(value.every(({ title, point }) => title && point), "名か位置の無い候補が在る");
  return `${value.length} 件（先頭「${value[0].title}」）`;
};
// 5m のほうが「測っていない」の印で、10m のほうが数
const mustFallBack = (sources) => ({ state, value, evidence }) => {
  const { x, y } = position(DAIBA_WATERSIDE, 15), [tileX, tileY] = [x, y].map(Math.floor);
  const detailed = [...sources.replies].find(([url]) => url.endsWith(`/dem5a/15/${tileX}/${tileY}.txt`))?.[1];
  must(detailed?.state === "ok", "5m ごとの地図が無いか、読めない");
  const cell = detailed.value[Math.floor((y - tileY) * TILE_SIZE)]?.split(",")[Math.floor((x - tileX) * TILE_SIZE)]?.trim();
  must(cell === "e", `5m ごとの地図の「測っていない」の印が e でない: ${cell}。測り直したのなら、場所を選び直す`);
  must(state === "ok" && evidence.meshMeters === 10, "10m ごとの地図に数が無い");
  return `${value}m（10m ごとの地図）`;
};

// 1 行が 1 件。標高は 2 本、ほかは 1 本を頼む。source は取得先の名で、答えの形を見る表を選ぶ。read は答えを返し、check が、その場所で返るはずの物かを見る。retriesItself は、部品が自分で頼み直す物
const casesOf = (sources) => {
  const { landforms, landCovers, photos, elevation, ground, addresses } = sources;
  const one = (source, name, read, check, more) => ({ source, name, read, check, ...more });
  return [
    one("landform", "地形・詳しい（豊洲）", () => landforms.findAt(TOYOSU, "detailed"), mustHaveClass),
    one("landform", "地形・盛土（豊洲）", () => landforms.findAt(TOYOSU, "artificial"), mustHaveClass),
    one("landform", "地形・詳しい（軽井沢）", () => landforms.findAt(KARUIZAWA, "detailed"), mustBeAbsent),
    one("landform", "地形・広い（軽井沢）", () => landforms.findAt(KARUIZAWA, "coarse"), mustHaveClass),
    one("landCover", "明治期（豊洲）", () => landCovers.findAt(TOYOSU), mustHaveColor),
    one("landCover", "明治期（軽井沢）", () => landCovers.findAt(KARUIZAWA), mustBeAbsent),
    ...["1936", "1945", "1961", "1974", "1979", "1984", "1987"].map((era) => one("photos", `写真 ${era}（豊洲）`, () => photos.findAt(TOYOSU, era), mustBePhoto)),
    one("photos", "写真 1936（軽井沢）", () => photos.findAt(KARUIZAWA, "1936"), mustBeAbsent),
    one("elevation", "標高・5m から 10m へ（台場の水ぎわ）", () => elevation.findAt(DAIBA_WATERSIDE), mustFallBack(sources)),
    one("soil", "地盤（豊洲）", () => ground.findSoilAt(TOYOSU), mustHaveSoil),
    one("forecast", "揺れの見込み（豊洲）", () => ground.findForecastAt(TOYOSU), mustHaveForecast),
    one("soil", "地盤（日本海の上）", () => ground.findSoilAt(SEA_OF_JAPAN), mustBeAbsent),
    one("forecast", "揺れの見込み（日本海の上）", () => ground.findForecastAt(SEA_OF_JAPAN), mustBeAbsent),
    ...["渋谷", "新宿"].map((word) => one("addressSearch", `住所検索「${word}」`, () => addresses.searchAddress(word), mustHavePlaces, { retriesItself: true })),
  ];
};

const LOST = "届かない", CHANGED = "形が替わった";
// 1 件を読んで、届かない ／ 形が替わった ／ 読めた に分ける
const inspect = async ({ source, read, check }) => {
  const answer = await read(), { errorCode, evidence } = answer, number = evidence?.status ? ` ${evidence.status}` : "";
  const fault = findShapeFault(answer, source);
  if (fault) return { kind: CHANGED, text: `答えの形が約束と違う。${fault}` };
  if (errorCode === ERROR_CODE.badResponse) return { kind: CHANGED, text: evidence?.status === 404 ? "住所が替わったか、断り方が替わった（404）" : `読めない中身${number}` };
  if (answer.state === "unreachable") return { kind: LOST, text: `${errorCode}${number}` };
  try { return { kind: null, text: check(answer) }; } catch (error) {
    if (!(error instanceof ShapeError)) throw error;
    return { kind: CHANGED, text: error.message };
  }
};

/** 全部を 1 回ずつ見て、届かなかった物だけ、間をあけて 1 回だけ頼み直す。全部読めたら true。 */
export async function watch({ fetch = globalThis.fetch, sleep = waitFor, log = console.log } = {}) {
  const gate = openGate({ fetch, sleep }), results = new Map(), cases = casesOf(openSources(gate));
  const run = async (list) => {
    for (const item of list) {
      const before = gate.asked.size, sentBefore = gate.sent.length, { held } = gate.total(), { kind, text } = await inspect(item);
      const canAskAgain = kind === LOST && !item.retriesItself && ![...gate.asked].slice(before).some(gate.isStopped);
      results.set(item, { kind, canAskAgain });
      const trips = gate.sent.slice(sentBefore).map(({ host, status, seconds }) => `${host} ${status} ${seconds.toFixed(2)} 秒`).join("、");
      log(`${kind ? "✗" : "✓"} ${item.name}: ${kind ? `${kind} — ` : ""}${text}${gate.total().held > held ? "（先に断られた組織なので、頼んでいない）" : ""}${trips && `［${trips}］`}`);
    }
  };
  await run(cases);
  const again = cases.filter((item) => results.get(item).canAskAgain);
  if (again.length) { log(`届かなかった ${again.length} 件を、${RETRY_WAIT_MS / 1000} 秒おいて 1 回だけ頼み直す`); await sleep(RETRY_WAIT_MS); await run(again); }

  const countOf = (kind) => [...results.values()].filter((result) => result.kind === kind).length, lost = countOf(LOST), changed = countOf(CHANGED), { count, bytes } = gate.total();
  log(`頼んだのは ${count} 本・${Math.round(bytes / 1000)} kB`);
  if (lost) log(`${LOST}: ${lost} 件。相手か回線の都合のことが多い。続くようなら、住所か断り方が替わっている`);
  if (changed) log(`${CHANGED}: ${changed} 件。届いたが、今昔の読み方と合わない。読む部品か、ここの場所を直す`);
  for (const fault of gate.faults) log(`✗ ${fault}`);
  if (lost || changed || gate.faults.length) return false;
  if (gate.asked.size !== REQUEST_COUNT) { log(`✗ 頼んだ住所が ${gate.asked.size} で、決めた ${REQUEST_COUNT} と違う。読む部品の頼み方が替わった`); return false; }
  log("✓ 外のデータは、全部いままでの形で読めた");
  return true;
}

if (process.argv[1]?.endsWith("source-live-check.mjs")) {
  if (process.argv.length > 2) { console.log("引数は取らない"); process.exit(1); }
  process.exit(await watch() ? 0 : 1);
}
