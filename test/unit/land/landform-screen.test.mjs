// 地形の答えを、区分名と国土地理院の文で書いた形（toLandformView）。読む所から通して見る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMapBehavior } from "../../../public/map/konjaku-map.js";
import { createLandColors } from "../../../public/pages/top/land-colors.js";
import { landformUnread } from "../../../public/text/answer.js";
import { createFakeOutside, createFakeRoot, createReply, loadScript } from "../lib.mjs";

const readPublic = (file) => readFileSync(new URL(`../../../public/${file}`, import.meta.url), "utf8");
const LANDFORM_JSON = JSON.parse(readPublic("data/landform.json"));
const USED = ["domain/land/landform.js", "domain/answer.js", "infra/outside-reader.js", "infra/land/gsi-landform.js", "application/land/answer-point.js", "text/land-names.js"];
const NATURAL = 10904, ARTIFICIAL = 11004, POINT = { lon: 139.7967, lat: 35.6553 };
const HOST = "https://maps.gsi.go.jp/xyz/experimental_landformclassification";
const WHOLE = { type: "Polygon", coordinates: [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]] };
const face = (code) => ({ status: 200, ok: true, json: async () => ({ features: code ? [{ properties: { code }, geometry: WHOLE }] : [] }) });
const NONE = { status: 404, ok: false }, BROKEN = { status: 500, ok: false };

const landformOf = async ({ detailed = NONE, coarse = NONE, artificial = NONE, table = createReply(LANDFORM_JSON) }) => {
  const fetch = async (url) => (url.includes("classification2") ? artificial : url.includes("/16/") ? detailed : coarse);
  const page = loadScript(USED, { AbortSignal }), { KonjakuGsiLandform, KonjakuAnswerPoint, KonjakuLandNames, KonjakuAnswerType } = page;
  const landforms = KonjakuGsiLandform.createGsiLandform({ readOutside: createFakeOutside(page, { table: async () => table, fetch }) });
  const answer = await KonjakuAnswerPoint.createAnswerLandform({ landforms })(POINT);
  return { ...JSON.parse(JSON.stringify(KonjakuLandNames.toLandformView(answer))), isKept: !KonjakuAnswerType.canRetry(answer) };
};
const openLandforms = (page, fetch) => page.KonjakuGsiLandform.createGsiLandform({ readOutside: createFakeOutside(page, { table: async () => createReply(LANDFORM_JSON), fetch }) });
const textOf = (name) => LANDFORM_JSON.classes[name];

test("詳しい地図の区分と、盛土や埋立: 名も文も国土地理院の字のまま", async () => {
  assert.deepEqual(await landformOf({ detailed: face(NATURAL), artificial: face(ARTIFICIAL) }), {
    state: "ok", value: "旧水部", ...textOf("旧水部"), isCoarse: false, artificialUnread: false,
    artificial: "盛土地･埋立地", artificialWhy: textOf("盛土地･埋立地").why, artificialRisk: textOf("盛土地･埋立地").risk,
    evidence: { tile: `${HOST}1/16/58217/25812.geojson`, code: "10904", detail: "詳細版（z14〜16）",
      artificialTile: `${HOST}2/16/58217/25812.geojson`, artificialCode: "11004" },
    isKept: true,
  });
});

test("広い地図の区分: 粗いことを言う。盛土や埋立が無ければ、何も足さない", async () => {
  assert.deepEqual(await landformOf({ coarse: face(5), artificial: face(null) }), {
    state: "ok", value: "低地", ...textOf("低地"), isCoarse: true, artificialUnread: false,
    evidence: { tile: `${HOST}1/13/7277/3226.geojson`, code: "5", detail: "広域版・地域版（z5〜13）" },
    isKept: true,
  });
});

test("盛土や埋立だけを読めないとき: もとの地形は答え、読めなかったと言い、タブに控えない", async () => {
  const fact = await landformOf({ detailed: face(NATURAL), artificial: BROKEN });
  assert.deepEqual([fact.state, fact.value, fact.artificialUnread, fact.isKept], ["ok", "旧水部", true, false]);
  assert.ok(!("artificial" in fact));
});

test("区分が無い: 地図が在っても無くても、画面の名は同じ「無い」で、どちらも控える", async () => {
  for (const replies of [{ detailed: face(null) }, { coarse: face(null) }, { detailed: face(99999) }, {}])
    assert.deepEqual(await landformOf(replies), { state: "absent", value: null, isKept: true });
});

test("読めない: 表も、タイルも、「無い」と言わず、控えない", async () => {
  for (const replies of [{ table: createReply(null, 503) }, { detailed: BROKEN, coarse: face(5) }])
    assert.deepEqual(await landformOf(replies), { state: "unreachable", value: null, isKept: false });
});

test("36 の区分のどれにも、配っている表の、その区分の成り立ちの文が付く", async () => {
  const seen = new Set();
  for (const [code, name] of Object.entries(LANDFORM_JSON.codes)) {
    if (seen.has(name)) continue;
    seen.add(name);
    const { value, why, risk } = await landformOf({ detailed: face(code) });
    assert.deepEqual({ value, why, risk }, { value: name, ...textOf(name) });
  }
  assert.equal(seen.size, 36);
});

