// 「近く」を読む順、読み直す物、まだ・無い・読めないの言い分け。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "../lib.mjs";

const page = loadScript(["application/nearby/find-nearby.js", "text/nearby-words.js", "map/near-mode.js"], { setTimeout });
const { KonjakuFindNearby, KonjakuAnswerType: { createAnswer }, KonjakuNearbyWords, KonjakuNearbyView: { placeMarks } } = page;
const { createNearby, createMonumentSource, createWalkSource, createBorderSource, createFindNearbyMonuments } = KonjakuFindNearby;

const ON_WALK = { lon: 139.7996, lat: 35.6719 }, FAR = { lon: 138.6, lat: 36.3 };   // 深川の散歩道の上と、どの道からも遠い所
const north = (meters, point = ON_WALK) => ({ lon: point.lon, lat: point.lat + meters / 111320 });
const monument = (id, point) => ({ id, point, name: id, disasterKind: "洪水", disasterName: "洪水", builtYear: null });
const MONUMENTS = createAnswer({ value: [monument("300m", north(300)), monument("100m", north(100)), monument("2km", north(2000)), monument("9km", north(9000))], asOf: "2001-02-03" });
const landmark = (number, point) => ({ id: `fukagawa-${number}`, number, name: `目印 ${number}`, point });
const WALKS = createAnswer({ value: { walks: [{ id: "fukagawa", name: "深川", landmarks: [landmark(1, ON_WALK), landmark(2, north(200))] }], note: "出典" } });
const UNREAD = createAnswer({ errorCode: "serverError" });
const BORDER = createAnswer({ value: { point: north(150), displacement: { distance: 150, direction: "N" } } });
const NO_BORDER = createAnswer({ reason: "noBorderWithin" });

const settle = () => new Promise((done) => setImmediate(done));
// answers は、頼まれるたびに 1 つずつ返す答え。関数なら呼ぶ
const createReader = (...answers) => {
  const read = async (...args) => { read.calls.push(args); const answer = answers[Math.min(read.calls.length, answers.length) - 1]; return typeof answer === "function" ? answer() : answer; };
  read.calls = [];
  return read;
};
const ALWAYS = Symbol("いつまでも届かない");
// borders は、境目を頼まれるたびに 1 つずつ返す答え
const setUp = (monuments = [MONUMENTS], walks = [WALKS], borders = [NO_BORDER]) => {
  const readMonuments = createReader(...monuments), readWalks = createReader(...walks), seen = [], nearby = createNearby(), borderCalls = [];
  const sources = { monuments: createMonumentSource(readMonuments), walk: createWalkSource(readWalks) };
  nearby.register(sources.monuments); nearby.register(sources.walk);
  nearby.register(createBorderSource((point, options) => { borderCalls.push(options); const answer = borders[Math.min(borderCalls.length, borders.length) - 1]; return answer === ALWAYS ? new Promise(() => {}) : Promise.resolve(answer); }));
  nearby.subscribe((found) => { seen.push(found); });
  return { nearby, readMonuments, readWalks, seen, borderCalls, sources, last: () => seen.at(-1), ids: () => Array.from(seen.at(-1).items, ({ id }) => id) };
};
const states = ({ states: { monuments, walk, border }, summary }) => [monuments, walk, border, summary];
const refuse = () => { throw new Error("届かない"); };

test("碑と散歩道を読むのは 1 回だけで、場所を渡さない。場所を替えても、読み直さない", async () => {
  const { nearby, sources, readMonuments, readWalks } = setUp();
  assert.deepEqual([readMonuments.calls, readWalks.calls], [[], []], "場所も決まらないうちに読んでいる");
  sources.monuments.load(); sources.monuments.load(); sources.walk.load();
  nearby.moveTo(ON_WALK); await settle(); nearby.moveTo(FAR); await settle(); sources.monuments.load(); nearby.moveTo(ON_WALK); await settle();
  assert.deepEqual([readMonuments.calls, readWalks.calls], [[[]], [[]]]);
});

test("碑は 500m まで、境目と一緒に近い順。散歩道は、番号と出典を付けて返す", async () => {
  const { nearby, last, ids } = setUp(undefined, undefined, [BORDER]);
  nearby.moveTo(ON_WALK); await settle();
  assert.deepEqual(ids(), ["100m", "border", "300m"]);
  assert.deepEqual([last().summary, last().isNearestCertain, last().point], ["found", true, ON_WALK]);
  const { walk, currentNumber, note } = last().answers.walk.value;
  assert.deepEqual([walk.id, currentNumber, note], ["fukagawa", 1, "出典"]);
});

