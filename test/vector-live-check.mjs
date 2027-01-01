// 地図の下地（国土地理院最適化ベクトルタイル、試験公開）を、いまも読めて描けるかを確かめる。
//   読めないと、画面は黙って前の地図（淡色地図の画像）に戻る。画面は出るので、止まっても誰も気づかない。
//
// 実行: node test/vector-live-check.mjs   （--once は、やり直さない）
//   週 1 回と手動のときだけ（check.yml）。PR と push では走らせない。赤でも、本番に出すのは止めない。
//
// 読み方をここに書かない。本番の描き方に、紙の代わりを渡して描かせ、何を描いたかを見る。
//   層か項目の名前が変わると、その色の線や字が消えるので分かる。
//   紙の代わりは、絵の美しさや重なりは見ない。
//   ブラウザではないので、別のサイトから読む許可（CORS）が外されたことは、ここでは分からない。
import { readFile } from "node:fs/promises";
import { createGsiBasemap } from "../public/infra/basemap/gsi-basemap.js";
import { asScript } from "./unit/lib.mjs";

const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), "utf8");
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 縮尺 15 のタイルを 2 枚。2 枚を合わせて、下の「要るもの」が全部描かれる所を選んだ
export const place = [
  { name: "東京・浅草", z: 15, x: 29108, y: 12899 },
  { name: "鎌倉", z: 15, x: 29086, y: 12943 },
];
const line = (color, area = 0) => (d) => d.line === color && d.width > area;
const textOf = (color) => (d) => d.text === color;
// [何が, 本番が使う層と項目, 描いたかの見分け]
export const requirements = [
  ["水面", "WA", (d) => d.surface === "water"],
  ["川の線", "RvrCL", line("water")],
  ["等高線", "Cntr", line("contour")],
  ["道", "RdCL", line("road")],
  ["道の太さ", "RdCL の vt_rnkwidth", line("road", 1)],
  ["国道", "RdCL の vt_rdctg", line("road-1")],
  ["都道府県道", "RdCL の vt_rdctg", line("road-2")],
  ["鉄道", "RailCL", line("rail")],
  ["町の名", "Anno の vt_code 210 と vt_text", textOf("town")],
  ["駅の名", "Anno の vt_code 422 と vt_text", textOf("station")],
];
// 見ていないもの: 緑地（TpgphArea）と川の名（vt_code 322）は、この 2 枚に無い（2026-12-30）。
//   地下の鉄道を外す項目（vt_railstate）は、名前が変わっても、ここでは分からない

// 紙の代わり。塗った面・引いた線・書いた字を、色の名で控える
function paper(cache) {
  const value = {};
  const pen = new Proxy(value, { get: (_, k) => k in value ? value[k]
    : k === "measureText" ? () => ({ width: 10 })
    : k === "fill" ? () => cache.push({ surface: value.fillStyle })
    : k === "stroke" ? () => cache.push({ line: value.strokeStyle, width: value.lineWidth })
    : k === "fillText" ? (sentence) => cache.push({ text: value.fillStyle, sentence })
    : () => {} });
  const element = () => ({ style: {}, dataset: {}, getContext: () => pen, appendChild: (e) => e, remove() {} });
  return { createElement: element, body: element() };
}

