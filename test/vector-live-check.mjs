// 地図の下地（国土地理院最適化ベクトルタイル、試験公開）を、いまも読めて描けるかを確かめる。
//   読めないと、画面は黙って前の地図（淡色地図の画像）に戻る。画面は出るので、止まっても誰も気づかない。
//
// 実行: node test/vector-live-check.mjs   （--once は、やり直さない）
//   週 1 回と手動のときだけ（check.yml）。PR と push では走らせない。赤でも、本番に出すのは止めない。
//
// 読み方をここに書かない。本番の basemap-vector.js に、紙の代わりを渡して描かせ、何を描いたかを見る。
//   層か項目の名前が変わると、その色の線や字が消えるので分かる。
//   紙の代わりは、絵の美しさや重なりは見ない。
//   ブラウザではないので、別のサイトから読む許可（CORS）が外されたことは、ここでは分からない。
import { readFile } from "node:fs/promises";

const 読む = (f) => readFile(new URL(`../public/${f}`, import.meta.url), "utf8");
const 眠る = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 縮尺 15 のタイルを 2 枚。2 枚を合わせて、下の「要るもの」が全部描かれる所を選んだ
export const 場所 = [
  { 名: "東京・浅草", z: 15, x: 29108, y: 12899 },
  { 名: "鎌倉", z: 15, x: 29086, y: 12943 },
];
const 線 = (色, 広さ = 0) => (d) => d.線 === 色 && d.幅 > 広さ;
const 字 = (色) => (d) => d.字 === 色;
// [何が, 本番が使う層と項目, 描いたかの見分け]
export const 要るもの = [
  ["水面", "WA", (d) => d.面 === "water"],
  ["川の線", "RvrCL", 線("water")],
  ["等高線", "Cntr", 線("contour")],
  ["道", "RdCL", 線("road")],
  ["道の太さ", "RdCL の vt_rnkwidth", 線("road", 1)],
  ["国道", "RdCL の vt_rdctg", 線("road-1")],
  ["都道府県道", "RdCL の vt_rdctg", 線("road-2")],
  ["鉄道", "RailCL", 線("rail")],
  ["町の名", "Anno の vt_code 210 と vt_text", 字("town")],
  ["駅の名", "Anno の vt_code 422 と vt_text", 字("station")],
];
// 見ていないもの: 緑地（TpgphArea）と川の名（vt_code 322）は、この 2 枚に無い（2026-12-30）。
//   地下の鉄道を外す項目（vt_railstate）は、名前が変わっても、ここでは分からない

// 紙の代わり。塗った面・引いた線・書いた字を、色の名で控える
function 紙(控え) {
  const 値 = {};
  const 筆 = new Proxy(値, { get: (_, k) => k in 値 ? 値[k]
    : k === "measureText" ? () => ({ width: 10 })
    : k === "fill" ? () => 控え.push({ 面: 値.fillStyle })
    : k === "stroke" ? () => 控え.push({ 線: 値.strokeStyle, 幅: 値.lineWidth })
    : k === "fillText" ? (文) => 控え.push({ 字: 値.fillStyle, 文 })
    : () => {} });
  const 要素 = () => ({ style: {}, dataset: {}, getContext: () => 筆, appendChild: (e) => e, remove() {} });
  return { createElement: 要素, body: 要素() };
}

