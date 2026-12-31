// 部品が名で引く字が、字のファイルにそろっている。名がずれると、画面に undefined が出るか、字が消える。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const nameList = (f, lead) => [...readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8")
  .matchAll(new RegExp(`(?<![\\p{L}.])${lead}\\.([\\p{L}]+)`, "gu"))].map((m) => m[1]);
const assertSameNames = (active, text, count) => {
  assert.equal(active.length, count, `使っている所を読めていない: ${active}`);
  assert.deepEqual([...new Set(active)].sort(), Object.keys(text).sort());
};

test("下地の出典の字は、2 つの描き方のどちらにも在る", () => {
  const active = ["map/basemap.js", "map/basemap-vector.js"].flatMap((f) => nameList(f, "(?:g\\.)?KonjakuWords\\.basemapCredits"));
  assertSameNames(active, loadScript("text/words.js").KonjakuWords.basemapCredits, 2);
});

test("土地の高さの説明の字は、部品が引く名とそろっている", () => {
  const { KonjakuAnswer } = loadScript("text/answer.js");
  assertSameNames(nameList("components/near-height/near-height.js", "words"), loadScript("text/nearby-words.js", { KonjakuAnswer }).KonjakuNearbyWords.heightText, 3);
});

test("市区町村と町名は、住所の順につなぐ。片方だけなら、在るほう。無ければ空", () => {
  const { joinPlaceName } = loadScript("text/words.js").KonjakuWords, municipality = "江東区", town = "豊洲三丁目";
  assert.deepEqual([{ municipality, town }, { municipality, town: null }, { municipality: null, town }, null].map(joinPlaceName), ["江東区 豊洲三丁目", "江東区", "豊洲三丁目", ""]);
});
