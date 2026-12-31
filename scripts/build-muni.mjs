// 市区町村コードから名前を引く表を作る。書き出す先は、配っている市区町村の表。
//
// 回し方: `node scripts/build-muni.mjs`
// npm run check から呼ばない（相手先の答えに寄りかかる）。
//
// なぜ要るか: 地理院の逆ジオコーディングは、町名（`lv01Nm`）と市区町村コード（`muniCd`）を返す。町名だけだと、どこの町か分からない。
// 都道府県は、名前が重なるもの（府中市・伊達市 など）にだけ付ける。ほかは市区町村名だけで足り、付けると幅を食う。
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dateString } from "../public/domain/record-date.js";

const SRC = "https://maps.gsi.go.jp/js/muni.js";
// これより少なければ、読み切れていないとみて書かない。2026-08-29 に取った表は 1,919 件。合併では、1 年に何件も減らない
const LEAST = 1800;

/**
 * 取ってきた字から、配る表を作る。読めた数が少なすぎれば投げる。
 * @param {string} raw
 * @param {string} retrievedAt YYYY-MM-DD
 * @returns {{ text: string, muni: Record<string, string>, unresolved: string[], prefixed: number, skipped: string[] }}
 *   prefixed は都道府県を足した数、skipped は形が合わず、表に入れなかった行
 */
export function buildMuniFile(raw, retrievedAt) {
  // `GSI.MUNI_ARRAY["1101"] = '1,北海道,1101,札幌市　中央区';`
  const table = new Map(), skipped = [];
  for (const [line] of raw.matchAll(/GSI\.MUNI_ARRAY\[[^;\n]*/g)) {
    const [, code, fields] = /^GSI\.MUNI_ARRAY\["(\d+)"\]\s*=\s*'([^']*)'/.exec(line) ?? [];
    const v = fields?.split(",") ?? [];
    if (v.length < 4) { skipped.push(line); continue; }
    // 原典は「札幌市　中央区」のように全角空白で区切る。詰める（幅を食うだけ）
    table.set(code, { pref: v[1], name: v[3].replace(/　/g, "") });
  }
  if (table.size < LEAST) throw new Error(`${table.size} 件しか読めなかった（${LEAST} 件は在るはず）。原典の形が変わった可能性がある`);

  // 市区町村名だけで重なるものを数える
  const countByName = new Map();
  for (const { name } of table.values()) countByName.set(name, (countByName.get(name) ?? 0) + 1);

  const muni = {};
  let prefixed = 0;
  for (const [code, { pref, name }] of table) {
    const isShared = countByName.get(name) > 1;
    muni[code] = isShared ? pref + name : name;
    if (isShared) prefixed++;
  }

  // 都道府県を付けても残る重なりは、隠さずに書き出す
  const after = new Map();
  for (const v of Object.values(muni)) after.set(v, (after.get(v) ?? 0) + 1);
  const unresolved = [...after].filter(([, n]) => n > 1).map(([k]) => k).sort();

  const text = JSON.stringify({
    note: "市区町村コードから名前を引く表。国土地理院の逆ジオコーディングが返す muniCd に対応する。",
    rule: "市区町村名だけで重なるものにだけ、都道府県を足してある。重ならないものは市区町村名だけ。",
    caveat: "都道府県を足しても、同じ都道府県の中で同じ名前になるものが残る。unresolved に書き出してある。",
    source: { name: "国土地理院 地理院地図 muni.js", url: SRC, retrieved_at: retrievedAt },
    unresolved,
    muni,
  }) + "\n";
  return { text, muni, unresolved, prefixed, skipped };
}

async function main() {
  const r = await fetch(SRC, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`取れなかった: ${r.status} ${SRC}`);
  const today = dateString(), { text, muni, unresolved, prefixed, skipped } = buildMuniFile(await r.text(), today);
  writeFileSync(new URL("../public/data/muni.json", import.meta.url), text);

  console.log(`市区町村の表を書き出した（実測 ${today}）`);
  console.log(`  読んだ            ${Object.keys(muni).length} 件`);
  console.log(`  形が合わない行     ${skipped.length} 件（表に入れていない）`);
  for (const line of skipped) console.log(`    ${line}`);
  console.log(`  都道府県を足した   ${prefixed} 件`);
  console.log(`  ⚠ それでも重なる   ${unresolved.length} 件${unresolved.length ? "（" + unresolved.join("・") + "）" : ""}`);
  console.log(`  いちばん長い名前   ${Object.values(muni).sort((a, b) => b.length - a.length)[0]}`);
  console.log(`  大きさ            ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main().catch((e) => { console.error(`⚠ ${e.message}`); process.exit(1); });
