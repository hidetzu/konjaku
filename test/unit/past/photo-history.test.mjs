// 空中写真の年代の計算、選べるかの見分け、画面が使う形、7 年代への頼み方。字は、画面が使う本物を通す。

import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnswerIn, damage } from "../lib.mjs";
import * as KonjakuAnswerPoint from "../../../public/application/land/answer-point.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { isBlank, remainingEras, selectEra, unreadEras } from "../../../public/domain/past/photo-history.js";
import { createTabCache } from "../../../public/infra/tab-cache.js";
import * as KonjakuEraNames from "../../../public/text/era-names.js";
import * as KonjakuWords from "../../../public/text/words.js";

const KEYS = ["1936", "1945", "1961", "1974", "1979", "1984", "1987"], STATES = ["ok", "empty", "absent", "unreachable"], POINT = { lon: 139.8, lat: 35.6 };
const answerOf = (state) => createAnswerIn(createAnswer, state, { reason: "blank", value: true });
const historyOf = (states) => ({ eras: states.map((state, i) => ({ key: KEYS[i], answer: answerOf(state) })) });
const plain = (value) => JSON.parse(JSON.stringify(value));
const keysOf = (eras) => [...eras].map(({ key }) => key);

// 残る数と読めない数 → 見出し、帯に添える 1 行、読み取りの記録
const wordsOf = (remaining, unread) => {
  const rest = `ほかの ${unread} 年代は、うまく読み込めませんでした`, found = `${remaining} 年代の空中写真が残っています`;
  return {
    headline: remaining ? found + (unread ? `。${rest}` : "") : unread ? "昔の空中写真を、うまく読み込めませんでした" : "この場所には、昔の空中写真が残っていません",
    note: remaining && unread ? rest : "",
    record: unread === 7 ? ["うまく読み込めませんでした"] : [`${remaining} 年代が残っていました（${7 - unread} 年代を確かめました）`, ...(unread ? [rest] : [])],
  };
};

// 年代の札と読み上げに出る字。1 字でも替わったら落とす
const NAMES = { 1936: ["1936–42", "陸軍撮影"], 1945: ["1945–50", "米軍撮影"], 1961: ["1961–69", ""], 1974: ["1974–78", ""], 1979: ["1979–83", ""], 1984: ["1984–86", ""], 1987: ["1987–90", ""] };
const viewOf = (key) => ({ key, label: NAMES[key][0], sub: NAMES[key][1] });

const photoAvailability = async (history) => {
  let found;
  const unread = async () => answerOf("unreachable");
  await KonjakuAnswerPoint.createAnswerPoint({ answerLandform: unread, findLandCover: unread, answerPhotoHistory: async () => history, photosAfter: "landform" })(POINT, { onUpdate: (next) => { found = next; } }).done;
  return found.availability.photo;
};

test("写真の年代: 7 年代 × 4 つの答えの 16,384 通りで、残る年代、読めない年代、出す年代、選べるか、画面の字", async () => {
  let count = 0;
  for (; count < 4 ** 7; count++) {
    const states = KEYS.map((_, i) => STATES[Math.floor(count / 4 ** i) % 4]), history = historyOf(states), label = states.join(" ");
    const keysIn = (wanted) => KEYS.filter((_, i) => states[i] === wanted), remaining = keysIn("ok"), unread = keysIn("unreachable"), before = JSON.stringify(history);
    assert.deepEqual([keysOf(remainingEras(history)), keysOf(unreadEras(history))], [remaining, unread], label);
    assert.ok(remainingEras(history).every((era) => history.eras.includes(era)), `${label}: 渡した年代そのものを返す`);
    for (const selected of [null, "1961", "1987"]) {
      const key = remaining.includes(selected) ? selected : remaining[0] ?? null;
      assert.equal(selectEra(history, selected)?.key ?? null, key, `${label} ${selected}`);
      assert.deepEqual(plain(KonjakuEraNames.findEraToShow(history, selected)), key && viewOf(key), `${label} ${selected}`);
    }
    // 1 つも残っていなくても、読めない年代が在れば「無い」と言わない
    assert.equal(await photoAvailability(history), remaining.length ? "ok" : unread.length ? "unreachable" : "absent", label);

    const view = plain(KonjakuEraNames.toPhotosView(history));
    assert.deepEqual(view, { remaining: remaining.map(viewOf), failedCount: unread.length, all: 7 }, label);
    const counts = { remaining: view.remaining.length, failedCount: view.failedCount };
    const { heading: headline, others: note } = KonjakuWords.photo(counts), record = [...KonjakuWords.photoRecord({ ...counts, all: view.all })];
    assert.deepEqual({ headline, note, record }, wordsOf(remaining.length, unread.length), label);
    assert.equal(JSON.stringify(history), before, `${label}: 渡した物を書き換えない`);
  }
  assert.equal(count, 16384);
});

