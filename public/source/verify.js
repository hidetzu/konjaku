// 検証器 — 座標から「事実」を取り出す。
//
// このプロジェクトの中心は地図ではなく、判定に根拠を要求する仕組みのほう。
// ここが返すのは「答え」ではなく、**根拠つきの事実の集合**である。
//
// 原則（掟: 根拠のないことは書かない / 掟: 確率を出さない。実測値そのものを出す）:
//   - 出すのは実測値そのものと、その取り方と、既知の限界だけ
//   - 確率は出さない。「確信度85%」の85に根拠が無ければ、
//     それは検証器の顔をした生成でしかない
//   - 断定できないものは断定しない（「該当なし」は「陸だった」ではない）
//   - **取れなかったことを「無い」と言わない**（掟: 取れなかったを「無い」と言わない）
//
// 事実の形:
//   { key, label, value, method, evidence, caveat, ok, state }
//     method   : ⚠ **画面に出る字ではなく、鍵**（"read" | "readVector" | "calc" | "est"）。
//                いまの画面は出していない
//                ⚠ **いま実際に使っているのは "read" と "readVector" だけ**
//     evidence : 参照したタイル・画素・生の値。**読めたときだけ入る**
//     caveat   : そのデータ固有の限界（無ければ null）
//     state    : "ok" | "absent" | "unreachable" | "partial"

import * as KonjakuGeo from "../domain/geo.js";
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuGsiLandform from "./land/gsi-landform.js";
import * as KonjakuStatic from "./static-json.js";

const GSI = "https://cyberjapandata.gsi.go.jp/xyz";

// ---- 取得結果の3状態（掟: 取れなかったを「無い」と言わない）----
//   ok          … 読めた
//   absent      … サーバが「無い」と答えた（404）。データが本当に存在しない
//   unreachable … 読めなかった（通信断・タイムアウト・CORS拒否・403・5xx）
//
// ここを区別していなかったため、GSI への通信が落ちただけの豊洲に
// 「整備対象外」「標高データが無い」「空中写真は残っていない」と、
// しかも根拠UI付きで書いていた。最も権威ありげな見た目で最も誤ったことを言う状態。
// 判定の厳密さ（色の無い画素で黙ること）を、通信層にも通す。
//
// ⚠ **403 を absent に入れない。** 拒まれたのは「見せてもらえなかった」であって、
//   「そこにデータが無い」の証拠ではない（掟: 取れなかったを「無い」と言わない）。
//   国土地理院の資料にも、403 を不在として読んでよいという記述は無い。
//   実測（2026-08-16 / 5地点 × 6経路 = 30本）では、不在の応答は全部 404 で、
//   403 は 0 本だった。つまりここを 404 だけに絞っても、整備範囲外の土地
//   （札幌・帯広など）の「整備対象外」表示は変わらない。
const OK = "ok", ABSENT = "absent", UNREACHABLE = "unreachable";

// タイムアウト。GSI は通常 0.1〜0.3 秒で返る（判定確定まで実測 約280ms）。
// 8秒はその20倍以上の余裕があり、地下鉄・低速回線でも取れるものは取れる。
// 一方で、無応答のまま「判定中…」で固まる時間の上限をここで決めている
// （以前は上限が無く、25秒待っても復帰手段が無かった）。
//   数は static-json.js が持つ。
const { TIMEOUT_MS } = KonjakuStatic;

// 明治期の低湿地の14区分と、1画素の分類は **land-cover-classes.js の1か所**にある。
// ⚠ ここに書き写さない。同じ表が 4 か所に散っていて、`check.mjs` の突き合わせからも
//   1 か所（build-water.js）が漏れていた（2026-08-17 に寄せた）。
//   ⚠ build-water.js は 2026-10-10 に消した（hidetzu/konjaku#538）。
const SWALE = KonjakuSwale.SWALE;

// 最新の空中写真。
//
// 昔の写真の年代には混ぜない。昔の写真が答えるのは「残っているか」で、混ぜると年代の数の意味が変わる。
//   現在の写真は判定の材料ではなく、並べて見せるときの右端でしかない。
const LATEST = { id: "seamlessphoto", label: "現在", sub: "最新の空中写真",
  ext: "jpg", min: 2, max: 18 };

// ---- タイル座標 ----
const { x, y, position } = KonjakuGeo;
function tileOf(point, z) {
  const { x: xf, y: yf } = position(point, z);
  const x = Math.floor(xf), y = Math.floor(yf);
  return { x, y, px: Math.floor((xf - x) * 256), py: Math.floor((yf - y) * 256), z };
}

