// くわしく画面の「もう一度調べる」: 読めなかった節から、置く所・添える字・読み上げ・焦点を決める所。

import { test } from "node:test";
import assert from "node:assert/strict";
import { retryWaiting, toRetryResult, toRetryView } from "../../../public/text/retry-words.js";

const SECTIONS = ["time", "why", "ground", "near"], WAIT = "少し待って、もう一度お試しください", OFFLINE = "電波の届く所で、もう一度お試しください";
const view = (sections, isAllNoConnection = false, isOffline = false) => toRetryView({ sections, isAllNoConnection }, { isOffline });

test("読めなかった節が無ければ、ボタンは無い。1 つならその節に、2 つ以上なら見出しの下に 1 つ", () => {
  assert.equal(view([]), null);
  for (const section of SECTIONS) assert.deepEqual(view([section]), { place: section, button: "もう一度調べる", hint: WAIT });
  for (const sections of [["why", "ground"], ["head", "near"], SECTIONS, ["head", ...SECTIONS]]) assert.equal(view(sections).place, "head", sections.join());
});

test("電波のせいと言うのは、端末が圏外で、わけが全部「つながらない」ときだけ", () => {
  assert.deepEqual([[true, true], [true, false], [false, true], [false, false]].map((given) => view(["why"], ...given).hint), [OFFLINE, WAIT, WAIT, WAIT]);
});

const end = (sections, pressedAt) => { const { said, focus } = toRetryResult({ sections }, { pressedAt, nameOf: (section) => `${section} の名` }); return [said, focus.to, focus.section]; };
test("終わったら、残った節の数で読み上げを替え、押した所から離れた節へは焦点を移さない", () => {
  const one = (name) => `「${name} の名」を、うまく読み込めませんでした。その節から、もう一度調べられます`, some = "まだ読み込めないものがあります";
  assert.equal(retryWaiting(), "もう一度調べています");
  for (const pressedAt of ["head", ...SECTIONS]) assert.deepEqual(end([], pressedAt), ["読み込めました", "heading", pressedAt]);
  assert.deepEqual(end(["why"], "why"), [one("why"), "button", "why"]);
  assert.deepEqual(end(["why"], "head"), [one("why"), "heading", "head"]);
  assert.deepEqual(end(["near"], "why"), [one("near"), "heading", "why"]);
  for (const pressedAt of ["head", "why"]) assert.deepEqual(end(["why", "ground"], pressedAt), [some, "button", "head"]);
});
