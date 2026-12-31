// 住所検索の候補を畳む計算。並ぶ順は、検索の並びの検査が見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const { selectAddressCandidates } = loadScript("domain/place/address-candidates.js").KonjakuAddressCandidates;
const TYPES = { 1: "transport", 3: "facility", 4: "nature", 5: "block" };

test("「東京駅」の候補に、同じ名が 2 行出ない（返事には、出入口などで何度も入っている）", () => {
  const reply = JSON.parse(readFileSync(new URL(`../fixtures/search/${encodeURIComponent(encodeURIComponent("東京駅"))}.json`, import.meta.url), "utf8"));
  const places = reply.map(({ properties: { title, dataSource, addressCode }, geometry: { coordinates: [lon, lat] } }) => ({ title, type: TYPES[dataSource] ?? "address", cityCode: addressCode || "", point: { lon, lat } }));
  assert.ok(places.filter(({ title }) => title === "東京駅").length > 1, "返事に 1 つしか無い（この検査が何も見ていない）");
  const titles = Array.from(selectAddressCandidates(places, "東京駅"), ({ title }) => title);
  assert.equal(titles[0], "東京駅");
  assert.deepEqual(titles, [...new Set(titles)]);
});

test("番号の無い物は、いちばん近い区域の物と見る。同じ名が近くに在っても、区域が違えば 2 行のまま", () => {
  const place = (title, cityCode, lon) => ({ title, type: "facility", cityCode, point: { lon, lat: 35 } });
  const places = [place("西の駅", "1", 139), place("東の駅", "2", 139.04), place("交番", "", 139.01), place("交番", "", 139.03), place("交番", "", 139.005)];
  const shown = Array.from(selectAddressCandidates(places, "交番"), ({ title, point }) => [title, point.lon]);
  assert.deepEqual(shown.filter(([title]) => title === "交番"), [["交番", 139.01], ["交番", 139.03]]);
});
