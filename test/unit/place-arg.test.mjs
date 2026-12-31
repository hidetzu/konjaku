// 場所のリンクの字。すでに渡されたリンクが開けなくなるので、形を変えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { placeLink, readPlace, readMapQuery, writeMapQuery, mapUrl } = loadScript(["domain/point/point.js", "application/place/url.js"]).KonjakuPlaceArg;
const TOYOSU = { lat: 35.6553, lon: 139.7967 };
const MODES = ["map", "land", "meiji", "photo", "near"];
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

test("地図画面の URL: 書いて読むと、場所と見かたがもとに戻る（5 つの見かた × 共有の有り無し）", () => {
  for (const mode of MODES) for (const isShare of [true, false]) {
    const params = new URLSearchParams(writeMapQuery({ point: TOYOSU, mode, isShare }));
    const { place, mode: opened, openedLl } = readMapQuery(params, MODES);
    assert.deepEqual({ state: place.state, ...place.point, opened, openedLl, from: params.get("from") },
      { state: "ok", ...TOYOSU, opened: mode, openedLl: "35.65530,139.79670", from: isShare ? "share" : null }, `${mode} ${isShare}`);
  }
});

test("地図画面の URL: 見かたは、いちばん後ろに付く。地図と、渡さないときは、いままでと同じ字", () => {
  assert.equal(writeMapQuery({ point: TOYOSU, mode: "meiji", isShare: true }), `?${LL}&from=share&mode=meiji`);
  assert.equal(writeMapQuery({ point: TOYOSU, mode: "near" }), `?${LL}&mode=near`);
  for (const point of [TOYOSU, { lat: -33.8567844, lon: -151.2152967 }, { ...TOYOSU, name: "豊洲駅" }, { lat: 90.1, lon: 0 }, {}, null, undefined])
    for (const isShare of [true, false, undefined]) for (const more of [{}, { mode: "map" }, { mode: undefined }])
      assert.equal(writeMapQuery({ point, isShare, ...more }), placeLink(point, isShare));
  assert.equal(writeMapQuery({ point: { lat: NaN, lon: 139 }, mode: "meiji", isShare: true }), "", "場所が読めなければ、見かたも載せない");
});

test("地図画面の URL: 前に配ったリンクは、同じ場所を地図で開く", () => {
  for (const shape of SHARED) {
    const params = new URLSearchParams(shape), read = readMapQuery(params, MODES);
    assert.deepEqual(plain(read), { place: plain(readPlace(params)), mode: "map", openedLl: params.get("ll") }, shape);
    assert.deepEqual({ ...read.place.point }, TOYOSU, shape);
  }
});

test("地図画面の URL: 見かたが無い・知らない名は、地図。場所は、そのまま読む", () => {
  for (const mode of ["", "xyz", "Meiji", "meiji ", "toString"]) {
    const read = readMapQuery(new URLSearchParams({ ll: "35.65530,139.79670", mode }), MODES);
    assert.deepEqual([read.mode, read.place.state], ["map", "ok"], mode);
  }
  assert.deepEqual(plain(readMapQuery(new URLSearchParams(""), MODES)), { place: { state: "none", q: null }, mode: "map", openedLl: "" });
  assert.deepEqual(plain(readMapQuery(new URLSearchParams("?ll=x&mode=photo"), MODES)), { place: { state: "bad", q: null }, mode: "photo", openedLl: "x" });
});
