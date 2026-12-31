// いまの画面と控えが読む形（verify.js の landform）。新しい答えを、区分名と国土地理院の文に戻すところ。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "../lib.mjs";

const readPublic = (file) => readFileSync(new URL(`../../../public/${file}`, import.meta.url), "utf8");
const LANDFORM_JSON = JSON.parse(readPublic("data/landform.json"));
const scriptsOf = (page) => [...readPublic(page).replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script src="\.\/([^"]+)"/g)].map((m) => m[1]);
const USED = ["domain/land/landform-keys.js", "domain/land/display-keys.js", "domain/answer.js", "domain/land/landform-table.js",
  "source/land/gsi-landform.js", "application/land/answer-landform.js"];
const NATURAL = 10904, ARTIFICIAL = 11004, POINT = { lon: 139.7967, lat: 35.6553 };
const HOST = "https://maps.gsi.go.jp/xyz/experimental_landformclassification";
const WHOLE = { type: "Polygon", coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] };
const face = (code) => ({ status: 200, ok: true, json: async () => ({ features: code ? [{ properties: { code }, geometry: WHOLE }] : [] }) });
const NONE = { status: 404, ok: false }, BROKEN = { status: 500, ok: false };

const landformOf = async ({ detailed = NONE, coarse = NONE, artificial = NONE, table = { state: "ok", data: LANDFORM_JSON } }) => {
  const fetch = async (url) => (url.includes("classification2") ? artificial : url.includes("/16/") ? detailed : coarse);
  const { Konjaku, KonjakuLand } = loadScript([...["domain/point.js", "domain/displacement.js", "geo.js", "swale.js"], ...USED, "verify.js", "land.js"],
    { KonjakuStatic: { fetchFile: async () => table, TIMEOUT_MS: 8000 }, fetch, AbortSignal });
  const fact = await Konjaku.landform(POINT);
  return { ...JSON.parse(JSON.stringify(fact)), isKept: KonjakuLand.keepable(fact) };
};
const textOf = (name) => LANDFORM_JSON.classes[name];
const BASE = { key: "landform", label: "地形分類", method: "readVector", caveat: "国土地理院の提供実験（ベクトルタイル）。予告なく止まる可能性がある" };

test("詳しい地図の区分と、盛土や埋立: 名も文も国土地理院の字のまま", async () => {
  assert.deepEqual(await landformOf({ detailed: face(NATURAL), artificial: face(ARTIFICIAL) }), {
    ...BASE, ok: true, state: "ok", value: "旧水部", ...textOf("旧水部"), fine: true, note: null,
    artificial: "盛土地･埋立地", artificialWhy: textOf("盛土地･埋立地").why, artificialRisk: textOf("盛土地･埋立地").risk,
    evidence: { tile: `${HOST}1/16/58217/25812.geojson`, code: "10904", zoom: 16, detail: "詳細版（z14〜16）",
      artificialTile: `${HOST}2/16/58217/25812.geojson`, artificialCode: "11004" },
    isKept: true,
  });
});

test("広い地図の区分: 粗いことを言う。盛土や埋立が無ければ、何も足さない", async () => {
  assert.deepEqual(await landformOf({ coarse: face(5), artificial: face(null) }), {
    ...BASE, ok: true, state: "ok", value: "低地", ...textOf("低地"), fine: false,
    note: "この範囲には詳細版が整備されていないため、広い区分で答えています（より細かい分類は分かっていません）",
    evidence: { tile: `${HOST}1/13/7277/3226.geojson`, code: "5", zoom: 13, detail: "広域版・地域版（z5〜13）" },
    isKept: true,
  });
});

test("盛土や埋立だけを読めないとき: もとの地形は答え、読めなかったと言い、タブに控えない", async () => {
  const fact = await landformOf({ detailed: face(NATURAL), artificial: BROKEN });
  assert.deepEqual([fact.state, fact.value, fact.artificialUnread, fact.unreadLabel, fact.isKept], ["ok", "旧水部", true, "盛土・埋立のデータ", false]);
  assert.ok(!("artificial" in fact));
});

test("区分が無い: 地図は在るのか、地図も無いのかを分けて持ち、どちらも控える", async () => {
  for (const [replies, hasMap] of [[{ detailed: face(null) }, true], [{ coarse: face(null) }, true], [{ detailed: face(99999) }, true], [{}, false]])
    assert.deepEqual(await landformOf(replies), { ...BASE, ok: false, state: "absent", value: null, hasMap, note: "この地点には地形分類のデータが無い", isKept: true });
});

test("読めない: 表か、タイルかで、わけの字を分ける。どちらも控えない", async () => {
  const unread = { ...BASE, ok: false, state: "unreachable", value: null, evidence: {}, caveat: null, isKept: false };
  assert.deepEqual(await landformOf({ table: { state: "unreachable", why: "503" } }), { ...unread, note: "地形分類の対照表を読み込めませんでした" });
  assert.deepEqual(await landformOf({ detailed: BROKEN, coarse: face(5) }),
    { ...unread, note: "地形分類を、うまく読み込めませんでした。この土地が対象かどうかも、まだ分かっていません" });
});

test("地図画面とくわしく画面は、使う部品を verify.js より先に読む", () => {
  for (const page of ["index.html", "deep.html"]) {
    const order = scriptsOf(page);
    assert.deepEqual([...USED, "verify.js"].filter((f) => order.includes(f)).length, USED.length + 1, page);
    for (const file of USED) assert.ok(order.indexOf(file) < order.indexOf("verify.js"), `${page}: ${file}`);
  }
});
