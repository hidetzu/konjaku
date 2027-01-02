// 見出しの字（public/text/）。画面に出す字は、ここに手で書いて持つ。字の表から作り直さない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGEND } from "../../../public/domain/land/land-cover.js";
import { createHeadlineAnswers, loadScript } from "../lib.mjs";

const loaded = loadScript(["domain/land/landform.js", "domain/answer.js", "domain/land/land-cover.js", "text/ja.js", "text/format-message.js", "text/headline.js"]);
const { KonjakuJa, KonjakuFormatMessage, KonjakuHeadline, KonjakuLandform, KonjakuLandNames, KonjakuAnswerType: { createAnswer } } = loaded, toHeadlineAnswers = createHeadlineAnswers(loaded);
const { formatMessage, formatSentences, findHeadlineStyle } = KonjakuFormatMessage;
const { toHeadlineMessage, toLabelMessage, toSecondMessage, toNoteMessages, composeHeadline } = KonjakuHeadline;

// 今昔キー、国土地理院の区分名、今昔の説明
const LANDFORMS = [
  ["mountainSlope", "山地斜面等", "尾根や谷がつくる、傾斜の急な土地"],
  ["escarpment", "崖･段丘崖", "山地や台地の縁の、極めて急な斜面"],
  ["landslide", "地すべり地形", "斜面が重力で滑り動いてできた土地"],
  ["terrace", "台地･段丘", "周囲より階段状に高い、平らな土地"],
  ["footslopeDeposit", "山麓堆積地形", "山のふもとに土砂がたまってできた土地"],
  ["alluvialFan", "扇状地", "谷の出口に土砂が扇状に広がった土地"],
  ["naturalLevee", "自然堤防", "川沿いに土砂がたまり少し高い土地"],
  ["raisedBedRiver", "天井川等", "周りの土地より高い位置を流れる川"],
  ["sandBarAndDune", "砂州・砂丘", "波や風が運んだ砂がたまった高まり"],
  ["shallowDepression", "凹地・浅い谷", "まわりよりわずかに低い、くぼんだ土地"],
  ["floodAndCoastalPlain", "氾濫平野・海岸平野", "川や海が運んだ土砂でできた低い平地"],
  ["backswamp", "後背低地･湿地", "周囲よりわずかに低い、泥の土地"],
  ["formerRiverChannel", "旧河道", "かつて川が流れていた、低い土地"],
  ["scourHole", "落堀", "洪水の水が地面をえぐってできたくぼ地"],
  ["riverbedAndBeach", "河川敷･浜", "川原や浜辺、岩礁にあたる土地"],
  ["waterBody", "水部", "海や川、湖などの水面にあたる場所"],
  ["formerWater", "旧水部", "かつて水面で、その後陸地にされた土地"],
  ["cutLand", "切土地", "斜面を切り取って造成した土地"],
  ["leveledFarmland", "農耕平坦化地", "山などを切り開いて整地した農地"],
  ["polder", "干拓地", "水面を堤防で仕切り、水を抜いた土地"],
  ["filledLand", "盛土地･埋立地", "土を盛ったり、埋め立てたりした土地"],
  ["underConstruction", "改変工事中", "資料をつくった時点で工事中だった土地"],
  ["mountain", "山地", "起伏の大きい尾根と谷からなる地形"],
  ["residualHill", "残丘状地形", "周りから孤立して突き出た岩の高まり"],
  ["karst", "カルスト地形", "雨水が石灰岩を溶かしてできた地形"],
  ["lowReliefHill", "丘陵・小起伏地", "起伏の小さい尾根と谷からなる地形"],
  ["distinctVolcanicLandform", "火山地形（明瞭）", "火山がつくった、比較的新しい急斜面"],
  ["indistinctVolcanicLandform", "火山地形（やや不明瞭）", "侵食で削られた、比較的古い火山の斜面"],
  ["volcanicHill", "火山性丘陵", "火山の土砂が侵食されてできた地形"],
  ["volcanicFootslope", "火山麓地形", "火山の土砂がつくる、緩やかな斜面"],
  ["coarseMapTerrace", "台地・段丘", "隆起して、まわりより高くなった平地"],
  ["lowland", "低地", "水の流れがつくった、平らな低い土地"],
  ["sandDune", "砂丘", "風が運んだ砂が小高く積もった地形"],
  ["lake", "湖", "自然のはたらきでできた湖"],
  ["mountainAndHill", "山地・丘陵", "尾根と谷が続く地形"],
  ["volcanicLandform", "火山地形", "火山の噴出物や土砂でできた地形"],
];
const NAMES_PAST = ["formerRiverChannel", "formerWater", "polder"];
const CANNOT_CUT = ["polder", "underConstruction", "landslide", "raisedBedRiver", "shallowDepression"];
const LAND_COVERS = [
  ["sandAndGravel", "ここは 砂礫地 でした"],
  ["muddyGround", "ここは 泥地 でした"],
  ["peatland", "ここは 泥炭地 でした"],
  ["wetland", "ここは 湿地 でした"],
  ["tidalFlatAndBeach", "ここは 干潟・砂浜 でした"],
  ["openWater", "ここは 河川・湖沼・海面 でした"],
  ["paddy", "ここは 田 でした"],
  ["deepPaddy", "ここは 深田 でした"],
  ["saltField", "ここは 塩田 でした"],
  ["grassland", "ここは 草地 でした"],
  ["uncultivatedLand", "ここは 荒地 でした"],
  ["reedBed", "ここは ヨシ でした"],
  ["thatchGrass", "ここは 茅 でした"],
];
const OTHERS = {
  "legend.current": "{name}（ここ）", "legend.merged": "{name}など", "legend.names": "{names}、{name}", "legend.moreColors": "ほか {count} 色を見る", "legend.showAll": "すべて見る", "savedPlaces.link": "保存した場所", "savedPlaces.linkWithCount": "保存した場所 {count} 件",
  "label.landCover": "明治期の地図",
  "label.landform": "いまの地形",
  "gap.noLandform": "この場所の地形は、まだ分類できていません",
  "gap.landformUnread": "地形分類を、うまく読み込めませんでした",
  "gap.bothUnread": "昔の土地のデータを、うまく読み込めませんでした",
  "gap.absent": "このあたりは、明治期の地図の範囲の外です",
  "gap.noClass": "明治期の地図では、この場所に色が付いていません",
  "gap.unread": "明治期の地図を、うまく読み込めませんでした",
  "gap.unknownColor": "明治期の地図からは、この場所の区分を読み取れませんでした",
  "gap.line.levee": "明治期の地図では、この場所に堤防が描かれています",
  "gap.coarse": "このあたりは、まだおおまかな区分しかありません",
  "gap.coarseAfterNote": "いまの地形は、まだおおまかな区分しかありません",
};
// 外から取れなかったときの字
const ERRORS = {
  "error.absent.landform": "この場所の地形は、まだ分類できていません",
  "error.absent.landCover": "このあたりは、明治期の地図の範囲の外です",
  "error.absent.photos": "この場所には、昔の空中写真が残っていません",
  "error.absent.elevation": "この場所の標高は、記録されていません",
  "error.absent.soil": "このデータは、この場所の地盤を含んでいません",
  "error.absent.forecast": "このデータは、この場所の揺れの見込みを含んでいません",
  "error.unread.landform": "地形分類を、うまく読み込めませんでした",
  "error.unread.landCover": "明治期の地図を、うまく読み込めませんでした",
  "error.unread.photos": "昔の空中写真を、うまく読み込めませんでした",
  "error.unread.elevation": "標高を、うまく読み込めませんでした",
  "error.unread.addressSearch": "住所を、うまく調べられませんでした",
  "error.unread.monuments": "災害の碑を、うまく読み込めませんでした",
  "error.unread.walks": "散歩道を、うまく読み込めませんでした",
  "error.unread.border": "土地の境目を、うまく読み込めませんでした",
  "error.unread.soil": "地盤のデータを、うまく読み込めませんでした",
  "error.unread.forecast": "揺れの見込みのデータを、うまく読み込めませんでした",
  "error.unread.pastLand": "昔の土地のデータを、うまく読み込めませんでした",
  "error.partial.landform": "地形分類の一部を、うまく読み込めませんでした",
  "error.partial.landCover": "明治期の地図の一部を、うまく読み込めませんでした",
  "error.hint.wait": "少し待って、もう一度お試しください",
  "error.hint.offline": "電波の届く所で、もう一度お試しください",
  "retry.button": "もう一度調べる",
  "retry.waiting": "もう一度調べています",
  "retry.done": "読み込めました",
  "retry.oneLeft": "「{name}」を、うまく読み込めませんでした。その節から、もう一度調べられます",
  "retry.someLeft": "まだ読み込めないものがあります",
};
const LAND_CHANGES = {
  "landChange.up": "{side}へ {distance}m ほどで、地面が高くなります",
  "landChange.down": "{side}へ {distance}m ほどで、地面が低くなります",
  "landChange.fromHere": "ここから{side}へ、地面が高くなっています",
  "landProfile.flat": "{line} {length}km は、ほぼ平らです",
  "landProfile.height": "{height}m",
  "landProfile.here": "ここ",
  "landProfile.place": "{side} {distance}m",
  "landProfile.up": "高くなる",
  "landProfile.down": "低くなる",
  "landProfile.absent": "標高が無い",
  "landProfile.unread": "標高を読めない",
  "landProfile.reading.line": "ここを通る、{start}から{end}への {length}m の高さ",
  "landProfile.reading.end": "{side}の端は {height}m",
  "landProfile.reading.here": "ここは {height}m",
  "landProfile.reading.absent": "{from} から {to} までは、標高がありません",
  "landProfile.reading.unread": "{from} から {to} までは、標高を読み込めませんでした",
  "landProfile.reading.moreGaps": "ほかに {count} か所で、線が切れています",
  "landProfile.outside": "細かい標高のデータが無い場所です",
  "landProfile.eastWest": "東西",
  "landProfile.northSouth": "南北",
  "landProfile.note.line": "ここを通る{line}の線の高さです。高さは強調しています",
  "landProfile.note.sea": "青い点線は、0m（海面の高さ）です",
  "landProfile.note.here": "「ここ」は {height}m。この 1 点だけの値です",
  "landProfile.note.hereFrom": "「ここ」の標高は {height}m（{source}）。この 1 点だけの値です",
  "landProfile.note.unknown": "地面の高さが大きく変わる所が在るかは、分かりません",
};
const SECTION_LEADS = {
  "past.waterSurface": "水面だった所の、明治期から今まで",
  "past.named": "{name} だった所の、明治期から今まで",
  "past.photos": "空中写真で見る、昔から今まで",
  "past.changes": "移り変わり",
  "past.names": "いまの地名を重ねる",
  "past.namesUnread": "いまの地名を、読み込めませんでした",
  "past.around": "明治期の、まわりのようす",
  "past.note.strip": "押すと、大きい枠に出ます。並びの絵は、どれも同じ場所、同じ広さです。",
  "past.note.pair": "2 枚とも、同じ場所、同じ広さです。",
  "area.sameAsHere.waterSurface": "まわり{size} も、{percent}% が水面でした",
  "area.sameAsHere.named": "まわり{size} も、{percent}% が {name} でした",
  "area.different.waterSurface": "まわり{size} は、{percent}% が水面でした",
  "area.different.named": "まわり{size} は、{percent}% が {name} でした",
  "area.sameAsHere.waterSurface.coloredOnly": "まわり{size} も、色の付いた所では、{percent}% が水面でした",
  "area.sameAsHere.named.coloredOnly": "まわり{size} も、色の付いた所では、{percent}% が {name} でした",
  "area.different.waterSurface.coloredOnly": "まわり{size} は、色の付いた所では、{percent}% が水面でした",
  "area.different.named.coloredOnly": "まわり{size} は、色の付いた所では、{percent}% が {name} でした",
  "monument.nearest": "いちばん近い碑は、{direction}へ {distance} の「{name}」",
  "monument.nearestHere": "いちばん近い碑は、すぐそばの「{name}」",
  "border.between": "{place} に、「{from}」と「{to}」の境目があります。",
  "border.betweenHere": "すぐそばに、「{from}」と「{to}」の境目があります。",
  "street.link": "Google ストリートビューで、ここを見る ↗",
  "street.note": "押すと、この場所が Google に送られます。近くに写真が無い場所もあります。",
  "error.unread.town": "街の建物を、うまく読み込めませんでした",
  "error.partial.town": "街の建物の一部を、うまく読み込めませんでした",
  "town.headingWater": "いまの街の足元に、明治期の水面",
  "town.heading": "いまの街を、立体で",
  "town.open": "街を立体で見る",
  "town.onPc": "パソコンなら、街を立体で見られます",
  "town.reading": "街を読んでいます",
  "town.unable": "この端末では、立体を出せません。下の一覧は、そのまま見られます。",
  "town.label": "いまの街を、ななめ上から見た立体の絵",
  "town.here": "ここ",
  "town.water": "明治期の水面",
  "town.left": "左へ回す",
  "town.right": "右へ回す",
  "town.near": "近づく",
  "town.far": "離れる",
  "town.reset": "はじめの向き",
  "town.gap": "街が切れている先は、建物のデータがありません。",
  "town.note": "建物は、いまの形です。昔の建物ではありません。明治期の水面の位置には、ずれが在ります。",
  "town.noteBuildings": "建物は、いまの形です。昔の建物ではありません。",
  "jump.past.landCover": "明治期から今までの移り変わり",
  "jump.past.photos": "昔から今までの移り変わり",
  "jump.past.other": "明治期の地図と、空中写真",
  "jump.land": "高さと、成り立ち",
  "jump.near.monument": "いちばん近い碑、{place}",
  "jump.near.other": "碑と、土地の境目",
};
const EXPECTED = {
  ...OTHERS,
  ...ERRORS,
  ...LAND_CHANGES,
  ...SECTION_LEADS,
  ...Object.fromEntries(LAND_COVERS.map(([key, text]) => [`headline.landCover.${key}`, text])),
  ...Object.fromEntries(LANDFORMS.flatMap(([key, , gloss]) => [
    [`headline.landform.${key}`, `ここは、${gloss}`],
    ...(NAMES_PAST.includes(key) ? [] : [[`headlineWithName.landform.${key}`, `ここは {name}（${gloss}）`]]),
    [`second.landform.${key}`, `いまの地形は、${gloss}`],
    [`secondWithName.landform.${key}`, `いまの地形は {name}（${gloss}）`],
  ])),
};