test("碑は 3 つまで。0 のときは「無い」。499.5m は入り、500.5m は入らない", async () => {
  const at = (...meters) => createAnswer({ value: meters.map((m) => monument(`${m}`, { lon: 0, lat: m / 111319.4908 })) });   // 赤道の上
  for (const [all, expected] of [[at(), []], [at(501), []], [at(500.5), []], [at(499.5), ["499.5"]], [at(30, 10, 20), ["10", "20", "30"]], [at(40, 30, 10, 20), ["10", "20", "30"]]]) {
    const { nearby, ids, last } = setUp([all]);
    nearby.moveTo({ lon: 0, lat: 0 }); await settle();
    assert.deepEqual([ids(), last().states.monuments], [expected, expected.length ? "found" : "none"]);
  }
});

test("近さが同じなら、碑が先。境目は、見つけたときに測った近さで並べる", async () => {
  const same = createAnswer({ value: [monument("碑", { lon: 0, lat: 0.001 })] }), { nearby, last } = setUp([same], undefined, [BORDER]);
  nearby.moveTo({ lon: 0, lat: 0 }); await settle();
  const { distance } = last().items[0].displacement;
  for (const [away, expected] of [[distance, ["碑", "border"]], [distance - 1, ["border", "碑"]], [distance + 1, ["碑", "border"]]]) {
    const next = setUp([same], undefined, [createAnswer({ value: { ...BORDER.value, displacement: { distance: away, direction: "N" } } })]);
    next.nearby.moveTo({ lon: 0, lat: 0 }); await settle();
    assert.deepEqual(next.ids(), expected);
  }
});

test("読んだあとに場所を移すと、知らせは 2 回。移ったその場で新しい場所の碑が出て、境目が届くともう 1 回", async () => {
  const { nearby, seen, ids } = setUp(undefined, undefined, [BORDER]);
  nearby.moveTo(FAR); await settle(); seen.length = 0;
  nearby.moveTo(ON_WALK);
  assert.deepEqual([seen.length, ids(), states(seen[0])], [1, ["100m", "300m"], ["found", "found", "pending", "found"]]);
  await settle();
  assert.deepEqual([seen.length, ids()], [2, ["100m", "border", "300m"]]);
  seen.length = 0; nearby.moveTo(ON_WALK);
  assert.deepEqual([ids(), seen[0].states.border], [["100m", "300m"], "pending"], "同じ場所へ移っても、読んである碑は消えない");
});

test("場所を替えたら、前の場所の碑も境目も残らない。無いと分かるのが、移ったその場でも、あとでも", async () => {
  for (const border of [NO_BORDER, ALWAYS]) {
    const { nearby, last, ids } = setUp(undefined, undefined, [BORDER, border]);
    nearby.moveTo(ON_WALK); await settle(); assert.equal(ids().length, 3);
    nearby.moveTo(FAR);
    assert.deepEqual([ids(), states(last())], [[], ["none", "none", "pending", "pending"]]);
    await settle();
    assert.deepEqual([ids(), last().summary], [[], border === ALWAYS ? "pending" : "none"]);
  }
});

test("遅れて届いた前の場所の境目は、出さない。読むあいだに場所を 2 回替えても、読むのは 1 回", async () => {
  let arrive; const slow = createReader(() => new Promise((done) => { arrive = done; })), borders = [], nearby = createNearby(), seen = [];
  nearby.register(createMonumentSource(slow)); nearby.register(createBorderSource(() => new Promise((done) => { borders.push(done); }))); nearby.subscribe((found) => { seen.push(found); });
  nearby.moveTo(FAR); await settle(); nearby.moveTo(ON_WALK); borders[0](BORDER); await settle();
  assert.equal(seen.length, 2, "前の場所の境目で、知らせている");
  arrive(MONUMENTS); await settle();
  assert.deepEqual([slow.calls.length, seen.length, Array.from(seen.at(-1).items, ({ id }) => id)], [1, 3, ["100m", "300m"]]);
});

test("しまうと何も残らず、遅れた返事も出ない。しまったあいだの「もう一度」は何もしない", async () => {
  const { nearby, seen, last } = setUp(undefined, undefined, [BORDER]);
  nearby.moveTo(ON_WALK); nearby.moveTo(null); const count = seen.length; await settle(); nearby.retry();
  assert.deepEqual([seen.length, last().point, last().items.length, last().summary], [count, null, 0, "pending"]);
  nearby.moveTo(ON_WALK); await settle(); assert.equal(last().items.length, 3);
  nearby.moveTo(null); assert.deepEqual([last().items.length, last().summary], [0, "pending"], "届いたあとにしまうと、残る");
});

