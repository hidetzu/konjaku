// 待っている間に出た姿のうち、許さない物を、いつからいつまで出ていたかと一緒に言うこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import { passTime } from "../render/lib.mjs";
import { createPressRule, findStrays, recordDrawn, tellStrays } from "../render/watch-drawn.mjs";

const at = (top) => ({ save: top === null ? null : { left: 10, top, width: 56, height: 56, text: "☆保存", image: null } });
const isRight = ({ save }) => save?.top === 100;
const taken = (...steps) => ({ log: steps.map(([from, top]) => ({ at: from, seen: at(top) })), now: 2000 });

test("ずっと正しい所なら、何も返さない", () => { assert.deepEqual(findStrays(taken([0, 100]), isRight), []); });
test("いっときずれて戻った分だけを、いつからいつまでと、どこにで言う", () => {
  const strays = findStrays(taken([0, 100], [300, 160], [1300, 100]), isRight);
  assert.equal(tellStrays(strays), "300〜1300 ミリ秒に save 左 10・上 160・幅 56・高さ 56「☆保存」");
});
test("見たい要素が同じままなら、ほかの要素が動いても 1 つにまとめる。ほかの要素は、所だけ言う", () => {
  const seen = (tabsTop) => ({ ...at(160), tabs: { left: 0, top: tabsTop, width: 390, height: 56, text: "地図", image: null } });
  const strays = findStrays({ log: [{ at: 0, seen: seen(500) }, { at: 40, seen: seen(520) }], now: 90 }, isRight);
  assert.equal(tellStrays(strays), "0〜90 ミリ秒に save 左 10・上 160・幅 56・高さ 56「☆保存」（tabs 左 0・上 500）");
});
test("ずれたまま、または出ていないままなら、見た時まで続いていたと言う", () => {
  assert.equal(tellStrays(findStrays(taken([0, 100], [500, null]), isRight)), "500〜2000 ミリ秒に save 出ていない");
});
test("多いときは 3 つだけ言い、残りは数で言う", () => {
  assert.match(tellStrays(findStrays(taken([0, 1], [1, 2], [2, 3], [3, 4], [4, 5]), isRight)), /／ ほか 2 回$/);
});
test("自分で書いた読み方なら、読んだ物をそのまま言う", () => {
  const strays = findStrays({ log: [{ at: 0, seen: { isPressable: true } }, { at: 100, seen: { isPressable: false } }, { at: 350, seen: { isPressable: true } }], now: 900 }, (seen) => seen.isPressable);
  assert.equal(tellStrays(strays), '100〜350 ミリ秒に {"isPressable":false}');
});
test("押す物は、出るまでは無くてよく、1 度出たら、押せない姿も消えた姿も許さない。1 度も出なければ、そう分かる", () => {
  const judge = (...steps) => { const rule = createPressRule(); return [steps.map((canPress) => rule.isAllowed({ canPress })), rule.isShown()]; };
  assert.deepEqual(judge(null, null, true, true), [[true, true, true, true], true]);
  assert.deepEqual(judge(null, false, true), [[true, false, true], true]);
  assert.deepEqual(judge(true, null, true), [[true, false, true], true]);
  assert.deepEqual(judge(null, null), [[true, true], false]);
});