test("字の表: 272 のキーに過不足が無く、どの字も決まったとおり", () => {
  assert.equal(Object.keys(EXPECTED).length, 272);
  assert.deepEqual({ ...KonjakuJa.MESSAGES }, EXPECTED);
});

// ---- 選んだ見出し → 字 ----

const { findLandDisplay } = KonjakuLandform, LINES = ["levee"];
const nameByKey = new Map(LANDFORMS.map(([key, name]) => [key, name])), findName = (key) => nameByKey.get(key);
const landform = (key) => ({ key, displayKey: key }), landCover = (key) => ({ key, displayKey: key, isLine: LINES.includes(key) });
const write = (headline, options) => {
  const texts = [toLabelMessage(headline), toHeadlineMessage(headline, options), toSecondMessage(headline, options)].map((m) => m && formatMessage(m, "ja"));
  return [...texts, formatSentences(toNoteMessages(headline), "ja")];
};

test("どの今昔キーにも、字が在る", () => {
  for (const displayKey of new Set([...KonjakuLandform.LANDFORMS.map((row) => row.displayKey ?? row.key), ...LEGEND.map(({ displayKey }) => displayKey)])) {
    if (LINES.includes(displayKey)) assert.ok(EXPECTED[`gap.line.${displayKey}`]);
    else if (!findLandDisplay(displayKey)) assert.ok(EXPECTED[`headline.landCover.${displayKey}`], displayKey);
    else for (const role of ["headline", "second", "secondWithName", ...(findLandDisplay(displayKey).namesPast ? [] : ["headlineWithName"])])
      assert.ok(EXPECTED[`${role}.landform.${displayKey}`], `${role} ${displayKey}`);
  }
});

