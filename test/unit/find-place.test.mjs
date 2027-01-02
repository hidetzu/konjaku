// 場所を探している途中の状態の移り方。住所検索と現在地。
import { test } from "node:test";
import assert from "node:assert/strict";
import * as find from "../../public/application/place/find-place.js";

const ITEMS = [{ title: "金沢市", point: { lat: 36.56, lon: 136.65 } }], OK = { state: "ok", value: ITEMS }, EMPTY = { state: "empty" }, UNREAD = { state: "unreachable", reason: "timeout" };
const NOTICE = { kind: "hereFailed" };
const start = { ...find.createFinding(), notice: NOTICE };
const reply = (finding, answer) => find.receiveAddress(finding, finding.state, answer, "金沢");
const byAddress = find.askAddress(start, "金沢"), byHere = { ...find.askHere(), notice: NOTICE };   // 待つあいだに、断りが入ることもある（地形を読めなかった）
const STATES = { idle: start, address: byAddress, here: byHere, choosing: reply(byAddress, OK), refused: reply(byAddress, EMPTY) };
const nameOf = ({ state }) => (state.kind === "asking" ? state.by : state.kind);

// 前の頼み。どの状態にいても、もう待っていない
const oldAddress = find.askAddress(start, "金沢").state, oldHere = find.askHere().state;
// 「同じ」は、同じ物がそのまま返ること。「新しい」は、同じ種類でも別の頼みになること
const TABLE = [
  ["検索する", (f) => find.askAddress(f, "金沢"), { idle: "address", address: "新しい address", here: "address", choosing: "address", refused: "address" }],
  ["現在地を押す", find.askHere, { idle: "here", address: "here", here: "新しい here", choosing: "here", refused: "here" }],
  ["前の検索の返事（候補）", (f) => find.receiveAddress(f, oldAddress, OK, "金沢"), "同じ"],
  ["前の検索の返事（断り）", (f) => find.receiveAddress(f, oldAddress, UNREAD, "金沢"), "同じ"],
  ["前の検索の返事（0 件）", (f) => find.receiveAddress(f, oldAddress, EMPTY, "金沢"), "同じ"],
  ["前の検索の返事。欄の字も替わった", (f) => find.receiveAddress(f, oldAddress, OK, "豊洲"), "同じ"],
  ["前の現在地が届く", (f) => find.receiveHere(f, oldHere), "同じ"],
  ["前の現在地がだめ", (f) => find.failHere(f, oldHere), "同じ"],
  ["場所が決まる", find.choosePlace, { idle: "同じ", address: "idle", here: "idle", choosing: "同じ", refused: "同じ" }],
  ["印を選ぶ", find.chooseMark, { idle: "同じ", address: "idle", here: "同じ", choosing: "同じ", refused: "同じ" }],
  ["地図を押す", find.pressMap, { idle: "同じ", address: "同じ", here: "同じ", choosing: "idle", refused: "同じ" }],
  ["検索をやめる", find.endSearch, { idle: "同じ", address: "idle", here: "同じ", choosing: "idle", refused: "idle" }],
  ["検索欄の外を押す", find.pressOutside, { idle: "同じ", address: "同じ", here: "同じ", choosing: "idle", refused: "idle" }],
  ["候補を選ぶ", find.chooseCandidate, { idle: "同じ", address: "同じ", here: "同じ", choosing: "idle", refused: "同じ" }],
];

test("状態と合図の組ごとに、次の状態が決まる。場所の断りは、現在地を押すか、待つのをやめたときだけ替わる", () => {
  for (const [signal, send, expected] of TABLE) for (const [name, before] of Object.entries(STATES)) {
    const after = send(before), want = expected[name] ?? expected, where = `${name} で、${signal}`;
    assert.equal(nameOf(before), name);
    assert.equal(after === before ? "同じ" : `${nameOf(after) === name && after.state !== before.state ? "新しい " : ""}${nameOf(after)}`, want, where);
    const notice = send === find.askHere ? null : send === find.choosePlace && name === "here" ? before.state : NOTICE;
    assert.equal(after.notice, notice, `${where}: 断り`);
  }
});

test("次の場所を調べ始めると、検索の断りと場所の断りが消え、待っている頼みと候補は残る", () => {
  for (const [name, before] of Object.entries(STATES)) for (const notice of [NOTICE, null]) {
    const given = { ...before, notice }, after = find.startPlaceAnswer(given);
    assert.equal(after.notice, null, name);
    if (name === "refused") assert.equal(nameOf(after), "idle"); else assert.equal(after.state, before.state, name);
    if (!notice && name !== "refused") assert.equal(after, given, `${name}: 替わらないなら、同じ物`);
  }
});

