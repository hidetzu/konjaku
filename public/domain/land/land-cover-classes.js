// 明治期の低湿地データ（ラスタ）を読む、ただ1つの場所。
//
// なぜ要るか（2026-08-17 に実測）:
//   同じ 14 区分表と同じ分類の計算が 4 か所に散っていた。
//     public/infra/verify.js        点の判定（トップの判定文・バッジ）
//     public/peel3d.js        建物の足元の判定（/peel）
//     手元の測る道具          サンプリング
//     build-water.js          面の集計と、水域の二値マスク → GeoJSON
//                             2026-10-10 に消した（hidetzu/konjaku#538）
//   しかも `scripts/check.mjs` が突き合わせていたのは 3 か所だけで、
//     build-water.js は走査対象から漏れていた（`.js` の一覧に入っていなかった）。
//   掟6「同じ問いに答える実装を2つ持たない。やむを得ず持つときは機械で突き合わせる」。
//   突き合わせるより、1 つにするほうが強い。
//
// ここは「読む」だけ。何を画面に出すか（点で言うか、面で言うか、どう名乗るか）は
//   ここでは決めない。決めると、また画面ごとに枝が生える。
//
// 環境:
//   ブラウザ  import で読む。まだ import していない側には、globalThis.KonjakuSwale
//   Node      await import("../public/domain/land/land-cover-classes.js") → globalThis.KonjakuSwale
//   escape-html.js と同じ作法（副作用で globalThis に生やす）。ESM の export にすると
//     ブラウザ側が module 読み込みになり、既存の <script> の順番が壊れる。

// 明治期の低湿地の 14 区分。配色は凡例 lw_legend.pdf から抽出したもの。
// https://cyberjapandata.gsi.go.jp/legend/lw_legend.pdf
// 水域は 2 つだけ（干潟・砂浜 / 河川・湖沼・海面）。残り 12 は水ではない。
// openWater は、「昔の水面」と言ってよい区分（nearest-water.js）。干潟・砂浜は水域だが、水面とは言わない。
const SWALE = [
  { rgb: [254, 227, 200], name: "砂礫地" },
  { rgb: [254, 200, 200], name: "泥地" },
  { rgb: [228, 172, 123], name: "泥炭地" },
  { rgb: [200, 200, 228], name: "湿地" },
  { rgb: [209, 234, 255], name: "干潟・砂浜", water: true },
  { rgb: [147, 200, 254], name: "河川・湖沼・海面", water: true, openWater: true },
  { rgb: [251, 247, 176], name: "田" },
  { rgb: [225, 227, 118], name: "深田" },
  { rgb: [227, 227, 200], name: "塩田" },
  { rgb: [162, 222, 162], name: "草地" },
  { rgb: [173, 200, 147], name: "荒地" },
  { rgb: [119, 227, 201], name: "ヨシ" },
  { rgb: [173, 255, 173], name: "茅" },
  // 堤防だけが、公式の凡例で「線型データ」（残り 13 は「面型データ」）。
  //   土地が堤防だったのではなく、そこに構築物が描かれていた。「ここは 堤防 でした」とは言わない。
  //   捨てはしない。代表回答に使わないだけ。
  { rgb: [144, 73, 11], name: "堤防", line: true },
];

// 色の許容差。配信されるタイルは PNG だが、拡大・縮小や合成で数の上では少しずれる。
// 上げると、隣の区分に吸われる。下げると、ほとんどが「区分なし」に落ちる。
const TOLERANCE = 60;