test("いまの地形の見出し: 36 種。名を添える画面でも、昔の姿を名指す 3 つには添えない", () => {
  for (const [key, name, gloss] of LANDFORMS) {
    const headline = { from: "landform", value: landform(key), other: null, gaps: ["absent"] }, note = OTHERS["gap.absent"];
    assert.deepEqual(write(headline), ["いまの地形", `ここは、${gloss}`, null, note]);
    assert.deepEqual(write(headline, { findName }), ["いまの地形", NAMES_PAST.includes(key) ? `ここは、${gloss}` : `ここは ${name}（${gloss}）`, null, note]);
  }
});

test("明治期の見出し: 13 種。2 行目に、いまの地形の 36 種", () => {
  for (const [key, text] of LAND_COVERS)
    assert.deepEqual(write({ from: "landCover", value: landCover(key), other: null, gaps: ["noLandform"] }, { findName }), ["明治期の地図", text, null, OTHERS["gap.noLandform"]]);
  for (const [key, name, gloss] of LANDFORMS) {
    const headline = { from: "landCover", value: landCover("paddy"), other: landform(key), gaps: [] };
    assert.deepEqual(write(headline), ["明治期の地図", "ここは 田 でした", `いまの地形は、${gloss}`, ""]);
    assert.deepEqual(write(headline, { findName }), ["明治期の地図", "ここは 田 でした", `いまの地形は ${name}（${gloss}）`, ""]);
  }
});

