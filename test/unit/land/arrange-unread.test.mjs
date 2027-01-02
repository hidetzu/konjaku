// くわしく画面の、読めなかった節の数え方。ボタンを、節の終わりに出すか、見出しの下に 1 つ出すかが、これで決まる。
//   押されたあとは、読めなかった物だけを頼み、続けて押されても、頼みを重ねないこと。

import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangeUnread, createRetry } from "../../../public/application/land/arrange-unread.js";
import { createAnswer } from "../../../public/domain/answer.js";
import { ERA_KEYS } from "../../../public/domain/past/photo-history.js";
import { createOutsideReader } from "../../../public/infra/outside-reader.js";

const cut = createAnswer({ errorCode: "noConnection" }), late = createAnswer({ errorCode: "timeout" }), none = createAnswer({ errorCode: "notFound" }), ok = createAnswer({ value: {} }), photo = createAnswer({ value: true });
const erasOf = (answers) => ({ eras: ERA_KEYS.map((key, i) => ({ key, answer: answers[i] ?? none })) });   // 渡さなかった年代は「無い」
const TILES = { ok: 9, absent: 0, unreachable: 0 }, areaOf = ({ errorCode }) => ({ tiles: { ...TILES, unreachable: 1 }, errorCode });
const READ = { landform: ok, landCover: ok, photoHistory: erasOf([photo, none]), elevation: ok, landProfile: ok, soil: ok, forecast: ok, border: ok, nearbyMonuments: { monuments: ok, radius: 5000 }, area: { tiles: TILES } };
const judge = (given) => { const { sections, names, isAllNoConnection } = arrangeUnread({ ...READ, ...given }); return [sections.join(), names.join(), isAllNoConnection]; };

test("全部読めたか、無いと分かったときは、読めなかった節は無い", () => {
  const nothing = ["", "", false];
  assert.deepEqual(judge({}), nothing);
  assert.deepEqual(judge({ landform: none, landCover: none, photoHistory: erasOf([none]), elevation: none, landProfile: none, soil: none, forecast: none, border: createAnswer({ reason: "noLandformHere" }), area: null }), nothing);
});

test("読めなかった物ごとに、どの節を数え、何を調べ直すか", () => {
  for (const [given, sections, names] of [
    [{ landform: cut }, "head,near", "landform,border"],   // 境目は、足元を読めなければ読めない
    [{ landform: cut, border: cut }, "head,near", "landform,border"],
    [{ landform: createAnswer({ value: {}, errorCode: "noConnection" }) }, "why", "landform"],
    [{ landCover: cut }, "time", "landCover"],
    [{ landCover: cut, area: areaOf(cut) }, "time", "landCover,area"],
    [{ photoHistory: erasOf([photo, cut, none]) }, "time", "photoHistory"],
    [{ landCover: cut, photoHistory: erasOf([cut]) }, "time", "landCover,photoHistory"],
    [{ elevation: cut }, "height", "elevation"],
    [{ elevation: cut, landProfile: cut }, "height", "elevation,landProfile"],
    [{ landProfile: createAnswer({ value: {}, errorCode: "noConnection" }) }, "height", "landProfile"],   // 線の一部だけを読めない
    [{ soil: cut, forecast: cut }, "ground", "soil,forecast"],
    [{ soil: cut, forecast: none }, "ground", "soil"],
    [{ border: cut }, "near", "border"],
    [{ nearbyMonuments: { monuments: cut, radius: 5000 } }, "near", "nearbyMonuments"],
    [{ area: areaOf(cut) }, "time", "area"],
  ]) assert.deepEqual(judge(given), [sections, names, true], names);
});

test("わけが全部「つながらない」でなければ、電波のせいと言わない", () => {
  assert.equal(judge({ elevation: cut, soil: late })[2], false);
  assert.equal(judge({ photoHistory: erasOf([cut, late]) })[2], false);
  assert.equal(judge({ area: areaOf(late) })[2], false);
  // 例外で、わけが分からない物
  assert.deepEqual(judge({ border: null }), ["near", "border", false]);
  assert.deepEqual(judge({ elevation: { state: "unreachable" } }), ["height", "elevation", false]);
});

