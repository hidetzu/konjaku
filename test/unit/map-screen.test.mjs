// 地図画面で、いま何を見せるか。境の両側を、表で見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { describePanel, isPastOpen, choosePanelHeight, countLegendRows, shouldShowAnswerRow, placeSaveButton, placeOpenButton, placeLegend, chooseEra, isMapCovered, shouldShowBorder } from "../../public/application/place/map-screen.js";
import { createAnswer } from "../../public/domain/answer.js";
import { createAnswerIn } from "./lib.mjs";

const MODES = ["map", "land", "meiji", "photo", "near"];
const screen = (width, height, textSize = 16) => ({ width, height, textSize });

test("板は、幅 700 から横に並ぶ。高さと字の大きさでは替わらない", () => {
  for (const [size, isNarrow] of [[screen(699, 800), true], [screen(699.6, 800), true], [screen(700, 800), false], [screen(844, 416), false], [screen(667, 375), true], [screen(1280, 832, 32), false]])
    assert.deepEqual(describePanel(size), { isNarrow }, JSON.stringify(size));
});

const isPast = (mode) => ["meiji", "photo"].includes(mode);
test("「昔」の板が開いているのは、狭い幅の「昔」で、説明を上げたときだけ", () => {
  for (const isNarrow of [true, false]) for (const mode of MODES) for (const height of ["map", "hint", "more"])
    assert.equal(isPastOpen({ isNarrow, mode, height }), isNarrow && isPast(mode) && height === "more", `${isNarrow} ${mode} ${height}`);
});

test("見かたを替えると、「昔」の中で年代を替えたときは開いたまま。「昔」に入るか出るときは閉じる。狭い幅の「近く」は答えまで上げる", () => {
  for (const isNarrow of [true, false]) for (const from of MODES) for (const mode of MODES) for (const height of ["map", "hint", "more"]) {
    const expected = height === "more" && isPast(from) !== isPast(mode) ? "hint" : isNarrow && mode === "near" && height === "map" ? "hint" : height;
    assert.equal(choosePanelHeight({ isNarrow, from, mode, height }), expected, `${isNarrow} ${from} → ${mode} ${height}`);
  }
});

test("「説明」と色の意味の置き場所: 「昔」で閉じているあいだは「保存」の隣と地図の左下。開くと、つまみと板の中。ほかの見かたと広い幅では替わらない", () => {
  const phone = screen(390, 844), low = screen(667, 327), wide = screen(1280, 800);
  for (const [size, mode, height, button, legend] of [
    [phone, "meiji", "map", "map", "map"], [phone, "meiji", "hint", "map", "map"], [phone, "photo", "hint", "map", "map"],
    [phone, "meiji", "more", "answer", "past"], [phone, "photo", "more", "answer", "past"],
    [low, "meiji", "hint", "panel", "map"], [low, "photo", "hint", "panel", "map"], [low, "meiji", "more", "answer", "past"],
    ...["map", "land", "near"].flatMap((name) => ["hint", "more"].map((level) => [phone, name, level, "answer", "map"])),
    ...MODES.map((name) => [wide, name, "more", "answer", "panel"]),
  ]) {
    const now = { isNarrow: size !== wide, mode, height };
    assert.deepEqual([placeOpenButton(size, now), placeLegend(now)], [button, legend], `${size.width} ${mode} ${height}`);
  }
});

test("色の意味の数: 「昔」の板の中は全部。広い幅は 6、狭い幅は 3、幅 344 より狭ければ 2、字 35 個分より低ければ 1", () => {
  for (const [size, count] of [
    [screen(1280, 800), 6], [screen(700, 300), 6], [screen(699, 800), 3], [screen(344, 800), 3], [screen(343, 800), 2],
    [screen(390, 560), 3], [screen(390, 559), 1], [screen(320, 568), 2], [screen(390, 844, 32), 1], [screen(390, 1120, 32), 3],
  ]) {
    assert.equal(countLegendRows(size, { isPastOpen: false }), count, JSON.stringify(size));
    assert.equal(countLegendRows(size, { isPastOpen: true }), Infinity, JSON.stringify(size));
  }
});

