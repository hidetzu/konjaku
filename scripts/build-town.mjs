// いまの街の建物の資料を作る。PLATEAU の建物（簡単な形。1 棟が、底の形を真上に伸ばした箱）から、底の形と高さだけを取り出し、地図と同じ四角ごとのファイルにする。
//   番号、名、用途、住所の表は、落としもしない。ファイルの中の、形の所だけを切って取る。
//
//   1. 見積もる: node scripts/build-town.mjs --plan --catalog <一覧の JSON> --wards 13108,13102 --tiles 58216-25805,58220-25810 --folder <置き場>
//   2. 作る:     --plan を外し、--draco <ほどく道具の JS> を足す
//
// --catalog  PLATEAU のデータの一覧を、先に落とした物。区ごとの住所と年度は、ここから出す
// --wards    四角に掛かる区を、全部。足りないと、区の境の向こうが空き地に見える。足りないことは、この道具には分からない
// --tiles    四角の、左上と右下（縮尺 16 の x-y）
// --folder   落とした物の置き場。リポジトリの外。在る物は、もう落とさない。見積もりも、区の目録だけは落とす
// --limit    落としてよい数と重さ（既定は 80,65。後ろは MB）。1 ファイルにつき 2 回頼む。超える前に止まる
// --draco    形をほどく道具（Draco の、ブラウザ用の JS）。リポジトリには入れない
//
// 出力: 配っている建物の資料（四角ごとのファイルと、目録）。同じ四角は書き替え、ほかの四角は残す
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { position } from "../public/domain/point/geo.js";

const ZOOM = 16, GRID = 8192, VERSION = 1;
// 断られないための間（ミリ秒）と、いつもより遅いと見る長さ
const SPACE_MS = 1000, SLOW_MS = 20000;
// 地面を平らとして描くので、四角の中の地面の差がこれ（m）を超えたら書かない
const MOST_SLOPE = 5;

const stop = (message) => { throw new Error(message); };
const toTile = (point) => position(point, ZOOM);
const nameOf = ({ x, y }) => `${x}-${y}`;
const sortText = (texts) => [...texts].sort((a, b) => (a < b ? -1 : 1));

// ---- どれを落とすか ----

/** 一覧から、区の、いちばん新しい年度の資料を選ぶ。 */
const findWard = (catalog, code) => {
  const isOwn = (entry) => (entry.ward_code ?? entry.city_code) === code;
  const model = catalog.datasets.filter((entry) => isOwn(entry) && entry.type_en === "bldg" && entry.lod === "1").sort((a, b) => b.year - a.year)[0] ?? stop(`一覧に、${code} の建物が無い`);
  const page = catalog.citygml.find((entry) => isOwn(entry) && entry.year === model.year)?.gspatialjp_dataset_url ?? stop(`一覧に、${code} の資料の頁が無い`);
  return { code, url: model.url, source: { name: `3D都市モデル（Project PLATEAU）${model.ward ?? model.city}（${model.year}年度）`, provider: "国土交通省", year: model.year, pageUrl: new URL(page).href } };
};

const fileNameOf = (url) => new URL(url).pathname.split("/").at(-1);
/** 区の目録から、四角の範囲に掛かるファイルを選ぶ。 @returns {{ url: string, region: { left: number, top: number, right: number, bottom: number } }[]} region は四角の番号の目盛り */
const listFiles = ({ root }, base, { from, to }) => {
  const found = [];
  const visit = (node, inherited) => {
    if (node.transform) stop("目録に、知らない置き方が在る");
    const [west, south, east, north] = (node.boundingVolume.region ?? stop("目録に、範囲の無いファイルが在る")).map((value) => value * 180 / Math.PI);
    const { x: left, y: top } = toTile({ lon: west, lat: north }), { x: right, y: bottom } = toTile({ lon: east, lat: south });
    if (right < from.x || left >= to.x + 1 || bottom < from.y || top >= to.y + 1) return;
    const refine = node.refine ?? inherited, children = node.children ?? [], path = node.content?.uri ?? node.content?.url;
    // 細かい物に置き替わる（REPLACE）なら、途中の物は、先に見せるための写しなので要らない
    if (path && (!children.length || refine === "ADD")) {
      const url = new URL(path, base);
      if (url.origin !== new URL(base).origin || !/\.b3dm$/.test(url.pathname)) stop(`目録に、知らない物が在る: ${url.pathname.split("/").at(-1)}`);
      found.push({ url: url.href, region: { left, top, right, bottom } });
    }
    for (const child of children) visit(child, refine);
  };
  visit(root, "REPLACE");
  if (new Set(found.map(({ url }) => fileNameOf(url))).size < found.length) stop("目録に、同じ名のファイルが 2 つ在る");   // 手元の置き場は 1 つなので、片方が抜ける
  return found;
};

