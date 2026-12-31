// 地形分類の「図式コード → 区分名・成因・災害リスク」の表を作る。
//
// 表は、国土地理院が地理院地図の描画用に配信している style.js の中にある（素の JavaScript の配列リテラル）。
// 凡例の PDF では区分名が図として描かれていて、機械で読めない。
//
// 成因と災害リスクの文は国土地理院の記述をそのまま使う。こちらで書かない。
//
//   node scripts/build-landform.mjs
//
// 出力: 配っている区分の表
// 相手の都合で表が変わりうるので、生成物をリポジトリに置いて差分を見られるようにする。
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = "https://maps.gsi.go.jp/xyz/experimental_landformclassification1/style.js";
// これを下回ったら、読み切れていないとみて書かない。いまの表は 100 番号・36 区分。本当に減ったのなら、人が見てここを直す
const LEAST_CODES = 90, LEAST_CLASSES = 33;

// style.js には配列が2つある。色の表（[コード,"色"]）と、
// onEachFeature の中にある [コード,"区分名","成因など","災害リスク"]。後者だけを読む。
/**
 * 取ってきた字から、配る表を作る。読めないか、小さすぎれば投げる。
 * @param {string} js
 * @returns {{ text: string, codeCount: number, classCount: number, skipped: string[] }} skipped は、表に入れなかった行
 */
export function buildLandformFile(js) {
  const at = js.indexOf("onEachFeature");
  if (at < 0) throw new Error("onEachFeature が見つからない。style.js の形が変わった可能性がある");

  const codes = {}, classes = {}, skipped = [];
  for (const [row, code, name, why, risk] of js.slice(at).matchAll(/\[(\d+),"([^"]*)","([^"]*)","([^"]*)"\]/g)) {
    // 「地図を拡大すると表示されます。」はデータではなく、粗いズームでの案内文。
    // これを区分名として扱うと「判定できた」ことになってしまうので落とす。
    if ((!why && !risk) || /地図を拡大すると表示されます/.test(name + why)) { skipped.push(row); continue; }
    codes[code] = name;
    if (!classes[name]) classes[name] = { why, risk };
  }

  const codeCount = Object.keys(codes).length, classCount = Object.keys(classes).length;
  if (codeCount < LEAST_CODES || classCount < LEAST_CLASSES)
    throw new Error(`表が小さすぎるので書かない（コード ${codeCount} 件、線は ${LEAST_CODES} ／ 区分 ${classCount} 種、線は ${LEAST_CLASSES}）。style.js の形が変わったか、本当に減ったかを見る`);

  const table = {
    note: "国土地理院「地形分類」の図式コード表。成因・災害リスクの文は国土地理院の記述。",
    source: SRC,
    layers: {
      natural: "https://maps.gsi.go.jp/xyz/experimental_landformclassification1/{z}/{x}/{y}.geojson",
      artificial: "https://maps.gsi.go.jp/xyz/experimental_landformclassification2/{z}/{x}/{y}.geojson",
    },
    codes, classes,
  };
  return { text: JSON.stringify(table, null, 1) + "\n", codeCount, classCount, skipped };
}

async function main() {
  const r = await fetch(SRC);
  if (!r.ok) throw new Error(`取得できなかった: ${r.status} ${SRC}`);
  const { text, codeCount, classCount, skipped } = buildLandformFile(await r.text());
  writeFileSync(new URL("../public/data/landform.json", import.meta.url), text);
  console.log(`コード ${codeCount} 件 / 区分 ${classCount} 種 を public/data/landform.json に書いた`);
  console.log(`表に入れなかった行 ${skipped.length} 件（説明が無いか、地図を拡大する案内）`);
  for (const row of skipped) console.log(`  ${row}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main().catch((e) => { console.error(e.message); process.exit(1); });