const LEGEND = { classes: {} }, READ_ALL = { ...READ, legend: LEGEND };
// 読めていない答えを持って始め、頼んだ名を、頼んだ順に控える。next は、頼まれて返す答え
const openRetry = (given, next = {}) => {
  const found = { ...READ_ALL, ...given }, asked = [], held = [];
  const answer = (name) => { asked.push(name); return new Promise((done) => { held.push(() => done(next[name] ?? READ_ALL[name])); }); };
  const readers = Object.fromEntries(["photoHistory", "elevation", "landProfile", "legend", "soil", "forecast", "border", "nearbyMonuments", "area"].map((name) => [name, () => answer(name)]));
  const retry = createRetry({ found, readers, readPoint: () => ({ landform: answer("landform"), landCover: answer("landCover") }) });
  const settle = () => new Promise((done) => { setImmediate(done); });
  return { found, asked, retry, settle, release: async () => { while (held.length) { held.splice(0).forEach((open) => open()); await settle(); } } };
};
const pressOnce = async (given, next) => { const { found, asked, retry, release } = openRetry(given, next), done = retry(); await release(); return { found, asked: asked.join(), changed: (await done).join() }; };

test("押されたら、読めなかった物だけを頼む。境目は足元が読めてから、区分の説明は明治期のあと", async () => {
  for (const [given, next, asked, changed] of [
    [{ elevation: cut }, {}, "elevation", "elevation"],
    [{ elevation: cut }, { elevation: cut }, "elevation", ""],   // まだ読めない。描き直す物は無い
    [{ elevation: cut, legend: null }, {}, "legend,elevation", "elevation,legend"],
    [{ landform: cut }, {}, "landform,landCover", "landform"],   // 境目は、もう読めている。明治期は、控えから返る
    [{ landform: cut, border: cut }, {}, "landform,landCover,border", "landform,border"],
    [{ landform: cut, border: null }, { landform: cut }, "landform,landCover", ""],
    [{ landCover: cut, legend: null, area: areaOf(cut) }, {}, "landform,landCover,area,legend", "landCover,area,legend"],
    [{ border: null, soil: cut, forecast: cut }, {}, "border,soil,forecast", "border,soil,forecast"],
    [{ photoHistory: erasOf([cut, late]), nearbyMonuments: { monuments: cut, radius: 5000 } }, {}, "photoHistory,nearbyMonuments", "photoHistory,nearbyMonuments"],
  ]) {
    const got = await pressOnce(given, next), label = JSON.stringify([asked, got]);
    assert.equal(got.asked, asked, label);
    assert.deepEqual(got.changed.split(",").sort(), changed.split(",").sort(), label);
  }
});

test("続けて押しても、頼みは重ならない。答えは、全部がそろってから、まとめて替わる。終わったら、また押せる", async () => {
  const { found, asked, retry, settle, release } = openRetry({ elevation: cut, soil: cut }, { soil: late });
  const first = retry(), second = retry();
  assert.equal(first, second);
  await settle();
  retry();
  assert.deepEqual(asked, ["elevation", "soil"]);
  assert.equal(found.elevation, cut);   // 待つあいだは、前のまま
  await release();
  assert.deepEqual(await first, ["elevation", "soil"]);
  assert.deepEqual([found.elevation, found.soil], [ok, late]);
  const third = retry();
  await settle();
  assert.deepEqual(asked, ["elevation", "soil", "soil"]);
  await release(); await third;
});

test("押したときの自動の 1 回も、同じ 1 枚は 2 回・合わせて 8 秒まで。続けて押しても増えない", async () => {
  let now = 0, calls = [];
  const clock = { now: () => now, wait: async (ms) => { now += ms; }, timeoutSignal: () => null };
  const reader = createOutsideReader({ timeoutMs: 8000, retry: { count: 1, waitMs: 1000 }, clock, fetch: async () => { calls.push(now); now += 500; throw new TypeError("つながらない"); } });
  const retry = createRetry({ found: { ...READ_ALL, elevation: late }, readPoint: () => assert.fail("読めた物を頼んだ"), readers: { elevation: () => reader.read("https://example.test/1", { source: "elevation" }) } });
  await Promise.all([retry(), retry(), retry()]);
  assert.deepEqual(calls, [0, 1500]);
  assert.ok(now <= 8000);
  calls = [];
  await retry();   // 自動がだめだった取得先は、1 つ読めるまで、自動では頼まない
  assert.equal(calls.length, 1);
});