// 1 回見る。結果 は "読めた" ／ "届かない" ／ "形が違う" ／ "層や項目が無い"
export async function 見る({ 取る = fetch, 要る = 要るもの, 所 = 場所, 間 = 800 } = {}) {
  const 通信 = { 本数: 0, 量: 0 }, 描いた = [], 訳 = [];
  let 届かない = null;
  const 控えて取る = async (...a) => {
    通信.本数++;
    try {
      const r = await 取る(...a);
      if (r.status !== 206) { 届かない = `HTTP ${r.status}`; await r.body?.cancel(); await 眠る(間); return r; }
      return { status: r.status, headers: r.headers, arrayBuffer: async () => {
        try { const b = await r.arrayBuffer(); 通信.量 += b.byteLength; await 眠る(間); return b; }
        catch (e) { 届かない = `本文の途中で ${e.name}`; throw e; }
      } };
    } catch (e) { 届かない = `${e.name} ${e.cause?.code ?? ""}`.trim(); throw e; }
  };
  const g = { VTRead: new Function(`${await 読む("vendor/vtread.js")};return VTRead`)() };
  new Function("window", await 読む("words.js"))(g);   // 出典の字
  new Function("window", "document", "devicePixelRatio", "getComputedStyle", "requestAnimationFrame", "fetch", "console", "Path2D",
    await 読む("basemap-vector.js"))(g, 紙(描いた), 1, (e) => ({ color: /--map-([\w-]+)/.exec(e.style.color)?.[1] }),
    (f) => setTimeout(f), 控えて取る, { warn: (_, 鍵, e) => 訳.push(`${鍵}: ${e.message}`) },
    class {});   // 記号の線の形。Node に無い。何色で描いたかだけを見るので、中身は要らない

  const S = 512;
  for (const { z, x, y } of 所) {
    const 絵 = g.KonjakuBasemapVector.作る({ 変わった() {} });
    絵.描く({ left: x * S + 1, top: y * S + 1, w: S - 2, h: S - 2, z: z + 1 });
    while (絵.様子() === "pending") await 眠る(20);
    await 眠る(20);   // 字は次のコマで置く
    if (絵.様子() !== "ok") {
      const 結果 = 届かない ? "届かない" : /知っている層が無い/.test(訳.at(-1)) ? "層や項目が無い" : "形が違う";
      return { 結果, 訳: [訳.at(-1), 届かない].filter(Boolean).join(" ／ "), 通信, 描いた };
    }
  }
  const 無い = 要る.filter(([, , 見分け]) => !描いた.some(見分け)).map(([名, 元]) => `${名}（${元}）`);
  return { 結果: 無い.length ? "層や項目が無い" : "読めた", 訳: 無い.join("、"), 通信, 描いた };
}

const 言う = {
  届かない: "配信元に届かないか、断られた。相手か回線の都合のことが多い",
  形が違う: "届いたが、読み解けない。ファイルの形か、版の名乗り方が変わったかもしれない",
  層や項目が無い: "読めたが、使っている層か項目が見つからない。名前が変わったかもしれない",
};
const 起きる = {
  届かない: "読めないあいだ、利用者の地図は、前の地図（淡色地図の画像）に戻っている",
  形が違う: "利用者の地図は、前の地図（淡色地図の画像）に戻っている",
  層や項目が無い: "知っている層が 1 つも無ければ前の地図に戻る。一部だけなら戻らず、その線や字が欠けた地図が出ている",
};

// 揺れで赤にしない。間を置いて 2 回までやり直す
export async function 見張る({ 待ち = [30_000, 60_000], 記す = console.log, ...見方 } = {}) {
  for (let 回 = 0; ; 回++) {
    const v = await 見る(見方);
    const 量 = `通信 ${v.通信.本数} 本・${Math.round(v.通信.量 / 1000)} kB`;
    if (v.結果 === "読めた") { 記す(`✓ ベクトルの地図を読めて、使っている層と項目も在る（${量}）`); return true; }
    記す(`✗ ${回 + 1} 回目: ${v.結果} — ${v.訳}（${量}）`);
    if (回 >= 待ち.length) { 記す(`${言う[v.結果]}。\n${起きる[v.結果]}。`); return false; }
    await 眠る(待ち[回]);
  }
}

if (process.argv[1]?.endsWith("vector-live-check.mjs"))
  process.exit(await 見張る(process.argv.includes("--once") ? { 待ち: [] } : {}) ? 0 : 1);