// 200 で届いた返事の中身。1 度目がこの中身、2 度目からは地図が届く。面の並びが空なら、地図は在って、区分が無い
for (const [name, json, says] of [["空の {}", {}, "読めない"], ["字だけ", "メンテナンス中", "読めない"], ["面の並びが空", { features: [] }, "無い"]]) test(`返事の中身: ${name} → ${says}`, async () => {
  const page = loadScript([...USED, "infra/tab-cache.js"], { AbortSignal }), { KonjakuAnswerPoint, KonjakuLandNames, KonjakuTabCache } = page;
  const isUnread = says === "読めない", kept = new Map(), asked = [], storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) };
  const oddReply = { status: 200, ok: true, json: async () => json };

  // 足元の 1 枚。広い地図は無い所
  const open = () => {
    const landforms = openLandforms(page, async (url) => { asked.push(url); return !url.includes("classification1/16/") ? NONE : asked.length === 1 ? oddReply : face(NATURAL); });
    return KonjakuTabCache.createTabCache(() => storage)("landform", KonjakuAnswerPoint.createAnswerLandform({ landforms }));
  };
  const answerLandform = open(), read = async (ask) => { const { state, value } = KonjakuLandNames.toLandformView(await ask(POINT)); return [state, value]; };
  assert.deepEqual(await read(answerLandform), [isUnread ? "unreachable" : "absent", null]);
  assert.equal(kept.size, isUnread ? 0 : 1, "読めない答えだけは、控えに残さない");
  const again = isUnread ? ["ok", "旧水部"] : ["absent", null];
  assert.deepEqual(await read(answerLandform), again, "もう一度調べる");
  assert.deepEqual(await read(open()), again, "画面を開き直す");

  // 地図に塗る 1 枚
  const painted = [], here = { northWest: { lon: POINT.lon - 1e-4, lat: POINT.lat + 1e-4 }, southEast: { lon: POINT.lon + 1e-4, lat: POINT.lat - 1e-4 } };
  await openLandforms(page, async () => oddReply).readWithin(here, "detailed", { onMap: ({ state }) => painted.push(state) });
  assert.deepEqual(painted, [isUnread ? "unreachable" : "ok"], "塗る 1 枚");

  // まわりの 1 枚だけが、この中身。ほかの 8 枚は、足元と同じ区分
  const isEast = (url) => url.includes("/58218/25812."), sent = [];
  const landforms = openLandforms(page, async (url) => { sent.push(url); return isEast(url) && sent.filter(isEast).length === 1 ? oddReply : face(NATURAL); });
  const answerBorder = KonjakuAnswerPoint.createAnswerBorder(landforms), first = await answerBorder(POINT), second = await answerBorder(POINT);
  assert.deepEqual([first.state, first.reason ?? first.errorCode], isUnread ? ["unreachable", "badResponse"] : ["empty", "noBorderWithin"], "境目");
  assert.deepEqual([second.state, second.reason, sent.length], ["empty", "noBorderWithin", isUnread ? 10 : 9], "境目をもう一度調べると、読めなかった 1 枚だけ頼み直す");
});

// 地図の色を、画面の部品と地図の振る舞いをつないで塗る。広い地図は無い所。返りは、塗った面の数と、凡例が言う「読めなかった」
const paintLandform = async (features) => {
  const landforms = openLandforms(loadScript(USED, { AbortSignal }), async (url) => (url.includes("/16/") ? createReply({ features }) : NONE));
  const { root, element } = createFakeRoot();
  let fills = 0, map = null, tellDone = () => {};
  const done = new Promise((resolve) => { tellDone = resolve; }), context = { beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() { fills++; } };
  const mapElement = { addEventListener: (_type, listener) => { mapElement.listener = listener; }, show: (next) => map.show(next) };
  map = createMapBehavior({ draw() {}, tell() {}, measure: () => ({ width: 1, height: 1 }), tellColors: (detail) => { mapElement.listener({ detail }); if (detail.state === "done") tellDone(); },
    canvas: { begin() {}, add() {}, paint: (paint, _area, locate) => paint(context, locate), measureUncolored: () => 0 } });
  const colors = createLandColors(root, { map: mapElement, readLandforms: landforms.readWithin, readLandCovers() {}, readMode: () => ({ paint: "land", hasNearMarks: false }), readHere: () => null, readLimit: () => 3, isUnreadSaid: () => false, placeLegend() {}, onLandCovers() {} });
  map.start(); map.moveTo(POINT); colors.lay("land");
  await done;
  const text = element("#legend").innerHTML;
  return { missing: text.includes(landformUnread(false)) ? "全部" : text.includes(landformUnread(true)) ? "一部" : "", isPainted: colors.isPainted(), seen: colors.names(), fills };
};
const FACE = { properties: { code: NATURAL }, geometry: WHOLE };
for (const [name, features, missing, seen] of [["空のあとに面", [null, FACE], "全部", []], ["面のあとに空", [FACE, null], "全部", []], ["空だけ", [null], "全部", []], ["物でない値", [FACE, 1], "全部", []], ["1 つも無い", [], "", []], ["面だけ", [FACE], "", ["旧水部"]]])
  test(`地図の色: 面の並びが、${name} → ${missing ? "1 面も塗らず、読めなかったに数える" : "読めなかったとは言わない"}`, async () => {
    assert.deepEqual(await paintLandform(features), { missing, isPainted: true, seen, fills: seen.length });
  });
