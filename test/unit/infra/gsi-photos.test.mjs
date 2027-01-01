// 写真を読む口の約束を、国土地理院から読む所と、メモリの実装の両方で見る。絵の住所を引く口も、ここで見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const { KonjakuGsiPhotos, KonjakuAnswerType } = loadScript(["domain/point/point.js", "domain/point/displacement.js", "domain/point/geo.js", "domain/answer.js", "domain/past/photo-history.js", "infra/past/gsi-photos.js"]), { createAnswer } = KonjakuAnswerType;
const POINT = { lon: 139.7967, lat: 35.6553 }, HOST = "https://cyberjapandata.gsi.go.jp/xyz";
const LAYERS = { 1936: ["ort_riku10", "png"], 1945: ["ort_USA10", "png"], 1961: ["ort_old10", "png"], 1974: ["gazo1", "jpg"], 1979: ["gazo2", "jpg"], 1984: ["gazo3", "jpg"], 1987: ["gazo4", "jpg"] };
const plain = (value) => JSON.parse(JSON.stringify(value));

// image は、画素 (列, 行) → 明るさ。絵の外は黒
const readPixels = (image, { left, top, size }) => Array.from({ length: size * size }, (_, i) => {
  const column = left + i % size, row = top + Math.floor(i / size), value = Math.min(column, row) >= 0 && Math.max(column, row) < 256 ? image(column, row) : 0;
  return [value, value, value, 255];
}).flat();
const white = () => 255, picture = () => 90;
const setUp = (reply, pixels = readPixels) => {
  const asked = [];
  return { asked, photos: KonjakuGsiPhotos.createGsiPhotos({ images: KonjakuGsiPhotos.createGsiPhotoImages(), readImage: async (...args) => { asked.push(args); return reply(...args); }, readPixels: pixels }) };
};
const REPLIES = { ok: createAnswer({ value: picture }), empty: createAnswer({ value: white }), absent: createAnswer({ errorCode: "notFound", evidence: { status: 404 } }), unreachable: createAnswer({ errorCode: "refused", evidence: { status: 403 } }) };
const WHYS = { ok: {}, empty: { reason: "blank" }, absent: { errorCode: "notFound" }, unreachable: { errorCode: "refused", evidence: { status: 403 } } };

const createMemoryPhotos = (states) => ({
  findAt: async (_, eraKey) => {
    const state = states[eraKey], isRead = state === "ok" || state === "empty";
    return createAnswer({ source: "photos", value: state === "ok" ? true : null,
      evidence: isRead ? { tile: `memory/${eraKey}/16/0/0.png`, zoom: 16 } : null, ...WHYS[state] });
  },
});
const createGsi = (states) => setUp((url) => REPLIES[states[Object.keys(LAYERS).find((key) => url.includes(`/${LAYERS[key][0]}/`))]]).photos;

for (const [name, create] of [["国土地理院", createGsi], ["メモリ", createMemoryPhotos]])
  test(`写真の約束（${name}）: 7 年代のどれでも、在る・白紙・無い・読めない を分ける`, async () => {
    for (const eraKey of Object.keys(LAYERS)) for (const state of Object.keys(REPLIES)) {
      const others = Object.fromEntries(Object.keys(LAYERS).map((key) => [key, state === "ok" ? "absent" : "ok"]));
      const found = plain(await create({ ...others, [eraKey]: state }).findAt(POINT, eraKey)), label = `${eraKey} ${state}`, isRead = state === "ok" || state === "empty";
      assert.deepEqual([found.state, found.reason, found.errorCode, found.source, found.basis, found.asOf], [state, WHYS[state].reason ?? null, WHYS[state].errorCode ?? null, "photos", "measured", null], label);
      assert.equal(found.value, state === "ok" ? true : null, label);   // 在る、というだけ。絵の住所は持たない
      assert.deepEqual(found.evidence && Object.keys(found.evidence), isRead ? ["tile", "zoom"] : state === "unreachable" ? ["status"] : null, label);
      assert.doesNotMatch(JSON.stringify(found), /[^\x00-\x7f]/, label);   // 画面の字を持たない
    }
  });