// ---- 落とす ----

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
/** 1 つずつ、間を空けて落とす。断られる、遅い、数か重さを超える、切って送られない、のどれかで止まる。やり直さない。 */
const createTaker = ({ folder, mostFiles, mostBytes, fetch: request = fetch, spaceMs = SPACE_MS }) => {
  let count = 0, size = 0;
  return {
    get taken() { return { count, size }; },
    /** part は、切って取る所（始めと終わり。終わりも含む）。無ければ全部 */
    async take(url, name, part = null) {
      const path = join(folder, name), wanted = part ? part[1] - part[0] + 1 : 0;
      if (existsSync(path)) return readFileSync(path);
      if (count >= mostFiles || size + wanted > mostBytes) stop(`決めた数か重さを超えるので、止まる（${count} 回、${size} バイト）: ${name}`);
      if (count) await wait(spaceMs);
      count++;
      const startedAt = performance.now();
      const response = await request(url, { redirect: "error", signal: AbortSignal.timeout(SLOW_MS), headers: part ? { range: `bytes=${part.join("-")}` } : {} });
      const refuse = async (why) => { await response.body?.cancel(); stop(`${why}: ${name}`); };
      if (part && response.status === 200) await refuse("切って送られないので、受け取らずに止まる");
      if (response.status !== (part ? 206 : 200)) await refuse(`断られたか、無い（${response.status}）`);
      if (part && !response.headers.get("content-range")?.startsWith(`bytes ${part.join("-")}/`)) await refuse("頼んだ所と違う所が送られてきた");
      const told = Number(response.headers.get("content-length"));
      if (size + told > mostBytes) await refuse(`決めた重さを超えるので、止まる（${told} バイト）`);
      const pieces = [];
      let arrived = 0;
      for await (const piece of response.body) {   // 重さを名乗らない相手も在るので、受け取りながら数える
        arrived += piece.length;
        if (size + arrived > mostBytes) stop(`決めた重さを超えたので、途中で止まる: ${name}`);
        pieces.push(piece);
      }
      const body = Buffer.concat(pieces);
      if (part && body.length !== wanted) stop(`途中で切れた: ${name}`);
      size += body.length; writeFileSync(path, body);
      console.log(`  ${name} ${body.length} バイト、${Math.round(performance.now() - startedAt)} ミリ秒`);
      return body;
    },
  };
};

const HEAD_SIZE = 256;
/** ファイルの頭を読んで、形の所だけを取る。頭は、4 つの表の長さ。形は、表のあとの残り全部。 */
const takeModel = async (taker, { url, name }) => {
  const head = await taker.take(url, `${name}.head`, [0, HEAD_SIZE - 1]);
  if (head.toString("latin1", 0, 4) !== "b3dm" || head.readUInt32LE(4) !== 1) stop("知らない形のファイル");
  const [whole, ...tables] = [8, 12, 16, 20, 24].map((at) => head.readUInt32LE(at)), start = 28 + tables.reduce((a, b) => a + b, 0), firstEnd = 28 + tables[0];
  if (firstEnd > HEAD_SIZE || start >= whole) stop("知らない形のファイル");
  const { BATCH_LENGTH: count, RTC_CENTER: center } = JSON.parse(head.toString("utf8", 28, firstEnd));
  return { count, center, model: await taker.take(url, `${name}.model`, [start, whole - 1]) };
};

// ---- ほどく ----

// 地球の中心からの位置（m）を、経度、緯度、高さにする（GRS80）
const LONG = 6378137, FLATNESS = 0.00669438002290;
const toPlace = (x, y, z) => {
  const flat = Math.hypot(x, y);
  let lat = Math.atan2(z, flat * (1 - FLATNESS)), height = 0;
  for (let i = 0; i < 5; i++) {
    const radius = LONG / Math.sqrt(1 - FLATNESS * Math.sin(lat) ** 2);
    height = flat / Math.cos(lat) - radius; lat = Math.atan2(z, flat * (1 - FLATNESS * radius / (radius + height)));
  }
  return { lon: Math.atan2(y, x) * 180 / Math.PI, lat: lat * 180 / Math.PI, height };
};