test("届くまでは「まだ」。届いた分から答える", async () => {
  let arrive;
  const { nearby, last } = setUp([() => new Promise((done) => { arrive = done; })]);
  nearby.moveTo(ON_WALK); assert.deepEqual(states(last()), ["pending", "pending", "pending", "pending"]);
  await settle(); assert.deepEqual(states(last()), ["pending", "found", "none", "found"]);
  nearby.moveTo(north(900)); await settle(); assert.deepEqual(states(last()), ["pending", "none", "none", "pending"]);
  nearby.moveTo(ON_WALK); arrive(MONUMENTS); await settle();
  assert.deepEqual(states(last()), ["found", "found", "none", "found"], "届く前の答えを使い続けている");
});

test("境目は、まだと失敗を分ける。失敗を「まだ」にすると、待つ字のまま止まる", async () => {
  const none = createAnswer({ value: [] });
  for (const [border, expected] of [[ALWAYS, ["none", "none", "pending", "pending"]], [null, ["none", "none", "unreachable", "unreachable"]], [NO_BORDER, ["none", "none", "none", "none"]]]) {
    const { nearby, last } = setUp([none], undefined, [border]);
    nearby.moveTo(FAR); await settle(); assert.deepEqual(states(last()), expected);
  }
  const nearby = createNearby(), seen = []; nearby.subscribe((found) => { seen.push(found); });
  nearby.register(createBorderSource(refuse)); nearby.moveTo(FAR); assert.equal(seen.at(-1).states.border, "unreachable");
});

test("届かない、投げる、知らない形は、どれも「読めない」。「無い」にしない", async () => {
  for (const [name, answer] of [["届かない", UNREAD], ["投げる", refuse], ["null", null], ["知らない形", {}],
    ["値が無い", { state: "ok", value: null }], ["資料が無い", createAnswer({ errorCode: "notFound" })]]) {
    const { nearby, last } = setUp([answer], [answer]);
    nearby.moveTo(ON_WALK); await settle();
    assert.deepEqual(states(last()), ["unreachable", "unreachable", "none", "unreachable"], name);
    const { monuments } = await createFindNearbyMonuments({ readMonuments: createReader(answer) })(ON_WALK);
    assert.equal(monuments.state, "unreachable", name);
  }
});

test("読めなかったわけの名は、そのまま残す。投げた物と、知らない形は badResponse", async () => {
  for (const [answer, expected] of [[createAnswer({ errorCode: "refused" }), "refused"], [refuse, "badResponse"], [{}, "badResponse"], [createAnswer({ errorCode: "notFound" }), "badResponse"]]) {
    const { nearby, last } = setUp([answer], [answer]); nearby.moveTo(ON_WALK); await settle();
    const { monuments } = await createFindNearbyMonuments({ readMonuments: createReader(answer) })(ON_WALK);
    assert.deepEqual([last().answers.monuments.errorCode, last().answers.walk.errorCode, monuments.errorCode], Array(3).fill(expected));
  }
});

test("散歩道から遠い所では、読む前も、読めなくても「無い」。それでも読み、「もう一度」でも頼み直す", async () => {
  const { nearby, last, readWalks } = setUp([createAnswer({ value: [] })], [UNREAD, WALKS]);
  nearby.moveTo(FAR); assert.equal(last().states.walk, "none", "読む前");
  await settle(); assert.deepEqual([states(last()), readWalks.calls.length], [["none", "none", "none", "none"], 1]);
  nearby.moveTo(ON_WALK); assert.equal(last().states.walk, "unreachable");
  nearby.moveTo(FAR); nearby.retry(); await settle(); assert.equal(readWalks.calls.length, 2);
  nearby.moveTo(ON_WALK); assert.equal(last().states.walk, "found");
});

test("もう一度読むのは、読めなかった物だけ。読んでいるあいだは「まだ」に戻り、重ねて頼まない", async () => {
  const { nearby, last, readMonuments, readWalks, borderCalls } = setUp([UNREAD, MONUMENTS], undefined, [UNREAD, BORDER]);
  nearby.moveTo(ON_WALK); nearby.retry(); await settle();
  assert.deepEqual([readMonuments.calls.length, borderCalls.length], [1, 1], "まだ届いていない物を、頼み直している");
  nearby.moveTo(ON_WALK); await settle(); assert.equal(readMonuments.calls.length, 1, "場所を替えただけで、頼み直している");
  assert.equal(last().states.monuments, "unreachable");
  nearby.retry(); nearby.retry();
  assert.equal(last().states.monuments, "pending");
  await settle();
  assert.deepEqual([last().states.monuments, last().states.border], ["found", "found"]);
  nearby.retry(); await settle();
  assert.deepEqual([readMonuments.calls.length, readWalks.calls.length], [2, 1]);
});

