// 散歩道の目印を、国土地理院最適化ベクトルタイルの注記から集め、いまのデータとくらべる。
//
//   node scripts/walk-landmarks.mjs                  集めて、くらべる
//   node scripts/walk-landmarks.mjs --near=200       目印のまわり 200m にある注記も並べる（選ぶとき用）
//   node scripts/walk-landmarks.mjs --out=a.json     集めた注記を書き出す（次の回に --prev で渡す）
//   node scripts/walk-landmarks.mjs --prev=a.json    前の回から増えた・消えた注記も出す
//   node scripts/walk-landmarks.mjs --cache=<dir> --offline   手元の控えだけで動かす
//
// 配っている散歩道の束は書き換えない。どれをどの順でつなぐかは、人が選んでから手で書く。
//
// 位置の決まり:
//   位置（lat, lon）は注記の点そのもの。目印から外れるときだけ、国土地理院の空中写真を見て直す。
//   直したら、anno に注記のほうの値を、fix に何を見たかを書く。淡色地図・標準地図から座標を読まない（基本測量成果なので、配ると別の判断になる）。
//
// 出してよい根拠は「基本測量成果と位置付けているものではありません」の一文。
//   国土地理院は、基本測量成果にすることを検討中と書いている。文が変わっていたら、集めずに止まる。
//
// 外への要求は 1 度に 1 つ、0.8 秒以上あける。同じものは 1 回だけで、控えに残す。
// 断られたり遅かったりしたら、そこで止まる。読めなかったことを「消えた」と言わない。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import "../public/domain/point/point.js";
import "../public/domain/point/displacement.js";
import "../public/domain/point/geo.js";
import "../public/map/basemap-vector.js";
import { dateString } from "../public/domain/record-date.js";

const DATA = new URL("../public/data/walk.json", import.meta.url);
export const ARCHIVE = globalThis.KonjakuBasemapVector.ARCHIVE_URL;
export const README = "https://raw.githubusercontent.com/gsi-cyberjapan/optimal_bvmap/main/readme.md";
export const oneSentence = "基本測量成果と位置付けているものではありません";
const Z = 15;                 // 注記（Anno）に、施設の名前と種類がそろう縮尺
const INTERVAL_MS = 800;
const waitMs = 15000;
const MARGIN_M = 300;            // 目印の外側も読む。動いた先が隣のタイルでも見つかるように
const SEARCH_M = 500;            // 同じ名前でも、これより遠いものは別の物とみなす
const SAME_M = 1;              // タイルの刻みは約 0.24m。これ未満は動いていない

const { x, y, longitude, latitude, radius } = globalThis.KonjakuGeo, { formatPoint } = globalThis.KonjakuPoint, { distanceBetween } = globalThis.KonjakuDisplacement;

// ---- 取りに行く（控えが先） ----
export function makeGet({ cache, offline = false, fetch: f = globalThis.fetch, wait = INTERVAL_MS }) {
  let before = 0, etag = null;
  const count = { outward: 0, cached: 0 };
  async function get(url, range) {
    const file = join(cache, createHash("sha1").update(`${url} ${range ?? ""}`).digest("hex"));
    const cached = await readFile(file).catch(() => null);
    if (cached) { count.cached++; return cached; }
    if (offline) throw new Error(`控えに無い: ${url} ${range ?? ""}`);
    await sleep(Math.max(0, before + wait - Date.now()));
    let r;
    try {
      r = await f(url, { headers: range ? { range: `bytes=${range}` } : {}, signal: AbortSignal.timeout(waitMs) });
      if (r.status !== (range ? 206 : 200)) throw new Error(`${r.status} が返った`);
      // 途中で中身が入れ替わると、前に読んだ目次と合わない
      const e = range ? r.headers.get("etag") : null;
      if (etag && e && e !== etag) throw new Error("読んでいる途中で、中身が入れ替わった");
      etag ??= e;
      const b = Buffer.from(await r.arrayBuffer());
      await mkdir(cache, { recursive: true });
      await writeFile(file, b);
      count.outward++;
      return b;
    } catch (e) {
      throw new Error(`読めなかった: ${url} ${range ?? ""}（${e.message}）`);
    } finally { before = Date.now(); }
  }
  return { get, count };
}