const decodeMesh = (draco, bytes, { POSITION, _BATCHID }) => {
  const decoder = new draco.Decoder(), buffer = new draco.DecoderBuffer(), mesh = new draco.Mesh(), face = new draco.DracoInt32Array();
  buffer.Init(new Int8Array(bytes), bytes.length);
  if (!decoder.DecodeBufferToMesh(buffer, mesh).ok()) stop("形をほどけない");
  const read = (id, size) => {
    const values = new draco.DracoFloat32Array(); decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, id), values);
    const copy = Array.from({ length: mesh.num_points() * size }, (_, i) => values.GetValue(i)); draco.destroy(values); return copy;
  };
  const spots = read(POSITION, 3), owners = read(_BATCHID, 1);
  const triangles = Array.from({ length: mesh.num_faces() }, (_, i) => { decoder.GetFaceFromMesh(mesh, i, face); return [face.GetValue(0), face.GetValue(1), face.GetValue(2)]; });
  for (const used of [face, mesh, buffer, decoder]) draco.destroy(used);
  return { spots, owners, triangles };
};

/** 1 つのファイルの形を、棟ごとの三角にする。 @returns {{ key: string, lon: number, lat: number, height: number }[][][]} key は、同じ角を見分ける字 */
const readModel = ({ count, center: told, model }, draco) => {
  if (model.toString("latin1", 0, 4) !== "glTF" || !Number.isInteger(count)) stop("知らない形の中身");
  const jsonSize = model.readUInt32LE(12), { meshes, nodes, bufferViews, extensions } = JSON.parse(model.toString("utf8", 20, 20 + jsonSize)), body = model.subarray(28 + jsonSize);
  const center = told ?? extensions?.CESIUM_RTC?.center ?? stop("置き場所が無い");
  if (nodes.some((node) => node.matrix || node.translation || node.rotation || node.scale)) stop("知らない置き方");
  const owned = Array.from({ length: count }, () => []);
  for (const primitive of meshes.flatMap((mesh) => mesh.primitives)) {
    const packed = primitive.extensions?.KHR_draco_mesh_compression ?? stop("知らない詰め方"), view = bufferViews[packed.bufferView], start = view.byteOffset ?? 0;
    const { spots, owners, triangles } = decodeMesh(draco, body.subarray(start, start + view.byteLength), packed.attributes);
    const places = new Map();
    const placeAt = (i) => {
      const [x, y, z] = spots.slice(i * 3, i * 3 + 3), key = `${x} ${y} ${z}`;
      if (!places.has(key)) places.set(key, { key, ...toPlace(x + center[0], center[1] - z, y + center[2]) });   // ファイルの中は y が上、地球は z が上
      return places.get(key);
    };
    for (const triangle of triangles) (owned[owners[triangle[0]]] ?? stop("持ち主の無い三角")).push(triangle.map(placeAt));
  }
  return owned;
};

// ---- 底の形 ----

