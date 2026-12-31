// 住所検索の候補を並べて畳む計算。本物の返事での並びは、検索の並びの検査が見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectAddressCandidates } from "../../public/domain/place/address-candidates.js";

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

test("並ぶ順: 市区町村の名、町の名、名の合う町字、駅と施設、ほかの順。市区町村どうしは、区・市・町・村の順。同じなら届いた順", () => {
  // 届いた順。1 つ目の字が、並ぶはずの順（a が先頭）
  const arrived = [
    ["m", "facility", "川崎病院"], ["n", "facility", "川崎駅"], ["j", "transport", "川崎駅"], ["c", "address", "福岡県田川郡川崎町"], ["o", "other", "川崎"],
    ["e", "address", "長野県北郡川崎村"], ["b", "address", "神奈川県川崎市"], ["d", "address", "宮城県柴田郡川崎町"], ["l", "address", "東京都青梅市川崎町"], ["f", "address", "岩手県一関市川崎"],
    ["g", "address", "福島県耶麻郡猪苗代町大字川崎"], ["h", "block", "川崎二丁目"], ["k", "facility", "川崎"], ["p", "address", "川崎市"], ["a", "address", "神奈川県川崎市川崎区"],
    ["q", "block", "東川崎二丁目"], ["i", "address", "北海道川崎"],
  ].map(([order, type, title], i) => ({ order, type, title, cityCode: String(i + 1), point: { lon: 130 + i, lat: 35 } }));
  const shown = selectAddressCandidates(arrived, "川崎", 20).map(({ point }) => arrived[point.lon - 130].order);
  assert.equal(shown.join(""), "abcdefghijklmnopq");
  assert.equal(selectAddressCandidates(arrived, "川崎").length, 8, "省けば 8 つまで");
});

test("番号の無い物が同じ区域に入るのは、約 5km（緯度で 0.045 度）まで。東西の遠さは、緯度で縮めて測る", () => {
  // 東へ 0.06 度は、45 度では 0.0424 度ぶん、24 度では 0.0548 度ぶん（cos 45° = 0.7071、cos 24° = 0.9135）
  for (const [name, lat, east, north, expected] of [["北へ 0.044 度", 35, 0, 0.044, 1], ["北へ 0.046 度", 35, 0, 0.046, 2], ["45 度で東へ 0.06 度", 45, 0.06, 0, 1], ["24 度で東へ 0.06 度", 24, 0.06, 0, 2]]) {
    const places = [{ title: "役所", type: "facility", cityCode: "1", point: { lon: 135, lat } }, { title: "役所", type: "facility", cityCode: "", point: { lon: 135 + east, lat: lat + north } }];
    assert.equal(selectAddressCandidates(places, "役所").length, expected, name);
  }
});
