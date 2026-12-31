// 地図画面で場所を選ぶ順（public/application/place/select-place.js）。始まりの決め方と字は、where.test.mjs が見る。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

const { KonjakuSelectPlace: { selectPlace, resumePlace, describeMemory, toEntryPoint, startPlace } } = loadScript("application/place/select-place.js");
const POINT = { lat: 35.6536, lon: 139.9021 };

test("まだ何も選んでいなければ、覚えない。見かたを替えるか、答えを出すか、覚えから始めたら、覚える", () => {
  const memory = (add = {}) => describeMemory({ place: selectPlace(POINT, "default"), ll: "", mode: "map", isAnswerOpen: false, isFromMemory: false, ...add });
  assert.equal(memory(), null);
  for (const add of [{ mode: "land" }, { isAnswerOpen: true }, { isFromMemory: true }, { place: selectPlace(POINT, "map") }]) assert.equal(typeof memory(add), "string", JSON.stringify(add));
});

test("画面がそのまま返ってきたとき、替わるのは現在地だけ。何度返っても同じで、覚える字も計測の入口も替わらない", () => {
  for (const origin of ["default", "link", "saved", "map", "search", "here", "hereEarlier"]) {
    const place = selectPlace(POINT, origin), later = resumePlace(resumePlace(place)), memory = (p) => describeMemory({ place: p, ll: "", mode: "land", isAnswerOpen: true, isFromMemory: false });
    assert.equal(later.origin, origin === "here" ? "hereEarlier" : origin);
    assert.deepEqual([{ ...later.point }, memory(later), toEntryPoint(later.origin)], [POINT, memory(place), toEntryPoint(origin)]);
  }
});

test("選んだあとに場所が替わると、計測の入口は、送るときの物になる", () => {
  let place = startPlace({ remembered: null, linked: { state: "ok", point: POINT }, ll: "", navigationType: "navigate", modeNames: ["map"], wasOnList: false }).place;
  const send = () => toEntryPoint(place.origin);
  assert.equal(send(), "link");
  place = selectPlace(POINT, "map");
  assert.equal(send(), "map");
});