// 1 回見る。結果 は "読めた" ／ "届かない" ／ "形が違う" ／ "層や項目が無い"
export async function inspect({ fetchFile = fetch, needed = requirements, spot = place, interval = 800 } = {}) {
  const network = { requestCount: 0, quantity: 0 }, drew = [], reasonText = [];
  let doesNotArrive = null;
  const fetchThroughCache = async (...a) => {
    network.requestCount++;
    try {
      const r = await fetchFile(...a);
      if (r.status !== 206) { doesNotArrive = `HTTP ${r.status}`; await r.body?.cancel(); await sleep(interval); return r; }
      return { status: r.status, headers: r.headers, arrayBuffer: async () => {
        try { const b = await r.arrayBuffer(); network.quantity += b.byteLength; await sleep(interval); return b; }
        catch (e) { doesNotArrive = `本文の途中で ${e.name}`; throw e; }
      } };
    } catch (e) { doesNotArrive = `${e.name} ${e.cause?.code ?? ""}`.trim(); throw e; }
  };
  const g = { VTRead: new Function(`${await read("vendor/vector-tile-reader.js")};return VTRead`)() };
  new Function("globalThis", asScript(await read("text/words.js"), "text/words.js"))(g);   // 出典の字
  new Function("window", "document", "devicePixelRatio", "getComputedStyle", "requestAnimationFrame", "console", "Path2D",
    await read("map/basemap-vector.js"))(g, paper(drew), 1, (e) => ({ color: /--map-([\w-]+)/.exec(e.style.color)?.[1] }),
    (f) => setTimeout(f), { warn: (_, key, e) => reasonText.push(`${key}: ${e.message}`) },
    class {});   // 記号の線の形。Node に無い。何色で描いたかだけを見るので、中身は要らない

  const S = 512, { readTile } = createGsiBasemap({ vectorReader: g.VTRead, fetch: fetchThroughCache });
  for (const { z, x, y } of spot) {
    const image = g.KonjakuBasemapVector.create({ readTile, changed() {} });
    image.render({ left: x * S + 1, top: y * S + 1, w: S - 2, h: S - 2, z: z + 1 });
    while (image.getStatus() === "pending") await sleep(20);
    await sleep(20);   // 字は次のコマで置く
    if (image.getStatus() !== "ok") {
      const result = doesNotArrive ? "届かない" : /知っている層が無い/.test(reasonText.at(-1)) ? "層や項目が無い" : "形が違う";
      return { result, reasonText: [reasonText.at(-1), doesNotArrive].filter(Boolean).join(" ／ "), network, drew };
    }
  }
  const missingItems = needed.filter(([, , identityOf]) => !drew.some(identityOf)).map(([name, original]) => `${name}（${original}）`);
  return { result: missingItems.length ? "層や項目が無い" : "読めた", reasonText: missingItems.join("、"), network, drew };
}

const say = {
  "届かない": "配信元に届かないか、断られた。相手か回線の都合のことが多い",
  "形が違う": "届いたが、読み解けない。ファイルの形か、版の名乗り方が変わったかもしれない",
  "層や項目が無い": "読めたが、使っている層か項目が見つからない。名前が変わったかもしれない",
};
const wake = {
  "届かない": "読めないあいだ、利用者の地図は、前の地図（淡色地図の画像）に戻っている",
  "形が違う": "利用者の地図は、前の地図（淡色地図の画像）に戻っている",
  "層や項目が無い": "知っている層が 1 つも無ければ前の地図に戻る。一部だけなら戻らず、その線や字が欠けた地図が出ている",
};

// 揺れで赤にしない。間を置いて 2 回までやり直す
export async function watch({ pending = [30_000, 60_000], log = console.log, ...mode } = {}) {
  for (let attempt = 0; ; attempt++) {
    const v = await inspect(mode);
    const quantity = `通信 ${v.network.requestCount} 本・${Math.round(v.network.quantity / 1000)} kB`;
    if (v.result === "読めた") { log(`✓ ベクトルの地図を読めて、使っている層と項目も在る（${quantity}）`); return true; }
    log(`✗ ${attempt + 1} 回目: ${v.result} — ${v.reasonText}（${quantity}）`);
    if (attempt >= pending.length) { log(`${say[v.result]}。\n${wake[v.result]}。`); return false; }
    await sleep(pending[attempt]);
  }
}

if (process.argv[1]?.endsWith("vector-live-check.mjs"))
  process.exit(await watch(process.argv.includes("--once") ? { pending: [] } : {}) ? 0 : 1);