test("見出しの下の断り: 広い地図のことは、ほかの断りの後ろに並ぶときだけ主語を替える", () => {
  const notesOf = (other, ...gaps) => formatSentences(toNoteMessages({ from: "landform", value: landform("lake"), other, gaps }), "ja");
  assert.equal(notesOf(null), "");
  assert.equal(notesOf(null, "coarse"), "このあたりは、まだおおまかな区分しかありません");
  assert.equal(notesOf(null, "absent", "coarse"), "このあたりは、明治期の地図の範囲の外です。いまの地形は、まだおおまかな区分しかありません");
  assert.equal(notesOf(landCover("levee"), "line", "coarse"), "明治期の地図では、この場所に堤防が描かれています。いまの地形は、まだおおまかな区分しかありません");
});

test("堤防が描かれている所: 見出しはいまの地形。堤防は下で言い、2 行目は出さない", () => {
  assert.deepEqual(write({ from: "landform", value: landform("lake"), other: landCover("levee"), gaps: ["line"] }),
    ["いまの地形", "ここは、自然のはたらきでできた湖", null, "明治期の地図では、この場所に堤防が描かれています"]);
});

test("どちらの資料からも言えないとき: 先頭のわけが見出しになり、残りを下で言う。資料の名は出さない", () => {
  const writeGaps = (...gaps) => write({ from: null, value: null, other: null, gaps }, { findName });
  assert.deepEqual(writeGaps("noLandform", "unread"), [null, OTHERS["gap.noLandform"], null, OTHERS["gap.unread"]]);
  for (const gap of ["noLandform", "landformUnread", "bothUnread"]) assert.deepEqual(writeGaps(gap), [null, OTHERS[`gap.${gap}`], null, ""]);
});

