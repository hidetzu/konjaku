// 地図画面の見かたの切り替え。選んだ物と、出している物と、しまう・敷くの順。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMapState } from "../../public/application/place/map-state.js";
import { START_SELECTION, selectByModeName, selectEra, selectSubmode, toModeName } from "../../public/application/place/modes.js";

const NAMES = ["map", "land", "meiji", "photo", "near"], answers = (meiji, photo) => ({ meiji: { state: meiji }, photo: { state: photo } }), chosen = (name) => selectByModeName(START_SELECTION, name);
const setUp = (name = "map") => {
  const log = [], state = createMapState({ selection: chosen(name), layers: { leave: (next) => log.push(`しまう→${next}`), enter: (next) => log.push(`敷く ${next}`) },
    changed: ({ before, missing, lost }) => log.push(`描く ${before.name}→${state.current().name}${missing ? `・${missing}は無い` : ""}${lost ? `・${lost}が外れた` : ""}`) });
  return { state, log, take: () => log.splice(0), now: () => [toModeName(state.selected()), state.current().name] };
};

test("どの見かたからどの見かたへ移っても、しまう・描く・敷くが 1 回ずつ、この順。描くときは、もう次の見かた", () => {
  for (const from of NAMES) for (const to of NAMES) {
    const { state, log, now } = setUp(from);
    assert.deepEqual([now(), log], [[from, from], []], "作っただけでは、何も呼ばない");
    state.go(chosen(to));
    assert.deepEqual([now(), log], [[to, to], [`しまう→${to}`, `描く ${from}→${to}`, `敷く ${to}`]], `${from} → ${to}`);
  }
});

test("見かたごとに、画面の形が決まっている", () => {
  const shapes = NAMES.map((name) => { const { mode, paint, hasEras, showsPhoto, hasNearMarks } = setUp(name).state.current(); return [name, mode, paint, hasEras, showsPhoto, hasNearMarks]; });
  assert.deepEqual(shapes, [["map", "map", null, false, false, false], ["land", "land", "land", false, false, false], ["meiji", "past", "meiji", true, false, false], ["photo", "past", null, true, true, false], ["near", "near", null, false, false, true]]);
});

test("選んだ物がその場所に無ければ、在る物を出して断る。選んだ物は替わらず、次の場所に在れば戻る", () => {
  const { state, take, now } = setUp("photo");
  state.receive(answers("ok", "absent"));
  assert.deepEqual([now(), take()], [["photo", "meiji"], ["しまう→meiji", "描く photo→meiji・photoは無い", "敷く meiji"]]);
  state.receive(answers("ok", "absent")); state.startPlace();
  assert.deepEqual([now(), take()], [["photo", "meiji"], []], "答えが届くまで、出している物のまま");
  state.receive(answers("pending", "ok"));
  assert.deepEqual([now(), take()], [["photo", "photo"], ["しまう→photo", "描く meiji→photo", "敷く photo"]]);
});

test("初めて「昔」を押すと、明治期。無いと分かっていて写真が在れば、写真を選んで断る", () => {
  for (const [meiji, photo, shown, missing] of [["ok", "ok", "meiji", ""], ["pending", "ok", "meiji", ""], ["absent", "ok", "photo", "・meijiは無い"], ["absent", "absent", "meiji", ""]]) {
    const { state, take, now } = setUp();
    state.receive(answers(meiji, photo)); state.press("past");
    assert.deepEqual([now(), take()[1]], [[shown, shown], `描く map→${shown}${missing}`], `${meiji} ${photo}`);
  }
});

test("返事を待つあいだに押した明治期は、無いと分かっても写真に替えない。次の場所では替える", () => {
  const { state, take, now } = setUp();
  state.press("past"); take();
  state.receive(answers("absent", "ok")); state.go();
  assert.deepEqual([now(), take()], [["meiji", "meiji"], ["しまう→meiji", "描く meiji→meiji", "敷く meiji"]], "幅が替わって出し直しても、替えない");
  state.startPlace(); state.receive(answers("absent", "ok"));
  assert.deepEqual(now(), ["meiji", "photo"]);
  state.select(selectSubmode(state.selected(), "past", "meiji"));   // 帯の明治期を押した
  state.receive(answers("absent", "ok"));
  assert.deepEqual(now(), ["meiji", "meiji"]);
});

test("出している見かたが無いと分かれば、地図を出して、何が外れたかを伝える。選んだ物は残り、次の場所に在るか、読めなければ戻る", () => {
  for (const answer of ["ok", "unreachable"]) {
    const { state, take, now } = setUp("near");
    state.receive({ near: { state: "absent" } });
    assert.deepEqual([now(), take()], [["near", "near"], []], "外すまでは、出したまま");
    state.lose("near");
    assert.deepEqual([now(), take()], [["near", "map"], ["しまう→map", "描く near→map・nearが外れた", "敷く map"]]);
    for (const wait of ["pending", "absent"]) { state.startPlace(); state.receive({ near: { state: wait } }); assert.deepEqual([now(), take()], [["near", "map"], []], wait); }
    state.receive({ near: { state: answer } });
    assert.deepEqual([now(), take()], [["near", "near"], ["しまう→near", "描く map→near", "敷く near"]], answer);
  }
});

test("外れたあとに、自分で地図を押すと、次の場所に在っても戻らない", () => {
  for (const act of [(state) => state.press("map"), (state) => state.go(chosen("map"))]) {
    const { state, now } = setUp("land");
    state.lose("land"); act(state); state.receive({ land: { state: "ok" } });
    assert.deepEqual(now(), ["map", "map"]);
  }
});

test("年代を覚えるだけなら、何も呼ばない。ほかの見かたから戻っても残る", () => {
  const { state, take } = setUp("photo");
  state.select(selectEra(state.selected(), "1961"));
  assert.deepEqual(take(), []);
  state.press("near"); state.press("past");
  assert.deepEqual([state.selected().eraKey, state.current().name], ["1961", "photo"]);
});
