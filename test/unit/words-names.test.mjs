// 部品が名で引く字が、字のファイルにそろっている。名がずれると、画面に undefined が出るか、字が消える。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const 名たち = (f, 頭) => [...readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8")
  .matchAll(new RegExp(`(?<![\\p{L}.])${頭}\\.([\\p{L}]+)`, "gu"))].map((m) => m[1]);
const そろう = (使う, 字, 数) => {
  assert.equal(使う.length, 数, `使っている所を読めていない: ${使う}`);
  assert.deepEqual([...new Set(使う)].sort(), Object.keys(字).sort());
};

test("下地の出典の字は、2 つの描き方のどちらにも在る", () => {
  const 使う = ["basemap.js", "basemap-vector.js"].flatMap((f) => 名たち(f, "g\\.KonjakuWords\\.下地の出典"));
  そろう(使う, loadScript("words.js").KonjakuWords.下地の出典, 2);
});

test("土地の高さの説明の字は、部品が引く名とそろっている", () => {
  const { KonjakuAnswer } = loadScript("answer.js");
  そろう(名たち("components/near-height/near-height.js", "言葉"), loadScript("nearby-words.js", { KonjakuAnswer }).KonjakuNearbyWords.高さの字, 3);
});