test("見出しの置き方: 「でした」の途中で折らず、わけと、切ると意味が変わる 5 つの地形は切らない", () => {
  let ending = 0, whole = 0;
  for (const [key, text] of Object.entries(EXPECTED).filter(([key]) => /^(headline|headlineWithName|gap)\./.test(key))) {
    const style = { ...findHeadlineStyle({ key, values: text.includes("{name}") ? { name: "名" } : {} }, "ja") };
    const canCut = !key.startsWith("gap.") && !CANNOT_CUT.some((k) => key.endsWith(`.landform.${k}`));
    assert.deepEqual(style, { ending: text.endsWith("でした") ? "でした" : "", canCut }, key);
    if (style.ending) ending++; if (!canCut) whole++;
  }
  assert.deepEqual([ending, whole], [17, 19]);
});

test("作り物の表: 説明は今昔キー、国土地理院の名は資料キーから引く", () => {
  const lake = { key: "lake", displayKey: "waterBody" }, asHead = { from: "landform", value: lake, other: null, gaps: ["absent"] };
  const asSecond = { from: "landCover", value: landCover("paddy"), other: lake, gaps: [] };
  assert.deepEqual([write(asHead)[1], write(asHead, { findName })[1]], ["ここは、海や川、湖などの水面にあたる場所", "ここは 湖（海や川、湖などの水面にあたる場所）"]);
  assert.deepEqual([write(asSecond)[2], write(asSecond, { findName })[2]], ["いまの地形は、海や川、湖などの水面にあたる場所", "いまの地形は 湖（海や川、湖などの水面にあたる場所）"]);
});

test("穴の空いた字を出さない: 知らない言語・キー、足りない値、余った値は例外", () => {
  const key = "headlineWithName.landform.lake";
  assert.equal(formatMessage({ key, values: { name: "湖" } }, "ja"), "ここは 湖（自然のはたらきでできた湖）");
  for (const message of [{ key }, { key, values: { name: "" } }, { key, values: { name: "湖", extra: "x" } }, { key: "gap.absent", values: { name: "湖" } }])
    assert.throws(() => formatMessage(message, "ja"), { name: "TypeError" }, JSON.stringify(message));
  for (const unknown of ["gap.none", "toString"]) assert.throws(() => formatMessage({ key: unknown }, "ja"), { name: "RangeError" });
  for (const code of ["en", undefined]) assert.throws(() => formatMessage({ key: "gap.absent" }, code), { name: "RangeError" });
});

// ---- 画面へ渡す形 ----

const compose = (given, options) => ({ ...composeHeadline(toHeadlineAnswers(given), options) });
const RICE = { kind: "area", value: "田" }, LEVEE = { kind: "structure", value: "堤防" };