test("待っていた検索の返事は、候補か、答えのままの断りになる。欄の字が替わっていれば、どちらも出さない", () => {
  assert.deepEqual(reply(byAddress, OK), { state: { kind: "choosing", items: ITEMS }, notice: NOTICE });
  for (const answer of [EMPTY, UNREAD]) {
    const { state, notice } = reply(byAddress, answer);
    assert.deepEqual([state.kind, state.answer === answer, notice], ["refused", true, NOTICE]);
  }
  for (const typed of ["金沢市", ""]) for (const answer of [OK, EMPTY, UNREAD]) assert.deepEqual(find.receiveAddress(byAddress, byAddress.state, answer, typed), start);
});

test("検索の断りは、場所の断りを消さず、この 1 行にも出ない", () => {
  for (const notice of [NOTICE, { kind: "landUnread" }, { kind: "hereUnavailable" }]) for (const answer of [EMPTY, UNREAD]) {
    const refused = reply(find.askAddress({ ...start, notice }, "金沢"), answer);
    for (const finding of [refused, find.askAddress(refused, "豊洲")]) assert.equal(find.selectNote(finding), notice, notice.kind);
  }
});

test("現在地が届くか、別の場所を選んでも、待っていた字は次の場所を調べ始めるまで出ている。前の断りは戻らない", () => {
  const asked = byHere.state;
  assert.ok(find.isWaitingFor(byHere, asked));
  for (const after of [find.receiveHere(byHere, asked), find.choosePlace(byHere)]) {
    assert.equal(find.selectNote(after), asked);
    assert.equal(find.isWaitingFor(after, asked), false);
    assert.equal(find.selectNote(find.choosePlace(after)), asked, "続けて別の場所を選んでも");
    assert.deepEqual(find.startPlaceAnswer(after), find.createFinding());
  }
  assert.equal(find.askAddress(find.askHere(), "金沢").notice, null, "押し直したあとに検索しても、前の断りは戻らない");
});

test("現在地がだめなら、断りが残る", () => {
  const quiet = find.askHere();
  assert.deepEqual(find.failHere(quiet, quiet.state), { state: { kind: "idle" }, notice: { kind: "hereFailed" } });
  assert.deepEqual(find.failHere(quiet, quiet.state, "hereUnavailable").notice, { kind: "hereUnavailable" });
});

test("現在地を待つあいだに別の場所を選ぶか検索したら、遅れて届いた現在地で動かず、断りも出ない", () => {
  const waiting = find.askHere(), asked = waiting.state;
  for (const next of [find.choosePlace(waiting), find.askAddress(waiting, "金沢"), find.askHere()]) {
    assert.equal(find.isWaitingFor(next, asked), false);
    assert.equal(find.receiveHere(next, asked), next);
    assert.equal(find.failHere(next, asked), next);
  }
  assert.ok(find.isWaitingFor(find.chooseMark(waiting), asked), "印を選んだだけなら、待ち続ける");
});

test("待っていない状態を渡しても、待っているとは言わない", () => {
  for (const name of ["idle", "choosing", "refused"]) assert.equal(find.isWaitingFor(STATES[name], STATES[name].state), false, name);
});

test("1 行で言うのは、現在地を待つことが先。無ければ場所の断り", () => {
  assert.equal(find.selectNote(byHere), byHere.state);
  for (const name of ["idle", "address", "choosing", "refused"]) assert.equal(find.selectNote(STATES[name]), NOTICE, name);
  assert.equal(find.selectNote(find.createFinding()), null);
  assert.equal(find.selectNote(find.choosePlace(byAddress)), NOTICE);
});

test("地形を読めなかった断りは、探している途中の状態を替えない", () => {
  for (const [name, before] of Object.entries(STATES)) {
    const after = find.failLand(before);
    assert.deepEqual([after.state === before.state, after.notice], [true, { kind: "landUnread" }], name);
  }
});

test("地図の上の 1 行は、断り、無いこと、案内の順で 1 つだけ。広い幅では、無いことだけ", () => {
  const quiet = find.createFinding(), absent = { kind: "absent", mode: "meiji" }, guiding = { kind: "guiding" };
  for (const [name, finding, note] of [["断り", start, NOTICE], ["現在地を待つ", byHere, byHere.state], ["検索の断り", reply(find.askAddress(quiet, "金沢"), UNREAD), null], ["検索を待つ", find.askAddress(quiet, "金沢"), null], ["無し", quiet, null]])
    for (const absentMode of ["meiji", null]) for (const isGuiding of [true, false]) {
      const line = (isNarrow) => find.selectLine(finding, { isNarrow, absentMode, isGuiding });
      assert.deepEqual(line(true), note ?? (absentMode ? absent : isGuiding ? guiding : null), `${name}・狭い幅`);
      assert.deepEqual(line(false), absentMode ? absent : null, `${name}・広い幅`);
    }
});