test("境目の「もう一度」は、読めなかったときだけで、頼み直しだと伝える。見つかっていて一部が読めない物は、頼み直さない", async () => {
  const partly = createAnswer({ value: BORDER.value, errorCode: "serverError" });
  for (const [first, expected] of [[UNREAD, [false, true]], [partly, [false]], [NO_BORDER, [false]], [createAnswer({ reason: "notFullySeen" }), [false]]]) {
    const { nearby, borderCalls } = setUp(undefined, undefined, [first, BORDER]);
    nearby.moveTo(ON_WALK); await settle(); nearby.retry(); await settle();
    assert.deepEqual(borderCalls.map(({ isRetry }) => isRetry), expected);
  }
});

test("登録すると、いまの場所で探し、解除すると消える。同じ種類は 2 度登録できない", async () => {
  const nearby = createNearby(), seen = [], source = createMonumentSource(createReader(MONUMENTS));
  nearby.subscribe((found) => { seen.push(found); }); nearby.moveTo(ON_WALK);
  assert.deepEqual([seen.at(-1).items.length, seen.at(-1).summary], [0, "pending"], "何も登録していないのに「無い」と言う");
  const remove = nearby.register(source); await settle(); assert.equal(seen.at(-1).items.length, 2);
  assert.throws(() => nearby.register(source));
  remove(); assert.equal(seen.at(-1).items.length, 0);
});

test("聞く側が 1 つ落ちても、ほかに届き、間違いは外に出る", async () => {
  const errors = [], own = loadScript("application/nearby/find-nearby.js", { setTimeout: (run) => { try { run(); } catch (error) { errors.push(error.message); } } });
  const nearby = own.KonjakuFindNearby.createNearby(); let told = 0;
  nearby.subscribe(() => { throw new Error("落ちた"); }); nearby.subscribe(() => { told++; });
  nearby.moveTo(ON_WALK); await settle();
  assert.deepEqual([told, errors], [1, ["落ちた"]]);
});

test("境目が無いときは、わけが何でも、一覧の行も地図の印も作らない。在れば、どちらも 1 つ", async () => {
  const none = createAnswer({ value: [], asOf: "2001-02-03" }), LOWLAND = { key: "waterBody" }, border = createAnswer({ value: { ...BORDER.value, from: { key: "formerWater" }, to: LOWLAND } });
  const show = async (answer) => {
    const { nearby, last } = setUp([none], undefined, [answer]); nearby.moveTo(FAR); await settle();
    return [KonjakuNearbyWords.nearby(last())?.items.map(({ name }) => name) ?? [], placeMarks(null, last().items, () => [1, 2], [0, 0]).nearby.map(({ kind, x, y }) => [kind, x, y])].map((x) => JSON.stringify(x));
  };
  for (const given of [{ reason: "noBorderWithin" }, { reason: "borderBeyondLimit" }, { reason: "borderBeyondView" }, { reason: "notFullySeen" }, { reason: "noLandformHere" }, { errorCode: "serverError" }])
    assert.deepEqual(await show(createAnswer(given)), ["[]", "[]"], JSON.stringify(given));
  assert.deepEqual(await show(border), [JSON.stringify(["旧水部と水部の境目です"]), JSON.stringify([["border", 1, 2]])]);
});

test("くわしく画面は 5km まで。1 つも無ければ「無い」で、探した広さを返す", async () => {
  const find = createFindNearbyMonuments({ readMonuments: createReader(MONUMENTS) });
  const { monuments, radius } = await find(ON_WALK);
  assert.deepEqual([Array.from(monuments.value, ({ id }) => id), radius], [["100m", "300m", "2km"], 5000]);
  const none = await find(FAR);
  assert.deepEqual([none.monuments.state, none.monuments.value, none.radius], ["empty", null, 5000]);
});

test("碑を取り込んだ日は、在るときも無いときも、答えまで運ばれ、「無い」と言う字に出る", async () => {
  const find = (point) => createMonumentSource(createReader(MONUMENTS)).find(point, { isRetry: false }), findInDetail = (point) => createFindNearbyMonuments({ readMonuments: createReader(MONUMENTS) })(point).then(({ monuments }) => monuments);
  for (const read of [find, findInDetail]) for (const [point, state] of [[ON_WALK, "ok"], [FAR, "empty"]]) {
    const answer = await read(point);
    assert.deepEqual([answer.state, answer.asOf], [state, "2001-02-03"]);
  }
  const { nearby, last } = setUp([MONUMENTS], [WALKS], [createAnswer({ reason: "noLandformHere" })]);
  nearby.moveTo(FAR); await settle();
  assert.equal(KonjakuNearbyWords.nearby(last()).shortNote, "500m以内に、国土地理院に登録された碑はありません（2001年2月3日時点）");
});