test("国土地理院の写真: 年代ごとの住所。頼むのは 1 枚だけで、途中で止める合図は渡さない", async () => {
  for (const [eraKey, [layer, ext]] of Object.entries(LAYERS)) {
    const { asked, photos } = setUp(() => REPLIES.ok), found = plain(await photos.findAt(POINT, eraKey, { signal: AbortSignal.abort() }));
    const tile = `${HOST}/${layer}/16/58217/25812.${ext}`;
    assert.deepEqual(asked, [[tile, "photos"]]);
    assert.deepEqual([found.value, found.evidence], [true, { tile, zoom: 16 }]);
  }
});

test("絵の口: 年代と、いまの写真の、拡大率と 1 枚の住所。確かめる 1 枚は、同じ口から引いた住所", async () => {
  const images = KonjakuGsiPhotos.createGsiPhotoImages();
  for (const [key, [layer, ext]] of Object.entries({ ...LAYERS, latest: ["seamlessphoto", "jpg"] })) {
    const { zoom, urlAt } = images.of(key);
    assert.equal(zoom, 16, key);
    assert.equal(urlAt(14, 3, 5), `${HOST}/${layer}/14/3/5.${ext}`, key);
  }
  // 渡した口が返す住所を、そのまま頼む
  const asked = [], photos = KonjakuGsiPhotos.createGsiPhotos({ images: { of: (key) => ({ zoom: 12, urlAt: (...at) => `memory/${key}/${at.join("/")}` }) }, readImage: async (url) => { asked.push(url); return REPLIES.ok; }, readPixels });
  const found = plain(await photos.findAt(POINT, "1961"));
  assert.deepEqual([asked, found.evidence], [["memory/1961/12/3638/1613"], { tile: "memory/1961/12/3638/1613", zoom: 12 }]);
});

test("国土地理院の写真: 画素を読めない絵は、白紙とは言わない", async () => {
  const { photos } = setUp(() => REPLIES.empty, () => { throw new Error("壊れた絵"); });
  assert.equal((await photos.findAt(POINT, "1936")).state, "ok");
});

// 16 の拡大率の 1 枚の中の、画素の真ん中に在る点
const pointAt = (column, row) => {
  const x = 58217 + (column + 0.5) / 256, y = 25812 + (row + 0.5) / 256;
  return { lon: x / 2 ** 16 * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** 16))) * 180 / Math.PI };
};
const stateAt = async (image, column, row) => (await setUp(() => createAnswer({ value: image })).photos.findAt(pointAt(column, row), "1936")).state;

test("写真の白紙: 見るのは、選んだ画素のまわり 15×15 だけ", async () => {
  const dotAt = (dotColumn, dotRow) => (column, row) => (column === dotColumn && row === dotRow ? 0 : 255);
  for (const [column, row, state] of [[107, 100, "ok"], [93, 107, "ok"], [100, 93, "ok"], [108, 100, "empty"], [92, 100, "empty"], [100, 108, "empty"], [100, 92, "empty"]])
    assert.equal(await stateAt(dotAt(column, row), 100, 100), state, `${column}, ${row}`);
  // 横と縦を取り違えないこと。真ん中の点だけだと、取り違えても同じ所を見てしまう
  for (const [column, row, state] of [[40, 180, "ok"], [180, 40, "empty"]])
    assert.equal(await stateAt(dotAt(column, row), 40, 180), state, `横 40・縦 180 で ${column}, ${row}`);
});

test("写真の白紙: 左と上の縁は 1 枚の中で見る。右と下の縁は、外の黒が入るので、白紙と言わない", async () => {
  for (const [column, row, state] of [[0, 0, "empty"], [248, 248, "empty"], [249, 100, "ok"], [100, 249, "ok"], [255, 255, "ok"]])
    assert.equal(await stateAt(white, column, row), state, `${column}, ${row}`);
});