// 正なら、x から y への向きに回る輪
const areaOf = (ring) => ring.reduce((sum, { x, y }, i) => { const next = ring[(i + 1) % ring.length]; return sum + x * next.y - next.x * y; }, 0) / 2;
const isInside = ({ x, y }, ring) => ring.reduce((is, a, i) => { const b = ring.at(i - 1); return (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x ? !is : is; }, false);
// 隣り合う三角に挟まれた辺を消すと、縁だけが残る。それを輪につなぐ
const traceRings = (triangles) => {
  const edges = new Map(), nameOfEdge = (a, b) => `${a.key}>${b.key}`;
  for (const triangle of triangles) triangle.forEach((a, i) => { const b = triangle[(i + 1) % 3]; if (!edges.delete(nameOfEdge(b, a))) edges.set(nameOfEdge(a, b), { a, b }); });
  const from = new Map();
  for (const { a, b } of edges.values()) from.set(a.key, [...(from.get(a.key) ?? []), b]);
  const rings = [];
  for (const { a } of edges.values()) {
    const ring = [];
    for (let next = from.get(a.key).pop(); next; next = from.get(next.key)?.pop()) {
      const back = ring.findIndex(({ key }) => key === next.key);   // 1 点で触れる輪は、そこで切り離す
      if (back >= 0) rings.push(ring.splice(back, ring.length, next)); else ring.push(next);
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
};
// 重なった点と、まっすぐな辺の途中の点を除く
const simplify = (ring) => {
  let rest = ring, size = 0;
  while (rest.length !== size) {
    size = rest.length;
    for (let i = rest.length - 1; i >= 0 && rest.length > 2; i--) { const a = rest.at(i - 1), b = rest[i], c = rest[(i + 1) % rest.length]; if ((b.x - a.x) * (c.y - b.y) === (b.y - a.y) * (c.x - b.x)) rest = rest.toSpliced(i, 1); }
  }
  return rest;
};

const FLOOR = 0.1;   // 底と見る高さの幅（m）
/**
 * 1 棟の三角から、底の形と高さを取り出す。離れた底が 2 つ在れば、2 つにする。
 * @returns {{ tile: string, ground: number, height: number, rings: { x: number, y: number }[][] }[]} x と y は、四角の幅を GRID に刻んだ目。つぶれて消えた物は入らない
 */
const toBoxes = (triangles) => {
  const heights = triangles.flat().map(({ height }) => height), ground = heights.reduce((a, b) => Math.min(a, b), Infinity), height = heights.reduce((a, b) => Math.max(a, b), -Infinity) - ground;
  const floor = triangles.filter((triangle) => triangle.every((place) => place.height < ground + FLOOR));
  const rings = traceRings(floor).map((ring) => ring.map((place) => toTile(place))), total = rings.reduce((sum, ring) => sum + areaOf(ring), 0);
  const isOutline = (ring) => areaOf(ring) * total > 0;
  return rings.filter(isOutline).flatMap((outline) => {
    const holes = rings.filter((ring) => !isOutline(ring) && isInside(ring[0], outline)), middle = ["x", "y"].map((side) => { const all = outline.map((spot) => spot[side]); return Math.floor((Math.min(...all) + Math.max(...all)) / 2); });
    const [drawn, ...cut] = [outline, ...holes].map((ring) => simplify(ring.map(({ x, y }) => ({ x: Math.round((x - middle[0]) * GRID), y: Math.round((y - middle[1]) * GRID) }))));
    return drawn.length > 2 && height >= 0.05 ? [{ tile: nameOf({ x: middle[0], y: middle[1] }), ground, height, rings: [drawn, ...cut.filter((ring) => ring.length > 2)] }] : [];
  });
};

// ---- 書く ----

/** 四角 1 枚を、読む側と同じ並びにする: 版、建物の数、建物ごとに「高さ（10cm）、輪の数、輪ごとに（点の数、点ごとに東と南への差）」。 */
const packTile = (boxes) => {
  const bytes = [];
  const write = (value) => { let rest = value; while (rest > 127) { bytes.push(rest & 127 | 128); rest >>= 7; } bytes.push(rest); };
  const writeStep = (value) => write(value < 0 ? -value * 2 - 1 : value * 2);
  const blockOf = ({ rings: [[{ x, y }]] }) => Math.floor(y / 512) * 1024 + Math.floor(x / 512);   // 近い物どうしを並べると、差が小さくなる
  let last = { x: 0, y: 0 };
  write(VERSION); write(boxes.length);
  for (const { height, rings } of [...boxes].sort((a, b) => blockOf(a) - blockOf(b))) {
    write(Math.round(height * 10)); write(rings.length);
    for (const ring of rings) { write(ring.length); for (const spot of ring) { writeStep(spot.x - last.x); writeStep(spot.y - last.y); last = spot; } }
  }
  return Uint8Array.from(bytes);
};

/** 前の目録に、作った四角を足す。 @param {Record<string, object[]>} made  四角の名 → 出典の並び */
const mergeIndex = (before, made) => {
  const all = { ...Object.fromEntries(Object.entries(before?.tiles ?? {}).map(([name, numbers]) => [name, numbers.map((number) => before.sources[number])])), ...made };
  const sources = [...new Map(Object.values(all).flat().map((source) => [source.pageUrl, source])).values()].sort((a, b) => (a.pageUrl < b.pageUrl ? -1 : 1));
  return { version: VERSION, zoom: ZOOM, sources, tiles: Object.fromEntries(sortText(Object.keys(all)).map((name) => [name, all[name].map(({ pageUrl }) => sources.findIndex((source) => source.pageUrl === pageUrl))])) };
};

// 四角の中の地面の差。橋や堤防の 1 棟で決まらないよう、低いほうと高いほうの 5% ずつは見ない
const slopeOf = (boxes) => { const grounds = boxes.map(({ ground }) => ground).sort((a, b) => a - b), cut = Math.floor(grounds.length * 0.05); return grounds.length ? grounds.at(-1 - cut) - grounds[cut] : 0; };

// ---- 流れ ----

const readTiles = (text) => {
  const [from, to] = text.split(",").map((name) => { const [x, y] = name.split("-").map(Number); return { x, y }; });
  if (![from?.x, from?.y, to?.x, to?.y].every(Number.isInteger) || to.x < from.x || to.y < from.y) stop("--tiles は、左上と右下（58216-25805,58220-25810 の形）");
  return { from, to, all: Array.from({ length: (to.x - from.x + 1) * (to.y - from.y + 1) }, (_, i) => ({ x: from.x + i % (to.x - from.x + 1), y: from.y + Math.floor(i / (to.x - from.x + 1)) })) };
};
const touches = ({ region: { left, top, right, bottom } }, { x, y }) => right >= x && left < x + 1 && bottom >= y && top < y + 1;

const main = async () => {
  const { values: given } = parseArgs({ options: { plan: { type: "boolean" }, limit: { type: "string", default: "80,65" }, ...Object.fromEntries(["catalog", "wards", "tiles", "folder", "draco"].map((name) => [name, { type: "string" }])) } });
  for (const name of ["catalog", "wards", "tiles", "folder", ...(given.plan ? [] : ["draco"])]) if (!given[name]) stop(`--${name} が要る`);
  const tiles = readTiles(given.tiles), catalog = JSON.parse(readFileSync(given.catalog, "utf8")), [mostFiles, mostMegabytes] = given.limit.split(",").map(Number);
  mkdirSync(given.folder, { recursive: true });
  const taker = createTaker({ folder: given.folder, mostFiles, mostBytes: mostMegabytes * 1e6 }), wards = [];
  for (const code of given.wards.split(",")) {
    const ward = findWard(catalog, code), tileset = JSON.parse(await taker.take(ward.url, `${code}-tileset.json`));
    wards.push({ ...ward, files: listFiles(tileset, ward.url, tiles).map((file) => ({ ...file, name: `${code}-${fileNameOf(file.url)}` })) });
  }
  for (const { source, files } of wards) console.log(`${source.name}: ${files.length} ファイル（手元に ${files.filter(({ name }) => existsSync(join(given.folder, `${name}.model`))).length}）`);
  if (given.plan) {
    for (const tile of tiles.all) console.log(`  ${nameOf(tile)}: ${wards.map(({ code, files }) => `${code} が ${files.filter((file) => touches(file, tile)).length}`).join("、")}`);
    return;
  }
  const draco = await createRequire(import.meta.url)(resolve(given.draco))({}), made = new Map(tiles.all.map((tile) => [nameOf(tile), { boxes: [], sources: new Set() }])), seen = new Set();
  let lost = 0, twice = 0;
  for (const { source, files } of wards) for (const file of files) for (const triangles of readModel(await takeModel(taker, file), draco)) {
    const boxes = toBoxes(triangles);
    if (!boxes.length) lost++;
    for (const box of boxes) {
      const tile = made.get(box.tile), shape = `${box.tile} ${box.rings[0].map(({ x, y }) => `${x},${y}`).sort().join(" ")}`;   // 区の境の棟は、両方の区の資料に在ることがある
      if (!tile) continue;
      if (seen.has(shape)) { twice++; continue; }
      seen.add(shape); tile.boxes.push(box); tile.sources.add(source);
    }
  }
  const steep = [...made].filter(([, { boxes }]) => slopeOf(boxes) > MOST_SLOPE);
  for (const [name, { boxes }] of made) console.log(`  ${name}: ${boxes.length} 棟、地面の差 ${slopeOf(boxes).toFixed(1)}m`);
  if (steep.length) stop(`坂の四角が在るので、書かない: ${steep.map(([name]) => name).join("、")}`);
  const folder = fileURLToPath(new URL("../public/data/town/", import.meta.url)), indexPath = join(folder, "index.json"), before = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, "utf8")) : null;
  mkdirSync(folder, { recursive: true });
  // 建物の無い四角は、掛かる区の名を出典にする。「資料が無い」ではないので
  const sourcesAt = (tile) => { const { sources } = made.get(nameOf(tile)); return sources.size ? [...sources] : wards.filter(({ files }) => files.some((file) => touches(file, tile))).map(({ source }) => source); };
  const index = mergeIndex(before, Object.fromEntries(tiles.all.map((tile) => [nameOf(tile), sourcesAt(tile)]).filter(([, sources]) => sources.length)));
  let size = 0;
  for (const [name, { boxes }] of made) if (index.tiles[name]) { const packed = packTile(boxes); size += packed.length; writeFileSync(join(folder, `${name}.bin`), packed); }
  writeFileSync(indexPath, `${JSON.stringify(index)}\n`);
  console.log(`${[...made.values()].reduce((sum, { boxes }) => sum + boxes.length, 0)} 棟、${size} バイトを書いた。つぶれて消えた物は ${lost} 棟、重なっていた物は ${twice} 棟。落としたのは ${taker.taken.count} 回、${taker.taken.size} バイト`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

export { createTaker, findWard, listFiles, mergeIndex, packTile, slopeOf, takeModel, toBoxes };
