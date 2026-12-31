// 今昔 — 自然災害伝承碑を国土地理院から取り込み、全国で 1 つの束を書く。
//
// 回し方: `node scripts/ingest-monuments.mjs`
// 取り込み直したら、`docs/SPEC.md` 3 節の件数と、静的検査が持つ束の SHA-256 も直す（検査が突き合わせる）。
//
// 404 は「そこに碑が無い」、それ以外の失敗は「聞けなかった」。混ぜない。
//   伝承碑は maxNativeZoom: 7 なので、z7 で聞く。1 枚ずつ 0.8 秒おきに聞くので、2 分半ほどかかる。
import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { toMonument, createBundle } from "./monument-bundle.mjs";
import { dateString } from "../public/domain/record-date.js";

const OUT = new URL("../public/data/monument/all.json", import.meta.url);
const Z = 7, X = [107, 119], Y = [46, 58], WAIT_MS = 800;

/**
 * タイルを 1 枚ずつ聞いて、碑を集める。ファイルへは触らない。
 * @param {(url: string) => Promise<Response>} get
 * @param {() => Promise<unknown>} wait 次の 1 枚を聞く前に待つ
 * @returns dropped は、番号か位置が無くて入れなかった碑（どのタイルの、何という名か）
 */
export async function collectMonuments(get, wait) {
  const monument = new Map(), dropped = [];
  const tile = { fetched: 0, empty: 0, unanswered: [] };
  for (let x = X[0]; x <= X[1]; x++) {
    for (let y = Y[0]; y <= Y[1]; y++) {
      if (x !== X[0] || y !== Y[0]) await wait();
      const r = await get(`https://maps.gsi.go.jp/xyz/disaster_lore_all/${Z}/${x}/${y}.geojson`).catch(() => null);
      if (!r) { tile.unanswered.push(`${x}/${y} 接続できない`); continue; }
      if (r.status === 404) { tile.empty++; continue; }
      if (!r.ok) { tile.unanswered.push(`${x}/${y} ${r.status}`); continue; }
      const j = await r.json().catch(() => null);
      // features の無い返事は「碑が無い」ではない。断りの字などが 200 で来ることがある
      if (!Array.isArray(j?.features)) { tile.unanswered.push(`${x}/${y} 読めない`); continue; }
      tile.fetched++;
      for (const f of j.features) {
        const m = toMonument(f);
        if (m) monument.set(m.id, m);
        else dropped.push(`${x}/${y} ${f?.properties?.LoreName || "名前なし"}`);
      }
    }
  }
  return { monument: [...monument.values()], tile, dropped };
}

async function main() {
  const { monument, tile, dropped } = await collectMonuments(
    (url) => fetch(url, { signal: AbortSignal.timeout(30000) }), () => sleep(WAIT_MS));

  // 聞けなかったタイルが 1 枚でもあれば、書かない。欠けたまま配ると「その辺りに碑は無い」と読まれる。
  //   1 件も無いときも同じ。置き場所が変わって、全部 404 になったときに空で上書きしない。
  if (tile.unanswered.length || !monument.length) {
    console.error(tile.unanswered.length
      ? `聞けなかったタイルが ${tile.unanswered.length} 枚ある: ${tile.unanswered.join(" / ")}`
      : "碑が 1 件も無い");
    console.error("書かずに終える。");
    process.exit(1);
  }

  const at = dateString();
  const text = JSON.stringify(createBundle(at, monument));
  await writeFile(OUT, text);

  const kb = (b) => `${(b / 1024).toFixed(0)}KB`;
  console.log(`自然災害伝承碑を取り込んだ（${at}）`);
  console.log(`タイル  取れた ${tile.fetched} ／ 空 ${tile.empty} ／ 聞けず 0`);
  console.log(`碑      ${monument.length} 件 ／ 生 ${kb(Buffer.byteLength(text))} ／ gz ${kb(gzipSync(text).length)}`);
  console.log(`入れなかった碑 ${dropped.length} 件（番号か位置が無い）`);
  for (const line of dropped) console.log(`  ${line}`);
  console.log(`SHA-256 ${createHash("sha256").update(text).digest("hex")}（test/check/next.mjs に写す）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
