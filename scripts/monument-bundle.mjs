// 今昔 — 配っている自然災害伝承碑（z8 のタイル）を、全国で 1 つの束にする。
//
// 回し方: `node scripts/monument-bundle.mjs`（取り込み直したときは、ingest-monuments.mjs が続けて呼ぶ）
//   外へは出ない。public/data/monument/ のタイルを読み、同じ所の all.json へ書く。
//
// なぜ要るか: 地図の画面がタイルを読むと、見ている地方が配信元へ伝わる。
//   どこを見ていても同じファイルを読めば、伝わらない（docs/SPEC.md）。深掘りは、いままでどおりタイルを読む。
//
// 中身はタイルと同じで、項目ごとの列に並べ直すだけ。伝承内容・住所・取り出した年は入れない。
//   位置は小数 6 桁の整数にして、前の碑との差で持つ（圧縮後で約 8% 小さい）。戻すのは monument.js の 束を解く。
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const 差 = (v) => v.map((x, i) => x - (i ? v[i - 1] : 0));

export function 束ねる({ source, at }, 碑) {
  const 列 = [...碑].sort((a, b) => (a.id < b.id ? -1 : 1));
  const 度 = (k) => 差(列.map((m) => Math.round(m[k] * 1e6)));
  return {
    note: `${source}。タイルと同じ中身を、項目ごとに並べ直したもの。碑があることと、その地点が被災したことは別。`,
    at, count: 列.length,
    id: 列.map((m) => m.id), lon: 度("lon"), lat: 度("lat"),
    ...Object.fromEntries(["name", "disasterName", "disasterKind", "builtYear"].map((k) => [k, 列.map((m) => m[k])])),
  };
}

export async function 書く(所) {
  const 読む = async (f) => JSON.parse(await readFile(join(所, f), "utf8"));
  const 表 = await 読む("tiles.json");
  const 碑 = (await Promise.all(表.tiles.map((k) => 読む(`${表.z}/${k}.json`)))).flatMap((j) => j.items);
  if (碑.length !== 表.count) throw new Error(`タイルの碑が ${碑.length} 件で、表の ${表.count} 件と違う`);
  const 字 = JSON.stringify(束ねる(表, 碑));
  await writeFile(join(所, "all.json"), 字);
  return { 数: 碑.length, 生: Buffer.byteLength(字), gz: gzipSync(字).length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const r = await 書く(join(new URL("..", import.meta.url).pathname, "public", "data", "monument"));
  console.log(`束  ${r.数} 件 ／ 生 ${Math.round(r.生 / 1024)}KB ／ gz ${Math.round(r.gz / 1024)}KB`);
}
