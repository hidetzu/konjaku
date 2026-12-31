// 場所のリンクの字（public/place-arg.js）。すでに渡されたリンクが開けなくなるので、形を変えない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { 場所のリンク, readPlace, mapUrl } = loadScript(["domain/point.js", "place-arg.js"]).KonjakuPlaceArg;
const 豊洲 = { lat: 35.6553, lon: 139.7967 };

test("緯度、経度の順で、小数は 5 桁", () => {
  assert.equal(場所のリンク(豊洲), "?ll=35.65530,139.79670");
  assert.equal(場所のリンク({ lat: -33.8567844, lon: -151.2152967 }), "?ll=-33.85678,-151.21530");
  assert.equal(場所のリンク({ lat: 0, lon: 180 }), "?ll=0.00000,180.00000");
});

test("共有するときだけ、共有の印が付く", () => {
  assert.equal(場所のリンク(豊洲, true), "?ll=35.65530,139.79670&from=share");
  assert.equal(場所のリンク(豊洲, false), 場所のリンク(豊洲));
});

test("名前や年代は、入っていても載せない", () => {
  for (const 名 of ["", "豊洲駅", "A&B=?#/%", "碑🗿", "?q=&"])
    assert.equal(場所のリンク({ ...豊洲, name: 名, title: 名, q: 名, era: 名 }), 場所のリンク(豊洲));
});

test("読めない座標では、空の字を返す", () => {
  for (const 点 of [undefined, null, {}, { lat: 35 }, { lat: NaN, lon: 139 }, { lat: "x", lon: 139 }, { lat: 90.1, lon: 0 }, { lat: 0, lon: -180.1 }, { lat: Infinity, lon: 0 }])
    for (const 共有 of [true, false]) assert.equal(場所のリンク(点, 共有), "");
});

test("作ったリンクを読むと、同じ場所に戻る", () => {
  for (let i = 0; i <= 200; i++) {
    const 点 = { lat: -90 + i * 0.9, lon: 180 - i * 1.8 }, 読 = readPlace(new URLSearchParams(場所のリンク(点, i % 2 === 0)));
    assert.equal(読.state, "ok");
    assert.ok(Math.abs(読.point.lat - 点.lat) <= 6e-6 && Math.abs(読.point.lon - 点.lon) <= 6e-6);
  }
});

test("前に配ったリンクは、いまも同じ場所を開く", () => {
  const ll = "ll=35.65530,139.79670";
  for (const 形 of [
    `?q=&${ll}`, `?q=豊洲&${ll}`, `?q=${encodeURIComponent("A&B=?#/% 碑🗿")}&${ll}`,
    `?${ll}`, `?${ll}&from=share`, `?q=&${ll}&from=share`,
    `?q=&${ll}&era=gazo1`, `?q=豊洲&${ll}&era=gazo1&b=12345`, `?${ll}&b=12345&from=share`,
    `?q=&${ll.replace(",", "%2C")}`, "?q=&ll=35.6553,139.7967",
  ]) {
    const { state, point } = readPlace(new URLSearchParams(形));
    assert.deepEqual({ state, ...point }, { state: "ok", ...豊洲 }, 形);
  }
});

test("地図へ戻るとき、同じ場所を覚えていれば場所を付けない", () => {
  const 場所 = { state: "ok", point: 豊洲, q: "豊洲" };
  assert.equal(mapUrl(場所, null), "./?ll=35.65530,139.79670");
  assert.equal(mapUrl(場所, JSON.stringify({ lat: 35.655301, lon: 139.796699 })), "./");
  assert.equal(mapUrl(場所, JSON.stringify({ lat: 35.6554, lon: 139.7967 })), "./?ll=35.65530,139.79670");
  for (const 壊れた of ["", "x", "null", "{}"]) assert.equal(mapUrl(場所, 壊れた), "./?ll=35.65530,139.79670");
  assert.equal(mapUrl({ state: "bad" }, null), "./");
});
