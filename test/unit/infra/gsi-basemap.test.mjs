// 下地の地図を読む口。Range の頼み方、待つ上限、版の確かめ、「無い」と「読めない」の分け方。何を描くかは、ここでは見ない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { map as createArchive, tile } from "../../render/basemap-fake.mjs";
import { createGsiBasemap } from "../../../public/infra/basemap/gsi-basemap.js";

const vectorReader = new Function(`${readFileSync(new URL("../../../public/vendor/vector-tile-reader.js", import.meta.url), "utf8")};return VTRead`)();
const ARCHIVE = "https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/optimal_bvmap-v1.pmtiles", Z = 15, X = 29108, Y = 12899;

const respondFrom = (archive, { headers = { etag: '"a"' }, status = 206 } = {}) => ([from, to]) => new Response(archive.subarray(from, to + 1), { status, headers });
// reply は、([初め, 終わり], 何回目か) → 返事
const open = (reply, options = {}) => {
  const asked = [], limits = [];
  const fetch = async (url, { headers, cache, signal }) => {
    const range = headers.range.match(/^bytes=(\d+)-(\d+)$/).slice(1).map(Number);
    asked.push({ url, range, cache });
    return reply(range, asked.length, signal);
  };
  return { asked, limits, basemap: createGsiBasemap({ vectorReader, fetch, timeoutSignal: (ms) => { limits.push(ms); return new AbortController().signal; }, ...options }) };
};
const summaryOf = ({ state, errorCode }) => [state, errorCode];

test("1 枚の中身を、そのまま返す。どの読みも、控えを使わず、4 秒まで待つ", async () => {
  const { basemap, asked, limits } = open(respondFrom(createArchive()));
  const answer = await basemap.readTile(Z, X, Y);
  assert.equal(answer.state, "ok");
  assert.deepEqual([...answer.value], [...tile.waterAndText]);
  assert.ok(asked.length > 1);
  assert.ok(asked.every(({ url, cache }) => url === ARCHIVE && cache === "no-store"), JSON.stringify(asked));
  const [from, to] = asked.at(-1).range;
  assert.equal(to - from + 1, tile.waterAndText.length);   // 隣のタイルの分まで頼まない
  assert.deepEqual(limits, asked.map(() => 4000));   // 1 回ごとに数え直す。合わせた時間では切らない
});

test("先に目次の頭を読んであれば、タイルを読むときに、もう一度は頼まない", async () => {
  const { basemap, asked } = open(respondFrom(createArchive()));
  basemap.preload();
  assert.equal(asked.length, 1);
  await basemap.readTile(Z, X, Y); await basemap.readTile(Z, X + 1, Y);
  assert.equal(asked.filter(({ range: [from] }) => from === 0).length, 1);
});

test("先読みに失敗しても、例外を外へ出さない", async () => {
  const { basemap } = open(() => { throw new TypeError("cut"); });
  assert.equal(basemap.preload(), undefined);
  assert.deepEqual(summaryOf(await basemap.readTile(Z, X, Y)), ["unreachable", "noConnection"]);
});

test("地図は読めたが、そこに 1 枚が無いときは「無い」。「読めない」にしない", async () => {
  const { basemap } = open(respondFrom(createArchive({ zoom: [13] })));
  assert.deepEqual(summaryOf(await basemap.readTile(Z, X, Y)), ["absent", "notFound"]);
});

const archive = createArchive(), cut = (name) => () => { throw Object.assign(new Error(name), { name }); };
for (const [name, reply, errorCode] of [
  ["つながらない", cut("TypeError"), "noConnection"],
  ["待つ上限まで来ない", cut("TimeoutError"), "timeout"],
  ["本文の途中で切れる", () => ({ status: 206, headers: new Headers({ etag: '"a"' }), arrayBuffer: cut("TypeError") }), "noConnection"],
  ["本文の途中で、待つ上限が来る", () => ({ status: 206, headers: new Headers({ etag: '"a"' }), arrayBuffer: cut("TimeoutError") }), "timeout"],
  ["503", () => new Response("", { status: 503 }), "serverError"],
  ["429", () => new Response("", { status: 429 }), "tooManyRequests"],
  ["403", () => new Response("", { status: 403 }), "refused"],
  ["ファイルそのものが無い（404）", () => new Response("", { status: 404 }), "badResponse"],   // 「無い」と言ってよいのは、目次に無いときだけ
  ["範囲でなく全部が返る（200）", respondFrom(archive, { status: 200 }), "badResponse"],
  ["版が返らない", respondFrom(archive, { headers: {} }), "badResponse"],
  ["地図のファイルでない", respondFrom(Buffer.alloc(1 << 16, "<p>")), "badResponse"],
  ["読むたびに版が替わる", ([from, to], count) => new Response(archive.subarray(from, to + 1), { status: 206, headers: { etag: `"${count}"` } }), "badResponse"],
]) test(`読めない: ${name}`, async () => {
  assert.deepEqual(summaryOf(await open(reply).basemap.readTile(Z, X, Y)), ["unreachable", errorCode]);
});

test("版は、etag が無ければ last-modified で見る", async () => {
  const { basemap } = open(respondFrom(archive, { headers: { "last-modified": "Fri, 01 Jan 2027 00:00:00 GMT" } }));
  assert.equal((await basemap.readTile(Z, X, Y)).state, "ok");
});

test("待つ上限の合図が、頼みに届く", async () => {
  const limit = new AbortController();
  const { basemap } = open((_range, _count, signal) => new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); limit.abort(Object.assign(new Error("late"), { name: "TimeoutError" })); }),
    { timeoutSignal: () => limit.signal });
  assert.deepEqual(summaryOf(await basemap.readTile(Z, X, Y)), ["unreachable", "timeout"]);
});

// 前の目次の場所には、新しいファイルでは別の所の絵が在る
test("途中でファイルが差し替われば、目次から読み直し、新しい中身だけを返す", async () => {
  const filler = Buffer.concat([tile.green, Buffer.alloc(tile.waterAndText.length - tile.green.length)]), next = createArchive({ before: filler });
  let isReplaced = false;
  const { basemap, asked } = open((range) => (isReplaced ? respondFrom(next, { headers: { etag: '"b"' } }) : respondFrom(archive))(range));
  await basemap.readTile(Z, X, Y); isReplaced = true;
  const answer = await basemap.readTile(Z, X + 1, Y);
  assert.deepEqual([...answer.value], [...tile.waterAndText]);
  assert.equal(asked.filter(({ range: [from] }) => from === 0).length, 2);
});

test("読む部品が届いていなければ、どこも「読めない」。1 つも頼まない", async () => {
  const { basemap, asked } = open(respondFrom(archive), { vectorReader: undefined });
  basemap.preload();
  assert.equal((await basemap.readTile(Z, X, Y)).state, "unreachable");
  assert.deepEqual(asked, []);
});

test("部品を渡さなければ、先に読み込んである物を使う", async () => {
  globalThis.VTRead = vectorReader;
  try {
    assert.equal((await createGsiBasemap({ fetch: async (_url, { headers }) => respondFrom(archive)(headers.range.match(/\d+/g).map(Number)) }).readTile(Z, X, Y)).state, "ok");
  } finally { delete globalThis.VTRead; }
});

test("画像の地図の住所", () => {
  assert.equal(open(() => {}).basemap.urlAt(16, 58216, 25799), "https://cyberjapandata.gsi.go.jp/xyz/pale/16/58216/25799.png");
});