// ---- 画像タイル ----
// Image の onerror では 404 と通信失敗を区別できない。だから fetch で取り、
// HTTP のステータスを見てから画像に起こす。返すのは { state, image, status }。
//
// 失敗（unreachable）はキャッシュに残さない。残すと再試行が何もしなくなる。
const imgCache = new Map();
function loadImage(url) {
  if (!imgCache.has(url)) imgCache.set(url, readImage(url));
  return imgCache.get(url);
}
async function readImage(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    // 404 はサーバが「無い」と答えた確定的な不在。これは事実として使える。
    // 403 はここに入れない。下の !r.ok に落ちて unreachable になり、
    // キャッシュにも残らないので、拒否が解けたら再試行で取れる。
    if (r.status === 404)
      return { state: ABSENT, image: null, status: r.status };
    if (!r.ok) { imgCache.delete(url); return { state: UNREACHABLE, image: null, status: r.status }; }
    return { state: OK, image: await decodeImage(await r.blob()), status: r.status };
  } catch (e) {
    imgCache.delete(url);
    return { state: UNREACHABLE, image: null, error: e.name };
  }
}
// canvas を汚さずに読むため blob から起こす（GSI は ACAO:* を返すが、
// blob 経由なら crossOrigin 属性の付け忘れで汚染される事故も起きない）。
function decodeImage(blob) {
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  return new Promise((res, rej) => {
    const im = new Image(), u = URL.createObjectURL(blob);
    im.onload = () => { URL.revokeObjectURL(u); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); };
    im.src = u;
  });
}

let cv = null, cx = null;
function ctx() {
  if (!cx) { cv = document.createElement("canvas"); cv.width = cv.height = 256;
    cx = cv.getContext("2d", { willReadFrequently: true }); }
  return cx;
}

const classify = KonjakuSwale.classify;

// 絵の一部を画素で読む。{ left, top, size } の四角で、絵の外は黒くて透明
function readPixels(image, { left, top, size }) {
  const g = ctx();
  g.clearRect(0, 0, 256, 256); g.drawImage(image, 0, 0);
  return g.getImageData(left, top, size, size).data;
}

// ---- 明治期の「面」（この範囲で何がどれだけあったか）----
//
// ⚠ **「点」とは別の問い**（ADR 0030 ／ hidetzu/konjaku#121 の Owner Decision）。
//   明治期の 1 点を読む部品 … この地点は何だったか   ⚠ トップが使う
//   swaleArea(bounds) … この範囲で何がどれだけか   ⚠ /deep の「この一帯は」が使う
//   ⚠ **点の結果から面を推測しない。**⚠ **面を点の代用にしない。**
//
// ⚠ **2026-08-20 に peel3d.js から移した**（hidetzu/konjaku#126）。
//   ⚠ 以前は画面コードの中に、⚠ **タイル URL の組み立て・複数枚の取得・canvas の画素読み・
//     分類・集計・失敗の数え方・キャッシュ**が全部あった（74 行）。
//   ⚠ **取り方を知っているのはこの層だけ**（docs/DOMAIN.md §3-3）。
//
// ⚠ **返すのは値だけ。**⚠ **GeoJSON を作らない**（描き方の都合は画面が持つ。
//   hidetzu/konjaku#126 の Owner 判断＝案B）。
//
// ⚠ **tiles を ok / absent / unreachable に分けて返す。**⚠ **ここを潰すと掟の一行目に反する**
//   （1 枚も読めていないのに「データがありません」と書くことになる）。
const swaleTiles = new Map();
function swaleTile(x, y, z) {
  const k = `${z}/${x}/${y}`;
  if (!swaleTiles.has(k)) swaleTiles.set(k, readSwaleTile(x, y, z, k));
  return swaleTiles.get(k);
}
async function readSwaleTile(x, y, z, k) {
  const res = await loadImage(`${GSI}/swale/${z}/${x}/${y}.png`);
  // ⚠ **失敗は覚えない。**覚えると再試行が空振りする
  if (res.state === UNREACHABLE) { swaleTiles.delete(k); return { state: UNREACHABLE, data: null }; }
  if (res.state === ABSENT) return { state: ABSENT, data: null };
  const g = ctx();
  g.clearRect(0, 0, 256, 256); g.drawImage(res.image, 0, 0);
  return { state: OK, data: g.getImageData(0, 0, 256, 256).data };
}

