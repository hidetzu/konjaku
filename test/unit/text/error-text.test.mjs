// 外から取れなかったときの字。画面に出す字は、ここに手で書いて持つ。字の表から作り直さない。

import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CODE } from "../../../public/domain/error-code.js";
import { DATA_SOURCE } from "../../../public/domain/answer.js";
import { toErrorText, toMissingText } from "../../../public/text/error-text.js";

// 取得先、「無い」の字（無いと答えない取得先は null）、読めなかった字
const TEXTS = [
  ["landform", "この場所の地形は、まだ分類できていません", "地形分類を、うまく読み込めませんでした"],
  ["landCover", "このあたりは、明治期の地図の範囲の外です", "明治期の地図を、うまく読み込めませんでした"],
  ["photos", "この場所には、昔の空中写真が残っていません", "昔の空中写真を、うまく読み込めませんでした"],
  ["elevation", "この場所の標高は、記録されていません", "標高を、うまく読み込めませんでした"],
  ["addressSearch", null, "住所を、うまく調べられませんでした"],
  ["monuments", null, "災害の碑を、うまく読み込めませんでした"],
  ["walks", null, "散歩道を、うまく読み込めませんでした"],
  ["border", null, "土地の境目を、うまく読み込めませんでした"],
  ["soil", "このデータは、この場所の地盤を含んでいません", "地盤のデータを、うまく読み込めませんでした"],
  ["forecast", "このデータは、この場所の揺れの見込みを含んでいません", "揺れの見込みのデータを、うまく読み込めませんでした"],
  ["pastLand", null, "昔の土地のデータを、うまく読み込めませんでした"],
  ["town", null, "街の建物を、うまく読み込めませんでした"],
];
const WAIT = "少し待って、もう一度お試しください", OFFLINE = "電波の届く所で、もう一度お試しください";
const codes = Object.values(ERROR_CODE);

test("取れなかったときの字: 取得先 × わけの全部の組が、決まったとおり", () => {
  assert.deepEqual(Object.keys(DATA_SOURCE), TEXTS.map(([source]) => source));
  let count = 0;
  for (const [source, absent, unread] of TEXTS) for (const code of codes) {
    const expected = code === "notFound" && absent ? { text: absent, hint: "" } : { text: unread, hint: WAIT };
    assert.deepEqual(toErrorText(code, source), expected, `${source} ${code}`);
    count++;
  }
  assert.equal(count, 84);
});

test("取れなかったときの字: 「無い」と「読めなかった」が入れ替わらず、番号と内側の言葉が出ない", () => {
  for (const [source, absent] of TEXTS) for (const code of codes) for (const isOffline of [false, true]) {
    const { text, hint } = toErrorText(code, source, { isOffline }), all = text + hint, saysNone = code === "notFound" && absent !== null;
    assert.ok(text, `${source} ${code}`);
    assert.equal(/うまく(読み込め|調べられ)ませんでした$/.test(text), !saysNone, all);
    if (!saysNone) assert.doesNotMatch(all, /ありません|残っていません|範囲の外|含んでいません|記録されていません|できていません/);
    assert.doesNotMatch(all, /[0-9]|サーバ|一覧の形|資料|[A-Za-z]/);
  }
});

test("取れなかったときの字: state だけからでも、同じ字になる", () => {
  for (const [source, absent, unread] of TEXTS) assert.deepEqual([toMissingText("absent", source), toMissingText("unreachable", source)], [absent ?? unread, unread], source);
});

test("取れなかったときの字: 電波の話は、つながらず、端末が圏外だと言うときだけ", () => {
  for (const code of codes) assert.equal(toErrorText(code, "monuments", { isOffline: true }).hint, code === "noConnection" ? OFFLINE : WAIT, code);
  assert.equal(toErrorText("noConnection", "monuments").hint, WAIT);
});

test("取れなかったときの字: 一部だけ読めなかった", () => {
  assert.deepEqual(toErrorText("timeout", "landform", { isPartial: true }), { text: "地形分類の一部を、うまく読み込めませんでした", hint: WAIT });
  assert.deepEqual(toErrorText("timeout", "landCover", { isPartial: true }), { text: "明治期の地図の一部を、うまく読み込めませんでした", hint: WAIT });
});

test("取れなかったときの字: 知らない取得先と、知らないわけは、投げる", () => {
  for (const source of ["typo", undefined, "toString"]) assert.throws(() => toErrorText("timeout", source), RangeError);
  assert.throws(() => toErrorText("typo", "landform"), /unknown error code/);
});
