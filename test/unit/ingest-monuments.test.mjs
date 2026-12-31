// 伝承碑のタイルを集める所。外へは出ない。返事は作った物で、碑は配っている束から戻す。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collectMonuments } from "../../scripts/ingest-monuments.mjs";
import { createBundle } from "../../scripts/monument-bundle.mjs";

const FILE = readFileSync(new URL("../../public/data/monument/all.json", import.meta.url), "utf8");
const bundle = JSON.parse(FILE);
const sums = (list) => { let total = 0; return list.map((d) => (total += d) / 1e6); };
const lon = sums(bundle.lon), lat = sums(bundle.lat);
const FEATURES = bundle.id.map((ID, i) => ({ geometry: { coordinates: [lon[i], lat[i]] }, properties: {
  ID, LoreName: bundle.name[i], DisasterName: bundle.disasterName[i], DisasterKind: bundle.disasterKind[i], LoreYear: String(bundle.builtYear[i] ?? "") } }));
const answer = (body) => new Response(typeof body === "string" ? body : JSON.stringify(body));
const TILES = 13 * 13;

// 書いてある所だけ返し、ほかは 404。聞いた順と待った順を控える
async function collect(answers) {
  const log = [];
  const made = await collectMonuments(async (url) => {
    const at = /\/7\/(\d+\/\d+)\.geojson$/.exec(url)[1];
    log.push(at);
    return answers[at] ? answers[at]() : new Response("", { status: 404 });
  }, async () => { log.push("待つ"); });
  return { ...made, log };
}

test("配っている束の碑を 2 枚に分けて返すと、1 バイトも違わない束に戻る", async () => {
  const { monument, tile, dropped } = await collect({
    "107/46": () => answer({ features: FEATURES.slice(1000) }), "119/58": () => answer({ features: FEATURES.slice(0, 1000) }) });
  assert.equal(JSON.stringify(createBundle(bundle.at, monument)), FILE);
  assert.deepEqual([tile, dropped], [{ fetched: 2, empty: TILES - 2, unanswered: [] }, []]);
});

test("番号か位置の無い碑は、入れずに、どのタイルの何かを返す", async () => {
  const [good] = FEATURES;
  const { monument, tile, dropped } = await collect({ "110/50": () => answer({ features: [
    good, { ...good, properties: { LoreName: "番号なし" } }, { properties: { ID: "1", LoreName: "位置なし" }, geometry: null }, { properties: null }] }) });
  assert.deepEqual(monument.map((m) => m.id), [good.properties.ID]);
  assert.deepEqual(dropped, ["110/50 番号なし", "110/50 位置なし", "110/50 名前なし"]);
  assert.deepEqual(tile.unanswered, []);
});

test("碑の並びが無い返事・読めない返事・失敗は、碑が無いと読まず、聞けなかったに入れる", async () => {
  const { tile } = await collect({
    "107/46": () => answer({ message: "混み合っています" }), "107/47": () => answer("<html>"), "107/48": () => answer("null"),
    "107/49": () => new Response("", { status: 503 }), "107/50": () => { throw new Error("切れた"); }, "107/51": () => answer({ features: [] }) });
  assert.deepEqual(tile, { fetched: 1, empty: TILES - 6,
    unanswered: ["107/46 読めない", "107/47 読めない", "107/48 読めない", "107/49 503", "107/50 接続できない"] });
});

test("取れても、無くても、失敗しても、次の 1 枚の前に必ず待つ", async () => {
  const { log } = await collect({ "107/46": () => answer({ features: [] }), "107/48": () => new Response("", { status: 503 }), "107/49": () => { throw new Error("切れた"); } });
  assert.equal(log.length, TILES * 2 - 1);
  assert.ok(log.every((entry, i) => (entry === "待つ") === (i % 2 === 1)));
  assert.equal(new Set(log.filter((entry) => entry !== "待つ")).size, TILES);
});