test("年代の名: 7 年代と、いまの写真。いまの写真は、年代に数えない", () => {
  for (const key of KEYS) assert.deepEqual(plain(KonjakuEraNames.findEraName(key)), { label: NAMES[key][0], sub: NAMES[key][1] }, key);
  assert.deepEqual(plain(KonjakuEraNames.findEraName("latest")), { label: "現在", sub: "最新の空中写真" });
  assert.equal(KonjakuEraNames.toPhotosView(historyOf(KEYS.map(() => "ok"))).all, 7);
});

const pixels = (paint) => Array.from({ length: 15 * 15 }, (_, i) => [...paint(i), 255]).flat();
const gray = (value) => [value, value, value];
// タブの控えは、前の版や書きかけの物が残っていることが在る
const UNKNOWN = { "無い": undefined, "null": null, "値の無い ok": { ...answerOf("ok"), value: null }, "知らない訳": { ...answerOf("empty"), reason: "まだ無い訳" }, "知らない状態": { ...answerOf("ok"), state: "found" }, "空の物": {} };
for (const [name, given] of Object.entries(UNKNOWN)) test(`写真の知らない形（1 年代の答えが、${name}）: その年代は「読めなかった」。ほかの年代は替えない`, async () => {
  for (const [others, expected] of [["ok", "ok"], ["absent", "unreachable"], ["empty", "unreachable"]]) {
    const history = historyOf(KEYS.map(() => others)); history.eras[2].answer = given;
    assert.deepEqual([keysOf(unreadEras(history)), await photoAvailability(history)], [["1961"], expected], others);
    assert.deepEqual(plain(KonjakuEraNames.toPhotosView(history)), { remaining: others === "ok" ? KEYS.filter((key) => key !== "1961").map(viewOf) : [], failedCount: 1, all: 7 }, others);
  }
});

// 前は、値に絵の住所を入れていた。その控えが残っていても、同じ年代の写真を出す。絵の住所は、年代から引き直すので、値の中身は見ない
test("前の形の控え（値に絵の住所が入っている）: 在ると読み、同じ年代を出す。画面へ渡す物に、前の住所を混ぜない", async () => {
  const history = historyOf(["absent", "ok", "ok"].concat(KEYS.slice(3).map(() => "absent")));
  for (const era of history.eras) if (era.answer.state === "ok") era.answer.value = { baseUrl: `https://old.example/${era.key}`, ext: "png", zoom: 16 };
  const kept = JSON.stringify({ photoHistory: history }), read = await createTabCache(() => ({ getItem: () => kept, setItem: () => {} }))("photoHistory", async () => { throw new Error("控えが在るのに読みに行った"); })(POINT);
  assert.deepEqual([keysOf(remainingEras(read)), keysOf(unreadEras(read)), await photoAvailability(read)], [["1945", "1961"], [], "ok"]);
  assert.deepEqual(plain(KonjakuEraNames.toPhotosView(read)), { remaining: ["1945", "1961"].map(viewOf), failedCount: 0, all: 7 });
  assert.deepEqual(plain(KonjakuEraNames.findEraToShow(read, "1961")), viewOf("1961"));
});

test("写真の知らない形（並びが無い、0 件、欠けた年代）: 在るとも無いとも言わず、「読めなかった」", async () => {
  for (const history of [null, undefined, {}, { state: "ok" }, { eras: [] }, { eras: null }, { eras: "字" }, { eras: [null, {}, { key: "1900", answer: answerOf("ok") }] }]) {
    const label = JSON.stringify(history);
    assert.deepEqual([keysOf(remainingEras(history)), keysOf(unreadEras(history)), selectEra(history, "1961"), await photoAvailability(history)], [[], KEYS, null, "unreachable"], label);
  }
  const lacking = historyOf(["empty", "unreachable"]);
  assert.deepEqual([keysOf(unreadEras(lacking)), await photoAvailability(lacking)], [KEYS.slice(1), "unreachable"], "白紙と、読めない年代だけ");
  assert.equal(await photoAvailability(historyOf(["empty", "absent"])), "unreachable", "欠けた年代が在るうちは「無い」と言わない");
});