// ---- PMTiles v3 と、ベクトルタイルを読む ----
// 部品を足さない。要るのは「1 枚を取り出す」と「注記の層を読む」だけ。
const varint = (b, p) => {
  let v = 0, m = 1;
  for (;;) { const c = b[p.i++]; v += (c & 127) * m; if (c < 128) return v; m *= 128; }
};
export function tileId(z, x, y) {
  let id = (4 ** z - 1) / 3;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
    id += s * s * ((3 * rx) ^ ry);
    if (!ry) { if (rx) { x = s - 1 - (x & (s - 1)); y = s - 1 - (y & (s - 1)); } [x, y] = [y, x]; }
  }
  return id;
}
function directory(b) {
  const p = { i: 0 }, n = varint(b, p), a = Array.from({ length: n }, () => ({}));
  let id = 0;
  for (const e of a) e.id = id += varint(b, p);
  for (const e of a) e.run = varint(b, p);
  for (const e of a) e.len = varint(b, p);
  a.forEach((e, i) => { const v = varint(b, p); e.off = v ? v - 1 : a[i - 1].off + a[i - 1].len; });
  return a;
}
const findById = (a, id) => {
  let e = null;
  for (const x of a) { if (x.id > id) break; e = x; }
  return e && (e.run === 0 || id < e.id + e.run) ? e : null;
};
export async function openArchive(get, url = ARCHIVE) {
  const header = await get(url, "0-16383");
  if (header.toString("latin1", 0, 7) !== "PMTiles" || header[7] !== 3) throw new Error("PMTiles v3 ではない");
  const u = (o) => Number(header.readBigUInt64LE(o));
  const unwrap = (compression, b) => compression === 2 ? gunzipSync(b) : compression === 1 ? b : (() => { throw new Error(`知らない圧縮 ${compression}`); })();
  const [root, rootLength, leaf] = [u(8), u(16), u(40)], content = u(56);
  const read = (o, l) => o + l <= header.length ? header.subarray(o, o + l) : get(url, `${o}-${o + l - 1}`);
  // 無いタイル（その範囲に何も無い）は null。読めなかったときは投げる
  return async (z, x, y) => {
    const id = tileId(z, x, y);
    let d = directory(unwrap(header[97], await read(root, rootLength)));
    for (let depth = 0; depth < 4; depth++) {
      const e = findById(d, id);
      if (!e) return null;
      if (e.run) return unwrap(header[98], await read(content + e.off, e.len));
      d = directory(unwrap(header[97], await read(leaf + e.off, e.len)));
    }
    throw new Error("目次が深すぎる");
  };
}

function parseFields(b) {
  const p = { i: 0 }, out = [];
  while (p.i < b.length) {
    const k = varint(b, p), t = k & 7;
    let v;
    if (t === 0) v = varint(b, p);
    else if (t === 2) { const l = varint(b, p); v = b.subarray(p.i, p.i += l); }
    else if (t === 1 || t === 5) v = b.subarray(p.i, p.i += t === 1 ? 8 : 4);
    else throw new Error("ベクトルタイルとして読めない");
    out.push([k >> 3, v]);
  }
  return out;
}
const readVarints = (b) => { const p = { i: 0 }, a = []; while (p.i < b.length) a.push(varint(b, p)); return a; };
const decodeValue = (b) => {
  const [n, v] = parseFields(b)[0] ?? [];
  return n === 1 ? v.toString("utf8") : n === 2 ? v.readFloatLE() : n === 3 ? v.readDoubleLE()
    : n === 6 ? (v % 2 ? -(v + 1) / 2 : v / 2) : n === 7 ? !!v : v;
};
// 注記の層から、名前のある点だけを取り出す
export function readAnno(buf, z, x, y) {
  const out = [];
  for (const [n, layer] of parseFields(buf)) {
    if (n !== 3) continue;
    const f = parseFields(layer), fieldValues = (k) => f.filter(([m]) => m === k).map(([, v]) => v);
    if (fieldValues(1)[0].toString("utf8") !== "Anno") continue;
    const key = fieldValues(3).map((v) => v.toString("utf8")), values = fieldValues(4).map(decodeValue), width = fieldValues(5)[0] ?? 4096;
    for (const feature of fieldValues(2)) {
      const g = Object.fromEntries(parseFields(feature)), t = readVarints(g[2] ?? Buffer.alloc(0)), props = {};
      for (let i = 0; i < t.length; i += 2) props[key[t[i]]] = values[t[i + 1]];
      if (g[3] !== 1 || !props.vt_text) continue;
      const [, dx, dy] = readVarints(g[4]), z1 = (v) => v % 2 ? -(v + 1) / 2 : v / 2;
      const X = x + z1(dx) / width, Y = y + z1(dy) / width;
      out.push({ text: String(props.vt_text), code: props.vt_code,
        lat: Number(latitude(Y, z).toFixed(6)),
        lon: Number(longitude(X, z).toFixed(6)) });
    }
  }
  return out;
}

