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

import * as KonjakuGeo from "../domain/point/geo.js";
import * as KonjakuSwale from "../domain/land/land-cover-classes.js";
import * as KonjakuGsiLandform from "./land/gsi-landform.js";
import * as KonjakuOutsideReader from "./outside-reader.js";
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
const { position } = KonjakuGeo;
function tileOf(point, z) {
  const { x: xf, y: yf } = position(point, z);
  const x = Math.floor(xf), y = Math.floor(yf);
  return { x, y, px: Math.floor((xf - x) * 256), py: Math.floor((yf - y) * 256), z };
}

// ---- 画像タイル ----
// Image の onerror では 404 と通信失敗を区別できない。だから fetch で取り、
// HTTP のステータスを見てから画像に起こす。
//
// 読む口は、画面に 1 つだけ。同じ住所は 1 回だけ読み、読めなかったことは覚えない。覚えると再試行が何もしなくなる。
const outside = KonjakuOutsideReader.createOutsideReader({ fetch: (...args) => fetch(...args), timeoutMs: TIMEOUT_MS });
const readOutside = outside.read;
/** 絵の答え。404 だけが「無い」。403 は入れない（拒否が解けたら読める）。 */
const readImage = (url, source) => readOutside(url, { source, as: "blob", parse: decodeImage, isNotFound: ({ status }) => status === 404 });
// 近くの高さの色だけが、まだこの形で受け取る
const loadImage = async (url) => { const { state, value } = await readImage(url, "elevation"); return { state, image: value }; };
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
const landforms = KonjakuGsiLandform.createGsiLandform({ readOutside });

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


// 1 枚の住所（…/z/x/y.png）から、番号を外した元。まわりのタイルの住所を作るのに使う。
const tileSource = (url) => url.replace(/\/\d+\/\d+\/\d+\.\w+$/, "");

const STATE = { OK, ABSENT, UNREACHABLE };
export { GSI, SWALE, LATEST, tileOf, readImage, loadImage, readPixels, classify, landforms, readOutside, swaleLegend, tileSource, STATE, TIMEOUT_MS };
globalThis.Konjaku = { GSI, SWALE, LATEST, tileOf, readImage, loadImage, readPixels, classify,
  landforms, readOutside,
  swaleLegend, tileSource,
  STATE: { OK, ABSENT, UNREACHABLE }, TIMEOUT_MS };   // まだ globalThis から引いている側（画面の検査）のための橋