test("控えのどの 1 か所が欠けても、例外で止まらず、7 年代のまま、その年代だけ「読めなかった」。読んだ所の記録だけが欠けたときは、写真を出す", async () => {
  const evidence = { tile: "https://tiles.example/1.png", zoom: 16 };
  const whole = { eras: KEYS.map((key, i) => ({ key, answer: { ...answerOf(["ok", "empty", "absent", "unreachable"][i % 4]), evidence: i % 4 < 2 ? evidence : null } })) };
  // 欠けても困らない物。無い年代と読めない年代は、状態の名だけを見る
  const isExtra = (path, era) => /^eras\.\d+\.answer\.(source|asOf|basis|errorCode|evidence(\..+)?)$/.test(path) || (/\.value$/.test(path) && era.answer.state !== "ok") || (/\.reason$/.test(path) && era.answer.state !== "empty");
  let count = 0;
  for (const { path, copy } of damage(whole)) {
    const kept = JSON.stringify({ photoHistory: copy }), history = await createTabCache(() => ({ getItem: () => kept, setItem: () => {} }))("photoHistory", async () => { throw new Error("控えが在るのに読みに行った"); })(POINT);
    const at = path === "eras" ? null : Number(path.split(".")[1]), broken = path === "eras" ? KEYS : isExtra(path, whole.eras[at]) ? [] : [KEYS[at]];
    const wanted = (state) => KEYS.filter((key, i) => (broken.includes(key) ? "unreachable" : whole.eras[i].answer.state) === state);
    assert.deepEqual([keysOf(remainingEras(history)), keysOf(unreadEras(history))], [wanted("ok"), wanted("unreachable")], path);
    assert.deepEqual(plain(KonjakuEraNames.toPhotosView(history)), { remaining: wanted("ok").map(viewOf), failedCount: wanted("unreachable").length, all: 7 }, path);
    assert.equal(await photoAvailability(history), path === "eras" ? "unreachable" : "ok", path);
    assert.equal(KonjakuEraNames.findEraToShow(history, "1936")?.key ?? null, wanted("ok")[0] ?? null, path);
    count++;
  }
  assert.ok(count > 90, `${count} 通りしか見ていない`);
});

for (const [name, paint, expected] of [
  ["一面の白", () => gray(255), true],
  ["明るさ 251", () => gray(251), true],
  ["明るさ 250 ちょうど", () => gray(250), false],
  ["むらの在る白（ばらつき 2）", (i) => gray(i % 2 ? 255 : 251), false],
  ["ごく小さいむら（ばらつき 0.5）", (i) => gray(i % 2 ? 255 : 254), true],
  ["黒い画素が 1 つ", (i) => gray(i ? 255 : 0), false],
  ["赤が少し足りない白。明るさ 252.01", () => [245, 255, 255], true],
  ["緑が同じだけ足りない白。明るさ 249.13", () => [255, 245, 255], false],
  ["青が多く足りない白。明るさ 250.44", () => [255, 255, 215], true],
  ["青がさらに足りない白。明るさ 249.87", () => [255, 255, 210], false],
]) test(`写真の白紙: ${name} → ${expected ? "白紙" : "写っている"}`, () => assert.equal(isBlank(pixels(paint)), expected));

test("写真の頼み方: 7 年代を同時に、点と年代だけで頼む。届く順が逆でも、古い順に返す", async () => {
  const asked = [], finish = [];
  const findAt = (...args) => { asked.push(args); return new Promise((done) => finish.push(() => done(answerOf(STATES[(asked.length + finish.length) % 4])))); };
  const pending = KonjakuAnswerPoint.createAnswerPhotoHistory({ photos: { findAt } })(POINT, { signal: AbortSignal.abort() });
  assert.deepEqual(asked, KEYS.map((key) => [POINT, key]));   // 途中で止める合図は渡さない
  for (const done of finish.reverse()) { done(); await new Promise(setImmediate); }
  assert.deepEqual(keysOf((await pending).eras), KEYS);
});

test("写真の頼み方: 1 年代が例外なら、その年代だけ「読めなかった」。7 つとも例外なら、全部「読めなかった」", async () => {
  const statesOf = async (isThrown) => (await KonjakuAnswerPoint.createAnswerPhotoHistory({ photos: { findAt: async (_, key) => { if (isThrown(key)) throw new Error("形が違う"); return answerOf("ok"); } } })(POINT)).eras.map(({ answer }) => answer.state);
  assert.deepEqual([...await statesOf((key) => key === "1961")], ["ok", "ok", "unreachable", "ok", "ok", "ok", "ok"]);
  assert.deepEqual([...await statesOf(() => true)], Array(7).fill("unreachable"));
});

test("写真の頼み方: 年代ごとの答えを、そのまま並べる。1 つ読めなくても、ほかは答える", async () => {
  const states = ["ok", "unreachable", "empty", "absent", "ok", "unreachable", "empty"], given = states.map(answerOf);
  const { eras } = await KonjakuAnswerPoint.createAnswerPhotoHistory({ photos: { findAt: async (_, key) => given[KEYS.indexOf(key)] } })(POINT);
  assert.equal(eras.length, 7);
  eras.forEach(({ answer }, i) => assert.equal(answer, given[i]));
});