// 1 枚を、映すための絵と、画素ごとの区分にする。凡例は、映した絵と同じ画素から数える。
//   区分 は 0 が色の無い所、255 が凡例に当てはまらない色、ほかは SWALE の順番に 1 を足したもの。
//   返すのは { state, 絵, 区分 }。読めなかったものは覚えない（swaleTile と同じ）。
const renderedImages = new WeakMap();
async function swaleImage(x, y, z = 16) {
  const { state, data } = await swaleTile(x, y, z);
  if (state !== OK) return { state };
  if (!renderedImages.has(data)) {
    const image = document.createElement("canvas"); image.width = image.height = 256;
    image.getContext("2d").putImageData(new ImageData(data, 256, 256), 0, 0);
    const classIndexes = new Uint8Array(256 * 256), indexByColor = new Map();
    for (let i = 0; i < classIndexes.length; i++) {
      const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
      if (a === 0) continue;
      const k = (r << 16) | (g << 8) | b;
      if (!indexByColor.has(k)) { const c = classify(r, g, b); indexByColor.set(k, c ? SWALE.indexOf(c) + 1 : 255); }
      classIndexes[i] = indexByColor.get(k);
    }
    renderedImages.set(data, { image, landClass: classIndexes });
  }
  return { state, ...renderedImages.get(data) };
}

// bounds（domain/bounds.js）の範囲を、z のタイル群から読んで数える。
//   数えるのは範囲の中の画素だけ。タイルの端まで数えない（2026-12-30。docs/adr/0030 の追記）。
//     端まで数えると、広さが地点ごとに変わり（東京で 1.5〜2.0km × 1.0〜1.5km）、
//     範囲の外だけを見て割合を出す地点があった（三鷹）。
//   範囲に 1 画素も掛からないタイルは読まない。割合に効かないので、読めたかどうかも数えない。
// 返すもの:
//   mask              水の画素を 1 にした Uint8Array（TW×TH）。⚠ **控えない**（1.25MB になる）
//   tw / th / x0 / y0 mask の大きさと左上のタイル座標（⚠ 画面が経緯度へ戻すのに要る）
//   waterPx           水の画素数
//   classCounts       14 区分ごとの画素数
//   classifiedPixels / transparentPixels / unknownPixels
//   tiles             {ok, absent, unreachable}
//   ratio             水の割合（範囲の画素すべてに対する）
async function swaleArea({ northWest, southEast }, z = 16) {
  // 範囲を画素で持つ。左と上は含み、右と下（px1・py1）は含まない
  const px0 = Math.floor(x(northWest.lon, z) * 256), px1 = Math.floor(x(southEast.lon, z) * 256);
  const py0 = Math.floor(y(northWest.lat, z) * 256), py1 = Math.floor(y(southEast.lat, z) * 256);
  const x0 = Math.floor(px0 / 256), x1 = Math.floor((px1 - 1) / 256);
  const y0 = Math.floor(py0 / 256), y1 = Math.floor((py1 - 1) / 256);
  const tw = (x1 - x0 + 1) * 256, th = (y1 - y0 + 1) * 256;
  const mask = new Uint8Array(tw * th);
  let waterPx = 0, classifiedPixels = 0, transparentPixels = 0, unknownPixels = 0;
  const classCounts = Object.fromEntries(SWALE.map((c) => [c.name, 0]));
  // ⚠ タイルごとの結末を数える。⚠ **absent（404）と unreachable（読めず）を分けて持つ**
  const tiles = { ok: 0, absent: 0, unreachable: 0 };

  const jobs = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++)
    jobs.push(swaleTile(tx, ty, z).then((r) => ({ tx, ty, ...r })));
  for (const { tx, ty, state, data: d } of await Promise.all(jobs)) {
    if (state !== OK) { tiles[state]++; continue; }
    tiles.ok++;
    const ox = (tx - x0) * 256, oy = (ty - y0) * 256;
    const left = Math.max(0, px0 - tx * 256), right = Math.min(256, px1 - tx * 256);
    const top = Math.max(0, py0 - ty * 256), bottom = Math.min(256, py1 - ty * 256);
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const i = (y * 256 + x) * 4;
      if (d[i + 3] === 0) { transparentPixels++; continue; }
      const c = classify(d[i], d[i + 1], d[i + 2]);
      if (!c) { unknownPixels++; continue; }
      classCounts[c.name]++; classifiedPixels++;
      if (c.water) { mask[(oy + y) * tw + (ox + x)] = 1; waterPx++; }
    }
  }
  return { mask, tw, th, x0, y0, z, waterPx, classCounts,
    classifiedPixels, transparentPixels, unknownPixels, tiles,
    ratio: waterPx / ((px1 - px0) * (py1 - py0) || 1) };
}