test("画面へ渡す形: 明治期の見出し。名を添える画面では、2 行目の区分名も、字に出した名に入る", () => {
  const common = { label: "明治期の地図", head: "ここは 田 でした", ending: "でした", canTruncate: true, note: "", failed: false };
  const named = compose({ landform: "湖", meiji: RICE }, { shouldIncludeClassName: true }), plain = compose({ landform: "湖", meiji: RICE });
  assert.deepEqual({ ...named, shownNames: [...named.shownNames] }, { ...common, sub: "いまの地形は 湖（自然のはたらきでできた湖）", shownNames: ["田", "湖"] });
  assert.deepEqual({ ...plain, shownNames: [...plain.shownNames] }, { ...common, sub: "いまの地形は、自然のはたらきでできた湖", shownNames: ["田"] });
});

test("画面へ渡す形: 地形の見出し。区分名を字に出さないときは、出した名に入れない", () => {
  const namesOf = (landform, options) => [...compose({ landform, meiji: LEVEE }, options).shownNames];
  assert.deepEqual([namesOf("湖", { shouldIncludeClassName: true }), namesOf("湖"), namesOf("旧水部", { shouldIncludeClassName: true })], [["湖"], [], []]);
  const { label, head, note, canTruncate, ending } = compose({ landform: "干拓地", isCoarseClass: true, meiji: LEVEE });
  assert.deepEqual([label, head, canTruncate, ending], ["いまの地形", "ここは、水面を堤防で仕切り、水を抜いた土地", false, ""]);
  assert.equal(note, "明治期の地図では、この場所に堤防が描かれています。いまの地形は、まだおおまかな区分しかありません");
});

test("明治期を言えないわけは、答えの形から、それぞれ別の断りと、別の名になる。読み取れないことを、無いとも、届かなかったとも言わない", () => {
  const landform = toHeadlineAnswers({ landform: "湖" }).landform;
  for (const [given, gap, reason] of [[{ reason: "noClass" }, "noClass", "noClass"], [{ errorCode: "notFound" }, "absent", "absent"],
    [{ errorCode: "serverError" }, "unread", "unreachable"], [{ errorCode: "noConnection" }, "unread", "unreachable"], [{ reason: "unknownColor" }, "unknownColor", "unmatched"]]) {
    const landCover = createAnswer(given);
    assert.equal(composeHeadline({ landform, landCover }).note, OTHERS[`gap.${gap}`], reason);
    assert.deepEqual({ ...KonjakuLandNames.toLandCoverView(landCover) }, { kind: "none", reason });
  }
});

test("明治期を言えないわけの断りは、いまの地形がどの区分でも同じ。昔の姿を名指す区分でも変えない", () => {
  assert.ok(NAMES_PAST.every((past) => LANDFORMS.some(([key]) => key === past)));
  for (const [, name] of LANDFORMS) for (const [given, gap] of [[{ reason: "noClass" }, "noClass"], [{ errorCode: "notFound" }, "absent"], [{ errorCode: "serverError" }, "unread"], [{ reason: "unknownColor" }, "unknownColor"]])
    assert.equal(composeHeadline({ landform: toHeadlineAnswers({ landform: name }).landform, landCover: createAnswer(given) }).note, OTHERS[`gap.${gap}`], `${name}・${gap}`);
});

test("「明治期」と「成り立ち」の見かたが直に使う字も、字の表と同じ。切ってよいかも、見出しと同じ", () => {
  const { meijiNone, SOURCE, COARSE_NOTE, landLines } = loaded.KonjakuAnswer;
  for (const [reason, gap] of [["absent", "absent"], ["noClass", "noClass"], ["unreachable", "unread"], ["unmatched", "unknownColor"]]) assert.equal(meijiNone(reason, SOURCE.meiji), OTHERS[`gap.${gap}`]);
  assert.equal(COARSE_NOTE, OTHERS["gap.coarse"]);
  for (const [key, name] of LANDFORMS) assert.equal(landLines({ landform: name }).canTruncate, !CANNOT_CUT.includes(key), name);
  assert.equal(landLines({ landform: "知らない区分" }).canTruncate, false);
});

test("明治期の区分は、面なら area、線なら structure。名は表のまま", () => {
  const kinds = LEGEND.map((landCover) => KonjakuLandNames.toLandCoverView(createAnswer({ value: landCover })));
  assert.equal(kinds.length, 14);
  assert.deepEqual(kinds.filter(({ kind }) => kind !== "area").map((view) => ({ ...view })), [{ kind: "structure", value: "堤防" }]);
  assert.ok(kinds.every(({ value }) => value));
});