// ---- 集める ----
export function tilesOf(stops, m = MARGIN_M) {
  const xs = new Map(), X = (lon) => Math.floor(x(lon, Z)), Y = (lat) => Math.floor(y(lat, Z));
  for (const s of stops) {
    const a = m / radius * 180 / Math.PI, o = a / Math.cos(s.lat * Math.PI / 180);
    for (let x = X(s.lon - o); x <= X(s.lon + o); x++)
      for (let y = Y(s.lat + a); y <= Y(s.lat - a); y++) xs.set(`${x}/${y}`, [x, y]);
  }
  return [...xs.values()];
}
export async function gather(walks, get) {
  const sentence = (await get(README)).toString("utf8");
  if (!sentence.includes(oneSentence)) throw new Error(`readme に「${oneSentence}」が無い。配ってよいかを、もう一度確かめる`);
  const tile = await openArchive(get), out = [];
  for (const [x, y] of tilesOf(walks.flatMap((w) => w.stops))) {
    const b = await tile(Z, x, y);
    if (b) out.push(...readAnno(b, Z, x, y));
  }
  // 隣のタイルにも同じ注記が入っている
  return [...new Map(out.map((a) => [`${a.text} ${a.code} ${formatPoint(a)}`, a])).values()];
}

// ---- くらべる ----
export function compare(walks, annos) {
  return walks.flatMap((w) => w.stops.map((s) => {
    // anno は、名前か位置を注記から直したときだけ持つ。くらべる相手は、直す前の注記
    const a = { text: s.name, code: s.code, lat: s.lat, lon: s.lon, ...s.anno };
    const isNear = annos.filter((x) => x.text === a.text)
      .map((x) => ({ ...x, m: distanceBetween(a, x) }))
      .filter((x) => x.m <= SEARCH_M).sort((p, q) => p.m - q.m);
    const same = isNear.find((x) => x.code === a.code);
    const landmarkRef = { walk: w.id, n: s.n, name: s.name };
    if (same) return same.m < SAME_M ? { ...landmarkRef, state: "同じ" } : { ...landmarkRef, state: "動いた", m: Math.round(same.m), to: same };
    return isNear[0] ? { ...landmarkRef, state: "種類が変わった", to: isNear[0] } : { ...landmarkRef, state: "見つからない" };
  }));
}
export function diff(prev, now) {
  const k = (a) => `${a.text} ${a.code}`;
  const isAbsent = (a, counterparts) => !counterparts.some((b) => k(b) === k(a) && distanceBetween(a, b) <= SEARCH_M);
  return { increased: now.filter((a) => isAbsent(a, prev)), disappeared: prev.filter((a) => isAbsent(a, now)) };
}

// ---- 手で動かすとき ----
async function main() {
  const opt = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const today = dateString();
  const { walks } = JSON.parse(await readFile(DATA, "utf8"));
  // 控えは日ごと。別の日に動かしたら、取り直す
  const { get, count } = makeGet({ cache: opt("cache") ?? join(tmpdir(), "konjaku-walk", today),
    offline: process.argv.includes("--offline") });
  const annos = await gather(walks, get);
  console.log(`注記 ${annos.length} 件を集めた（外へ ${count.outward} 回 ／ 控え ${count.cached} 回）`);
  console.log(`readme の一文: 「${oneSentence}」（いまも在る）\n`);
  let differences = 0;
  for (const r of compare(walks, annos)) {
    if (r.state !== "同じ") differences++;
    const landmarkRef = r.to ? ` → ${r.to.text}（${r.to.code}）${r.to.lat}, ${r.to.lon}` : "";
    console.log(`${r.walk} ${r.n} ${r.name}: ${r.state}${r.m ? ` ${r.m}m` : ""}${landmarkRef}`);
  }
  const m = Number(opt("near") ?? 0);
  if (m) for (const s of walks.flatMap((w) => w.stops)) {
    console.log(`\n${s.name} のまわり ${m}m`);
    for (const a of annos.map((x) => ({ ...x, m: distanceBetween(s, x) }))
      .filter((x) => x.m <= m).sort((p, q) => p.m - q.m))
      console.log(`  ${Math.round(a.m)}m ${a.text}（${a.code}）${a.lat}, ${a.lon}`);
  }
  if (opt("prev")) {
    const d = diff(JSON.parse(await readFile(opt("prev"), "utf8")), annos);
    for (const [name, listItems] of Object.entries(d)) {
      console.log(`\n前の回から${name}注記 ${listItems.length} 件`);
      for (const a of listItems) console.log(`  ${a.text}（${a.code}）${a.lat}, ${a.lon}`);
    }
  }
  if (opt("out")) await writeFile(opt("out"), JSON.stringify(annos));
  console.log(`\nいまのデータと違うもの ${differences} 件。データは書き換えていない。`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => { console.error(`止めた: ${e.message}\n読めなかったので、増えた・消えたは言えない。データは書き換えていない。`); process.exit(1); });
