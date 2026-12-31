// 場所のページの作り直しが、配っている 1 枚と合うかの見分け（scripts/place-page.mjs）。外へは頼まない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPage, isSamePage } from "../../scripts/place-page.mjs";

const place = { slug: "tokyo-station", name: "東京駅", lat: 35.6812, lon: 139.7671 };
const published = readFileSync(new URL("../../public/place/tokyo-station.html", import.meta.url), "utf8");
const readText = (key) => published.match(new RegExp(`data-ans="${key}">(?:<strong>)?([^<]+)`))[1];
const answer = { credit: "明治期の地図", answer: readText("head"), secondLine: readText("sub"), supplement: null };

test("場所のページ: 答えが同じなら、作った日が違っても、配っている 1 枚と合う", () => {
  assert.ok(isSamePage(place, answer, published));
  assert.ok(isSamePage(place, answer, buildPage(place, answer, "2027-01-02")));
});

test("場所のページ: 答え、2 行目、位置のどれが違っても、前の 1 枚が無くても、合うと言わない", () => {
  assert.equal(isSamePage(place, { ...answer, answer: "ここは 田 でした" }, published), false);
  assert.equal(isSamePage(place, { ...answer, secondLine: "いまの地形は 台地" }, published), false);
  assert.equal(isSamePage({ ...place, lat: 35.7 }, answer, published), false);
  for (const missing of [null, "", published.replace(/測った日: .*/, "")]) assert.equal(isSamePage(place, answer, missing), false);
});
