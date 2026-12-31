// 場所のリンクの字（public/domain/place/url.js）。すでに渡されたリンクが開けなくなるので、形を変えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { placeLink, readPlace, mapUrl } = loadScript(["domain/point.js", "domain/place/url.js"]).KonjakuPlaceArg;
const TOYOSU = { lat: 35.6553, lon: 139.7967 };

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
  const ll = "ll=35.65530,139.79670";
  for (const shape of [
    `?q=&${ll}`, `?q=豊洲&${ll}`, `?q=${encodeURIComponent("A&B=?#/% 碑🗿")}&${ll}`,
    `?${ll}`, `?${ll}&from=share`, `?q=&${ll}&from=share`,
    `?q=&${ll}&era=gazo1`, `?q=豊洲&${ll}&era=gazo1&b=12345`, `?${ll}&b=12345&from=share`,
    `?q=&${ll.replace(",", "%2C")}`, "?q=&ll=35.6553,139.7967",
  ]) {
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