// 時計を自分で進める検査で、途中の姿を読むこと。本物の描画を待てるかは、ブラウザでしか見られない。ここで見るのは、いつ、何回読むか
// 作り物の画面。時計を進めた分だけ、画面の時刻が進む。stray は、間違った姿が出ている間 [from, to)。looks は、描かせて読んだ時刻
const clockPage = ({ isWatched = true, stray = [0, 0] } = {}) => {
  let now = 0;
  const looks = [], runs = [], page = { flying: new Set(), looks, runs, clock: { runFor: async (ms) => { now += ms; runs.push(ms); } } };
  if (isWatched) page.lookDrawn = async () => { looks.push(now); };
  page.wrongLooks = () => looks.filter((at) => stray[0] <= at && at < stray[1]).length;
  return page;
};
test("見張りの付いた画面では、進める前に 1 回と、100 ミリ秒進めるたびに 1 回、描かせて読む。端数の刻みでも読む", async () => {
  const page = clockPage();
  await passTime(page, 350);
  assert.deepEqual(page.looks, [0, 100, 200, 300, 350]);
});
test("250 ミリ秒だけ出た姿は、出始めがどこでも 2 回は読む。100 ミリ秒なら 1 回は読む", async () => {
  for (const [length, least] of [[250, 2], [100, 1]]) for (const from of [0, 1, 50, 99, 100, 149]) {
    const page = clockPage({ stray: [from, from + length] });
    await passTime(page, 400);
    assert.ok(page.wrongLooks() >= least, `${from} ミリ秒から ${length} ミリ秒: ${page.wrongLooks()} 回`);
  }
});
test("100 ミリ秒より短い姿は、1 回も読まないことが在る（言えるのは、100 ミリ秒より長く続いた姿まで）", async () => {
  const page = clockPage({ stray: [101, 200] });
  await passTime(page, 400);
  assert.equal(page.wrongLooks(), 0);
});
test("見張りの付いていない画面では、時計の進め方は同じで、ほかに何も呼ばない", async () => {
  const watched = clockPage(), plain = clockPage({ isWatched: false });
  await passTime(watched, 350); await passTime(plain, 350);
  assert.deepEqual(plain.runs, [100, 100, 100, 50]);
  assert.deepEqual(watched.runs, plain.runs);
  assert.deepEqual(plain.looks, []);
});
test("描かせて読む口が落ちたら、時計を進め続けずに、そのわけで落ちる", async () => {
  const page = clockPage();
  page.lookDrawn = async () => { throw new Error("見張り: 時計を入れ替えたあとで…"); };
  await assert.rejects(passTime(page, 350), /^Error: 見張り: 時計を入れ替えたあとで/);
  assert.deepEqual(page.runs, []);
});

// 画面の中で動く部品を、作り物の窓で動かす。合図は、手で 1 回ずつ鳴らす。isDrawing が偽なら、合図が鳴っても描かれない
const withWindow = async ({ isFakeDate = false, hasRealFrame, isDrawing = true }, run) => {
  const waiting = [], names = ["window", "document", "ResizeObserver"], before = names.map((name) => globalThis[name]);
  const nextFrame = (job) => { waiting.push(job); };
  // 合図を鳴らす。見張られていれば、そのあとで描かれる。本物と同じに、合図で待っていた続きが先に動き、描かれるのはそのあと
  const ring = async () => { for (const job of waiting.splice(0)) job(); for (let i = 0; i < 3; i++) await null; for (const observer of observers.splice(0)) if (isDrawing && observer.isOn) observer.drawn(); await new Promise((done) => setImmediate(done)); };
  const observers = [];
  globalThis.window = { Date: { isFake: isFakeDate }, requestAnimationFrame: nextFrame, ...(hasRealFrame === undefined ? {} : { fakePending: { nextFrame, hasRealFrame } }) };
  globalThis.document = { body: {}, documentElement: {} };
  globalThis.ResizeObserver = class { constructor(drawn) { this.drawn = drawn; } observe() { this.isOn = true; observers.push(this); } disconnect() { this.isOn = false; } };
  try { return await run({ ring, ringUntil: async (work) => { let got = null; work.then((value) => { got = { value }; }); for (let i = 0; i < 20 && !got; i++) await ring(); return got?.value; } }); }
  finally { names.forEach((name, i) => { globalThis[name] = before[i]; }); }
};
test("時計を先に入れ替えた画面で始めたら、作り物の合図を握ったと返す。先に始めたら、返さない", async () => {
  const startAt = (given) => withWindow(given, () => recordDrawn(() => ({})));
  assert.equal(await startAt({}), false);
  assert.equal(await startAt({ isFakeDate: true }), true);
  // 返事を数える部品が先に合図を握っているときは、その部品が握ったときで決まる
  assert.equal(await startAt({ isFakeDate: true, hasRealFrame: true }), false);
  assert.equal(await startAt({ hasRealFrame: false }), true);
});
test("描かせる口は、描かれてから返る。合図を 5 回待っても描かれなければ、描かれなかったと返す", async () => {
  await withWindow({}, async ({ ringUntil }) => {
    recordDrawn(() => ({}));
    assert.deepEqual(await ringUntil(globalThis.window.lookDrawn()), { isDrawn: true, isClockFirst: false });
  });
  await withWindow({ isDrawing: false }, async ({ ringUntil }) => {
    recordDrawn(() => ({}));
    assert.deepEqual(await ringUntil(globalThis.window.lookDrawn()), { isDrawn: false, isClockFirst: false });
  });
});
test("時計を先に入れ替えた画面の控えには、その印が付く（見るときに落とせる）", async () => {
  await withWindow({ isFakeDate: true }, async ({ ringUntil }) => {
    recordDrawn(() => ({ isShown: true }));
    assert.equal((await ringUntil(globalThis.window.takeDrawn())).isClockFirst, true);
  });
});