// ---- 地図画面の板に出す字。何を出すかは、決まった物を渡す ----
const VIEW = { origin: "map", lead: { kind: "loading" }, border: null, story: null, sources: { landform: null, landCover: null, photoHistory: null }, here: null, failures: [], voiceKey: null };
const placeText = (more) => KonjakuHeadline.toPlaceText({ ...VIEW, ...more });
const plain = (value) => JSON.parse(JSON.stringify(value));   // 器の中の並びは、外の並びと型が違う
const leadText = (lead) => { const { label, title, text, note } = placeText({ lead }); return plain([label, title, text, note]); };
const landformOf = (name, more = {}) => createAnswer({ value: { natural: KonjakuLandform.findLandform(name), artificial: null, isCoarse: false, ...more } });
const landCoverOf = (name) => toHeadlineAnswers({ meiji: { kind: "area", value: name } }).landCover;
const historyOf = (...answers) => ({ eras: ["1936", "1945", "1961", "1974", "1979", "1984", "1987"].map((key, i) => ({ key, answer: createAnswer(answers[i % answers.length]) })) });
const UNREAD = createAnswer({ errorCode: "serverError" }), NO_CLASS = createAnswer({ reason: "noClass" }), ABSENT = createAnswer({ errorCode: "notFound" });

test("板の字: まだのときは、調べていることと、名乗りだけ", () => {
  assert.deepEqual(plain(placeText({ origin: "here" })), { origin: "いまいる場所", label: "", title: ["この場所を調べています"], text: "", note: "", canTruncate: false, isHeadUnread: false,
    detail: "", story: [], sources: { landform: null, landCover: null, photo: null }, here: null, retry: "", voice: "" });
});

test("板の字: 見出しは、出す物ごと。「でした」は、折り返さない区切りに分ける", () => {
  const headline = loaded.KonjakuSelectHeadline.selectHeadline(landformOf("湖"), landCoverOf("田"));
  assert.deepEqual(leadText({ kind: "headline", headline }), ["明治期の地図", ["ここは 田 ", "でした"], "いまの地形は 湖（自然のはたらきでできた湖）", ""]);
  assert.deepEqual(leadText({ kind: "landform", answer: NO_CLASS })[1], ["この場所の地形は、まだ分類できていません"]);
  assert.deepEqual(leadText({ kind: "landform", answer: UNREAD })[1], ["地形分類を、うまく読み込めません", "でした"]);
  assert.deepEqual(leadText({ kind: "landCover", answer: ABSENT, nearestWater: null })[1], ["このあたりは、明治期の地図の範囲の外です"]);
  assert.deepEqual(leadText({ kind: "photo", eraKey: "1945" })[2], "米軍撮影");
  assert.match(leadText({ kind: "photo", eraKey: "1945" })[1][0], /1945–50/);
  assert.deepEqual(leadText({ kind: "photoUnread" })[1], ["昔の空中写真を、うまく読み込めません", "でした"]);
  assert.deepEqual(leadText({ kind: "photoAbsent" })[1], ["この場所には、昔の空中写真が残っていません"]);
  assert.deepEqual(leadText({ kind: "nearby", text: "字" }), ["", ["字"], "", ""]);
  assert.deepEqual([NO_CLASS, UNREAD].map((answer) => placeText({ lead: { kind: "landform", answer } }).isHeadUnread), [false, true]);
});

test("板の字: 「成り立ち」と「明治期」の見出しは、どの資料の答えかを名乗る。答えられないときは、名を付けない", () => {
  const labelOf = (kind, answer) => leadText({ kind, answer, nearestWater: null })[0];
  assert.deepEqual([labelOf("landform", landformOf("湖")), labelOf("landCover", landCoverOf("田"))], ["いまの地形", "明治期の地図"]);
  for (const answer of [NO_CLASS, ABSENT, UNREAD]) assert.deepEqual([labelOf("landform", answer), labelOf("landCover", answer)], ["", ""]);
});

test("板の字: 近くの水面は、色が無いときの明治期の見出しに添える", () => {
  const [, title, text, note] = leadText({ kind: "landCover", answer: NO_CLASS, nearestWater: { direction: "E", distance: 300 } });
  assert.match([...title, text, note].join(), /東.*300m/);
});

test("板の字: 境目の 1 行。境目が無ければ空", () => {
  const border = { displacement: { direction: "N", distance: 120 }, to: KonjakuLandform.findLandform("湖") };
  assert.match(placeText({ border }).detail, /^北.*120m.*に、湖との境目があります$/);
  assert.match(placeText({ border: { ...border, displacement: { direction: null, distance: 3 } } }).detail, /^すぐそばに、湖との境目があります$/);
});