// 1 画素 → 区分。当てはまらなければ null（＝この画素は 14 区分のどれでもない）。
// 透明（a < 8）は「区分が無い」であって「水ではない」ではない。呼ぶ側で分けること。
// 順番が意味を持つ。まず「いちばん近い色」を選び、そのあとで許容差を見る。
//   逆にして「許容差の内側でいちばん近い色」にすると、いちばん近い色が許容差より遠いときに、2 番目の色を答えてしまう。
function classify(r, g, b) {
  let best = null, bd = Infinity;
  for (const c of SWALE) {
    const d = (c.rgb[0] - r) ** 2 + (c.rgb[1] - g) ** 2 + (c.rgb[2] - b) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return Math.sqrt(bd) <= TOLERANCE ? best : null;
}

// 区分の名前から「水域だったか」を引く、ただ 1 か所。
// 呼ぶ側が `SWALE.find(c => c.name === x)?.water` を書き写さない。
//   実測（2026-08-18）: 同じ式が peel3d.js に 3 か所・ここに 1 か所あった。
//   表そのものを書き写すより見つけにくい（式なので grep しても目に留まらない）。
// 知らない名前は false ではなく undefined。「水ではない」と「知らない」は別。
const isWater = (name) => SWALE.find((c) => c.name === name)?.water;

// 区分の名前から「線で描かれたものか」を引く。知らない名前は undefined（isWater と同じ作法）。
const isLine = (name) => {
  const c = SWALE.find((x) => x.name === name);
  return c && !!c.line;
};

// 256×256 の 1 枚（画素ごとの区分の番号）のうち、画面に映る所を、番号ごとに counts へ足す。
//   x0, y0 は、画面の左上から見た 1 枚の左上。w, h は画面の広さ。
//   地図を引くあいだ、1 コマごとに画面の全部の画素を数える。1 画素ごとに名を引くと、それだけで引っかかる。
function countVisible(classes, { x0, y0, w, h }, counts) {
  const fromX = Math.max(0, Math.ceil(-x0)), toX = Math.min(256, w - x0), toY = Math.min(256, h - y0);
  for (let y = Math.max(0, Math.ceil(-y0)); y < toY; y++)
    for (let i = y * 256 + fromX; i < y * 256 + toX; i++) counts[classes[i]]++;
}

// 番号ごとの数を、区分の名ごとの数にする。色の無い所（0）と、凡例に無い色（255）は入れない。数が同じなら、SWALE の順
const toNamedCounts = (counts) => new Map(SWALE.map((c, i) => [c.name, counts[i + 1]]).filter(([, n]) => n));

// 番号ごとの数を、範囲の集計にする。色の無い所と、凡例に無い色の数は、区分と分けて残す。画面が断りに使う。
const tallyArea = (counts) => {
  const classCounts = Object.fromEntries(SWALE.map(({ name }, i) => [name, counts[i + 1]]));
  return { classCounts, classifiedPixels: Object.values(classCounts).reduce((sum, n) => sum + n, 0), transparentPixels: counts[0], unknownPixels: counts[255] };
};

// 範囲の集計から、土地の区分だけを割合にする形へ直す。
//   線で描かれたもの（堤防）は、画素の数が線の太さで決まる。土地の広さではないので、分母にも入れない。
//   返り: { items: [[区分, 画素数], …] 多い順。同じ数なら凡例の順, denominator: items の画素数の和, line: 描かれている線の名前 }
const areaShares = ({ classCounts }) => {
  const present = Object.entries(classCounts).filter(([, n]) => n > 0);
  const items = present.filter(([name]) => !isLine(name)).sort((a, b) => b[1] - a[1]);
  return { items, denominator: items.reduce((sum, [, n]) => sum + n, 0), line: present.filter(([name]) => isLine(name)).map(([name]) => name) };
};

// 画面に出す割合。0% に丸まる区分は出さない。出すと「在るのに 0」に見える。省いた数も返す。
const MIN_PERCENT = 0.5;
const roundShares = ({ items, denominator }) => {
  const shown = items.filter(([, n]) => n / denominator >= MIN_PERCENT / 100);
  return { shown: shown.map(([name, n]) => ({ name, percent: Math.round(n / denominator * 100) })), omittedCount: items.length - shown.length, minPercent: MIN_PERCENT };
};

export { SWALE, TOLERANCE, classify, countVisible, toNamedCounts, tallyArea, areaShares, roundShares, isWater, isLine };
globalThis.KonjakuSwale = { SWALE, TOLERANCE, classify, countVisible, toNamedCounts, tallyArea, areaShares, roundShares, isWater, isLine };   // まだ import していない側のための橋
