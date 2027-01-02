// 場所のリンクの字。すでに渡されたリンクが開けなくなるので、形を変えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { placeLink, readPlace, readMapQuery, writeMapQuery, mapUrl } = loadScript(["domain/point/point.js", "application/place/url.js"]).KonjakuPlaceArg;
const TOYOSU = { lat: 35.6553, lon: 139.7967 };
const plain = (value) => JSON.parse(JSON.stringify(value));   // 別の器で作られた値を、字と数だけで比べる
const LL = "ll=35.65530,139.79670";
// 前に配ったリンク
const SHARED = [
  `?q=&${LL}`, `?q=豊洲&${LL}`, `?q=${encodeURIComponent("A&B=?#/% 碑🗿")}&${LL}`,
  `?${LL}`, `?${LL}&from=share`, `?q=&${LL}&from=share`,
  `?q=&${LL}&era=gazo1`, `?q=豊洲&${LL}&era=gazo1&b=12345`, `?${LL}&b=12345&from=share`,
  `?q=&${LL.replace(",", "%2C")}`, "?q=&ll=35.6553,139.7967",
];

test("緯度、経度の順で、小数は 5 桁", () => {
  assert.equal(placeLink(TOYOSU), "?ll=35.65530,139.79670");
  assert.equal(placeLink({ lat: -33.8567844, lon: -151.2152967 }), "?ll=-33.85678,-151.21530");
  assert.equal(placeLink({ lat: 0, lon: 180 }), "?ll=0.00000,180.00000");
});

test("共有するときだけ、共有の印が付く", () => {
  assert.equal(placeLink(TOYOSU, true), "?ll=35.65530,139.79670&from=share");
  assert.equal(placeLink(TOYOSU, false), placeLink(TOYOSU));
});

test("名前や年代は、入っていても載せない", () => {
  for (const name of ["", "豊洲駅", "A&B=?#/%", "碑🗿", "?q=&"])
    assert.equal(placeLink({ ...TOYOSU, name: name, title: name, q: name, era: name }), placeLink(TOYOSU));
});

test("読めない座標では、空の字を返す", () => {
  for (const point of [undefined, null, {}, { lat: 35 }, { lat: NaN, lon: 139 }, { lat: "x", lon: 139 }, { lat: 90.1, lon: 0 }, { lat: 0, lon: -180.1 }, { lat: Infinity, lon: 0 }])
    for (const share of [true, false]) assert.equal(placeLink(point, share), "");
});

test("作ったリンクを読むと、同じ場所に戻る", () => {
  for (let i = 0; i <= 200; i++) {
    const point = { lat: -90 + i * 0.9, lon: 180 - i * 1.8 }, loadedCount = readPlace(new URLSearchParams(placeLink(point, i % 2 === 0)));
    assert.equal(loadedCount.state, "ok");
    assert.ok(Math.abs(loadedCount.point.lat - point.lat) <= 6e-6 && Math.abs(loadedCount.point.lon - point.lon) <= 6e-6);
  }
});

test("前に配ったリンクは、いまも同じ場所を開く", () => {
  for (const shape of SHARED) {
    const { state, point } = readPlace(new URLSearchParams(shape));
    assert.deepEqual({ state, ...point }, { state: "ok", ...TOYOSU }, shape);
  }
});

test("地図へ戻るとき、同じ場所を覚えていれば場所を付けない", () => {
  const place = { state: "ok", point: TOYOSU, q: "豊洲" };
  assert.equal(mapUrl(place, null), "./?ll=35.65530,139.79670");
  assert.equal(mapUrl(place, JSON.stringify({ lat: 35.655301, lon: 139.796699 })), "./");
  assert.equal(mapUrl(place, JSON.stringify({ lat: 35.6554, lon: 139.7967 })), "./?ll=35.65530,139.79670");
  for (const isBroken of ["", "x", "null", "{}"]) assert.equal(mapUrl(place, isBroken), "./?ll=35.65530,139.79670");
  assert.equal(mapUrl({ state: "bad" }, null), "./");
});

const VIEWS = [{}, { mode: "land" }, { mode: "near" }, { mode: "past" }, { mode: "past", sub: "meiji" }, { mode: "past", sub: "photo" }, { mode: "past", sub: "photo", era: "1961" }];
const read = (query) => plain(readMapQuery(new URLSearchParams(query))), NO_VIEW = { mode: null, sub: null, era: null };
test("地図画面の URL: 書いて読むと、場所・見かた・年代・共有の印がもとに戻る", () => {
  for (const view of VIEWS) for (const isShare of [true, false])
    assert.deepEqual(read(writeMapQuery({ point: TOYOSU, view, isShare })), { place: { state: "ok", point: TOYOSU, q: null }, view: { ...NO_VIEW, ...view }, isShared: isShare }, `${JSON.stringify(view)} ${isShare}`);
});

test("地図画面の URL: 載るのは、場所・共有の印・見かた・年代だけ。地図なら、場所のリンクと同じ字", () => {
  assert.equal(writeMapQuery({ point: TOYOSU, view: { mode: "past", sub: "photo", era: "1961" }, isShare: true }), `?${LL}&from=share&mode=past&sub=photo&era=1961`);
  const leak = { name: "豊洲駅", title: "豊洲駅", q: "豊洲", origin: "here", ll: "1,2" };
  for (const view of VIEWS) for (const isShare of [true, false])
    assert.equal(writeMapQuery({ point: { ...TOYOSU, ...leak }, view: { ...view, ...leak }, isShare, ...leak }), writeMapQuery({ point: TOYOSU, view, isShare }));
  for (const point of [TOYOSU, { lat: -33.8567844, lon: -151.2152967 }, { lat: 90.1, lon: 0 }, {}, null, undefined])
    for (const isShare of [true, false, undefined]) for (const more of [{}, { view: {} }, { view: undefined }, { view: null }])
      assert.equal(writeMapQuery({ point, isShare, ...more }), placeLink(point, isShare));
  assert.equal(writeMapQuery({ point: { lat: NaN, lon: 139 }, view: { mode: "land" }, isShare: true }), "", "場所が読めなければ、見かたも載せない");
});

test("地図画面の URL: 前に配ったリンクは、同じ場所を開く。知らない字は、そのまま渡す", () => {
  for (const shape of SHARED) {
    const params = new URLSearchParams(shape), { place, view, isShared } = read(shape);
    assert.deepEqual([place, isShared, view.mode, view.sub], [plain(readPlace(params)), params.get("from") === "share", null, null], shape);
    assert.deepEqual(place.point, TOYOSU, shape);
  }
  assert.deepEqual(read(""), { place: { state: "none", q: null }, view: NO_VIEW, isShared: false });
  assert.deepEqual(read("?ll=x&mode=xyz&from=x"), { place: { state: "bad", q: null }, view: { ...NO_VIEW, mode: "xyz" }, isShared: false });
});

test("地図へ戻るとき、違う場所なら、覚えている見かたも付ける。壊れた見かたは付けない", () => {
  const place = { state: "ok", point: TOYOSU }, other = { lat: 35.7, lon: 139.6 };
  assert.equal(mapUrl(place, JSON.stringify({ ...other, view: { mode: "past", sub: "photo", era: "1961" } })), `./?${LL}&mode=past&sub=photo&era=1961`);
  for (const view of [undefined, null, {}, 3, "land"]) assert.equal(mapUrl(place, JSON.stringify({ ...other, view })), `./?${LL}`);
  assert.equal(mapUrl(place, JSON.stringify({ ...TOYOSU, view: { mode: "land" } })), "./", "同じ場所なら、覚えから出す");
});