// ---- 地形分類 ----
// 「その土地はどうやってできたか」の主たる手法（掟: 主題は「成り立ち」。明治期は手法のひとつ）。明治期の低湿地は
// 同じ問いに別の角度から答える、もうひとつの手法として残してある。
//
// ラスタではなくベクトル（GeoJSON）で取る。色ではなく属性なので、凡例の色合わせが
// 要らない。土地条件図・治水地形分類図のラスタは凡例を機械的に対応づけられない。
//
// ⚠ 国土地理院自身が「ベクトルタイル提供実験」と呼んでいる（レイヤ名が experimental_）。
//   住所検索と同じで、止まりうる依存として扱う（掟: 外部APIは「止まりうる依存」として扱う）。
//   読む所は 1 か所だけ。境目（入口で作る）と地図の塗りも、同じ物を使う。
const landforms = KonjakuGsiLandform.createGsiLandform({
  readStatic: (path) => KonjakuStatic.fetchFile(path), fetch: (...args) => fetch(...args), timeoutMs: TIMEOUT_MS });
const { landformTiles } = landforms;

// ⚠ **明治期の凡例**（2026-10-03。`docs/adr/0110`）。⚠ **landform.json と同じ作法。**
//   ⚠ **出典の字をそのまま持つ**（`public/data/swale-legend.json`）。⚠ **要約しない**（掟 3）。
let swaleLegendP = null;
function swaleLegend() {
  if (!swaleLegendP) swaleLegendP = KonjakuStatic.fetchFile("./data/swale-legend.json").then((r) => {
    if (r.state !== "ok") { swaleLegendP = null; throw new Error(`swale-legend.json ${r.why}`); }
    return r.data;
  });
  return swaleLegendP;
}


// ---- 標高 ----
// dem5a（5mメッシュ）を優先し、無ければ dem（10mメッシュ）に落とす。
// 画像タイルと同じ3状態。素の fetch は 404 も通信断も同じ null にしていた。
const demCache = new Map();
async function fetchDem(src, z, x, y) {
  const url = `${GSI}/${src}/${z}/${x}/${y}.txt`;
  if (!demCache.has(url)) demCache.set(url, readDem(url));
  return { url, ...(await demCache.get(url)) };
}
async function readDem(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    // 不在と読んでよいのは 404 だけ（403 は下の !r.ok で unreachable になる）
    if (r.status === 404) return { state: ABSENT, text: null, status: r.status };
    if (!r.ok) { demCache.delete(url); return { state: UNREACHABLE, text: null, status: r.status }; }
    return { state: OK, text: await r.text(), status: r.status };
  } catch (e) {
    demCache.delete(url);   // 失敗を覚えると再試行が空振りする
    return { state: UNREACHABLE, text: null, error: e.name };
  }
}

async function elevation(point) {
  const fact = { key: "elevation", label: "標高", method: "read", evidence: {}, caveat: null };
  let unreachable = false;
  for (const [src, z, mesh] of [["dem5a", 15, "5mメッシュ"], ["dem", 14, "10mメッシュ"]]) {
    const t = tileOf(point, z);
    const { url, state, text } = await fetchDem(src, z, t.x, t.y);
    // 5m→10m の落とし方は「5mメッシュに無い」ときのためのもの。
    // 通信で落ちたなら 10m も落ちる。順に待つと待ち時間が倍になるだけなので、
    // ここで打ち切って「取れなかった」に倒す。
    if (state === UNREACHABLE) { unreachable = true; break; }
    if (!text) continue;
    const v = text.trim().split("\n")[t.py]?.split(",")[t.px];
    if (!v || v === "e") continue;          // e = 欠測
    const m = Number(v);
    if (!Number.isFinite(m)) continue;
    return { ...fact, ok: true, state: OK, value: m,
      evidence: { tile: url, pixel: [t.x, t.y, t.px, t.py], raw: v, source: mesh } };
  }
  // 1枚でも読めなかったなら「無い」とは言えない。読めなかった、とだけ言う。
  if (unreachable)
    return { ...fact, ok: false, state: UNREACHABLE, value: null, evidence: {},
      note: "標高データを、うまく読み込めませんでした" };
  return { ...fact, ok: false, state: ABSENT, value: null, note: "この地点の標高データが無い" };
}

// 1 枚の住所（…/z/x/y.png）から、番号を外した元。まわりのタイルの住所を作るのに使う。
const tileSource = (url) => url.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");

const STATE = { OK, ABSENT, UNREACHABLE };
export { GSI, SWALE, LATEST, tileOf, loadImage, readPixels, classify, landforms, landformTiles, swaleArea, swaleImage, elevation, swaleLegend, tileSource, STATE, TIMEOUT_MS };
globalThis.Konjaku = { GSI, SWALE, LATEST, tileOf, loadImage, readPixels, classify,
  landforms, landformTiles, swaleArea, swaleImage, elevation,
  swaleLegend, tileSource,
  STATE: { OK, ABSENT, UNREACHABLE }, TIMEOUT_MS };   // まだ globalThis から引いている側（画面の検査）のための橋