test("板の字: 表は、取得先ごとに 1 行。言えない物は、わけを言う", () => {
  const rows = (landCover) => plain(placeText({ sources: { landform: landformOf("湖"), landCover, photoHistory: null } }).sources);
  assert.deepEqual(rows(landCoverOf("田")), { landform: { name: "湖", text: "（国土地理院）", isMissing: false }, landCover: { name: "田", text: "（この答えの出どころ）", isMissing: false }, photo: null });
  assert.deepEqual(rows(landCoverOf("堤防")).landCover, { name: "", text: "この地図では、この場所に堤防が描かれています", isMissing: false });
  assert.deepEqual([NO_CLASS, ABSENT, UNREAD].map((answer) => rows(answer).landCover), ["この地図では、この場所に色が付いていません", "このあたりは、この地図の範囲の外です", "この地図を、うまく読み込めませんでした"].map((text) => ({ name: "", text, isMissing: true })));
});

test("板の字: 明治期を読めなかったことは、表の行と、答えの限界で言う。見出しと 2 行目には混ぜない", () => {
  const headline = loaded.KonjakuSelectHeadline.selectHeadline(landformOf("湖"), UNREAD), { title, text, note, sources } = placeText({ lead: { kind: "headline", headline }, sources: { landform: landformOf("湖"), landCover: UNREAD, photoHistory: null } });
  assert.doesNotMatch([...title, text].join(), /明治期/);
  assert.match(note, /明治期の地図を、うまく読み込めませんでした/);
  assert.equal(sources.landCover.text, "この地図を、うまく読み込めませんでした");
});

test("板の字: 「いまの地形」の行は、区分が無いときと読めないときを言い分ける。まだ届いていなければ、行は無い", () => {
  const row = (landform) => plain(placeText({ sources: { ...VIEW.sources, landform } }).sources.landform);
  for (const answer of [NO_CLASS, createAnswer({ reason: "unknownCode" }), ABSENT]) assert.deepEqual(row(answer), { name: "", text: "まだ分類できていません", isMissing: true });
  assert.deepEqual(row(UNREAD), { name: "", text: "読めませんでした", isMissing: true });
  assert.equal(row(null), null);
});

test("板の字: 写真の行は、1 つも残っていないときだけ。読めなかった年代が在れば、残っていないとは言わない", () => {
  const photo = (...answers) => placeText({ sources: { ...VIEW.sources, photoHistory: historyOf(...answers) } }).sources.photo;
  assert.deepEqual(plain(photo({ errorCode: "notFound" })), { name: "", text: "この場所には、昔の空中写真が残っていません", isMissing: true });
  for (const answers of [[{ errorCode: "serverError" }], [{ errorCode: "notFound" }, { errorCode: "serverError" }]]) assert.deepEqual(plain(photo(...answers)), { name: "", text: "昔の空中写真を、うまく読み込めませんでした", isMissing: true });
  assert.equal(photo({ value: true }, { errorCode: "serverError" }), null);
});

test("板の字: 「少し待って」は、地形を読めないか、地形が無くて明治期を読めないとき。地形が在れば言わない", () => {
  const RETRY = "少し待って、もう一度お試しください", landform = { item: "landform", errorCode: null }, landCover = { item: "landCover", errorCode: null };
  assert.deepEqual([[landform], [landCover], [landform, landCover], []].map((failures) => placeText({ failures }).retry), [RETRY, RETRY, RETRY, ""]);
  assert.equal(placeText({ story: landformOf("湖"), failures: [landCover] }).retry, "");
});

test("板の字: 読み上げは、見出しと 2 行目。読む物が無ければ空", () => {
  const lead = { kind: "photo", eraKey: "1945" };
  assert.match(placeText({ lead, voiceKey: "place" }).voice, /1945–50.*。米軍撮影$/);
  assert.equal(placeText({ lead }).voice, "");
});

test("板の字: 「ここ」は区分名、続きは地形の答えから", () => {
  assert.deepEqual([{ landform: landformOf("湖") }, { landCover: landCoverOf("田") }, { landCover: NO_CLASS }].map((here) => placeText({ here }).here), ["湖", "田", null]);
  const story = placeText({ story: landformOf("湖", { origins: { natural: { why: "わけの文", risk: "" } } }) }).story;
  assert.ok(story.some(({ sentence }) => sentence === "わけの文"));
});