test("「保存」: 「昔」の板を開いていれば、3 つの並び。広い幅は板の中。狭い幅は浮かべるが、字 20.5 個分より低ければ板の中。縦長の「写真」だけは、低くても浮かべる", () => {
  for (const [size, others, photo] of [
    [screen(390, 844), "map", "map"], [screen(667, 328), "map", "map"], [screen(667, 327), "panel", "panel"],
    [screen(479, 327), "panel", "map"], [screen(480, 327), "panel", "panel"],
    [screen(320, 568, 32), "panel", "map"], [screen(390, 656, 32), "map", "map"], [screen(390, 655, 32), "panel", "map"],
    [screen(700, 900), "panel", "panel"], [screen(1280, 800), "panel", "panel"],
  ]) for (const mode of MODES) for (const height of ["map", "hint", "more"]) {
    const expected = size.width < 700 && isPast(mode) && height === "more" ? "actions" : mode === "photo" ? photo : others;
    assert.equal(placeSaveButton(size, { mode, height }), expected, `${JSON.stringify(size)} ${mode} ${height}`);
  }
});

test("「昔」の答えの行: 色の意味に「ここ」が在れば出さない。区分が分からないか、地図に映っていなければ出す", () => {
  const now = { isNarrow: true, mode: "meiji", height: "hint", here: "砂礫地", isPainted: true, paintedNames: ["荒地", "砂礫地"] };
  for (const [change, expected] of [
    [{}, false], [{ height: "map" }, false], [{ isPainted: false, paintedNames: [] }, false],   // 塗り終わるのを待たない
    [{ here: null }, true], [{ here: null, isPainted: false, paintedNames: [] }, true], [{ paintedNames: ["荒地"] }, true], [{ paintedNames: [] }, true],
    [{ height: "more" }, true], [{ isNarrow: false }, true], [{ mode: "photo" }, false], [{ mode: "photo", isNarrow: false }, true], [{ mode: "photo", height: "more" }, true],
    [{ mode: "map" }, true], [{ mode: "land" }, true], [{ mode: "near" }, true],
  ]) assert.equal(shouldShowAnswerRow({ ...now, ...change }), expected, JSON.stringify(change));
});

const historyOf = (keys) => ({ eras: ["1936", "1945", "1961", "1974", "1979", "1984", "1987"].map((key) => ({ key, answer: createAnswerIn(createAnswer, keys.includes(key) ? "ok" : "absent", { value: { baseUrl: "b", ext: "png", zoom: 16 } }) })) });
test("年代: 選んだ年代。その場所に無ければ、いちばん古い物。返事がまだなら、いまのまま。写真を見ていなければ、出さない", () => {
  const now = { mode: "photo", photoState: "ok", photoHistory: historyOf(["1945", "1974"]), selectedKey: null, shownKey: null };
  for (const [change, expected] of [
    [{}, "1945"], [{ selectedKey: "1974" }, "1974"], [{ selectedKey: "1961" }, "1945"], [{ shownKey: "1974" }, "1945"],
    [{ photoState: "pending", photoHistory: null, selectedKey: "1974", shownKey: "1974" }, "1974"], [{ photoState: null, photoHistory: null }, null],
    [{ photoState: "absent", photoHistory: historyOf([]), selectedKey: "1974", shownKey: "1974" }, null],
    [{ photoState: "unreachable", photoHistory: null, selectedKey: "1974", shownKey: "1974" }, null],
  ]) assert.equal(chooseEra({ ...now, ...change }), expected, JSON.stringify(change));
  for (const mode of MODES.filter((name) => name !== "photo")) assert.equal(chooseEra({ ...now, mode, selectedKey: "1974", shownKey: "1974" }), null, mode);
});

test("写真を 1 枚でも出していれば、地図は全部隠れている", () => assert.deepEqual([null, "1936"].map(isMapCovered), [false, true]));

test("境目の輪: 「明治期」「近く」と、地図が隠れているときは出さない。狭い幅では、説明を上げたときだけ", () => {
  const now = { hasBorder: true, mode: "map", isCovered: false, isNarrow: false, height: "map" };
  for (const [change, expected] of [
    [{}, true], [{ mode: "land" }, true], [{ hasBorder: false }, false], [{ mode: "meiji" }, false], [{ mode: "near" }, false],
    [{ mode: "photo", isCovered: true }, false], [{ mode: "photo" }, true],
    [{ isNarrow: true }, false], [{ isNarrow: true, height: "hint" }, false], [{ isNarrow: true, height: "more" }, true], [{ isNarrow: true, height: "more", mode: "photo" }, false],
  ]) assert.equal(shouldShowBorder({ ...now, ...change }), expected, JSON.stringify(change));
});
