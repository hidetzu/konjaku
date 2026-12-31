// くわしく画面の「明治期の一帯」は、タイルを 1 枚も見ていないとき、「色が付いていません」と言わない（public/pages/deep.js）。
//   前の verify.js と新しい deep.js が混ざると、何も頼まずに 0 枚の答えが返る。

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadScript } from "./lib.mjs";

// どう触っても落ちない物。入れた値は覚える
const createStub = () => {
  const kept = {};
  return new Proxy(function () {}, {
    get: (_, key) => key in kept ? kept[key] : key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]()
      : key === "then" ? undefined : (kept[key] = createStub()),
    set: (_, key, value) => { kept[key] = value; return true; },
    apply: () => createStub(),
  });
};

// 一帯を数えた答えを渡して、くわしく画面が「明治期の一帯」に出す字を返す。ほかの資料は、どれも読めない
const sayAround = async (tiles) => {
  let asked = 0;
  const refuse = async () => { throw new Error("読めない"); };
  const elements = {}, $ = (selector) => selector === "#hazard" ? null : (elements[selector] ??= createStub());
  const page = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js", "text/words.js", "domain/geo.js", "domain/land/land-cover-classes.js", "text/answer.js", "source/land.js", "domain/nearby/map-range.js", "pages/deep.js"], {
    URL, location: { href: "http://localhost/deep", search: "" }, document: Object.assign(createStub(), { getElementById: () => null }), sessionStorage: { getItem: () => null, setItem() {} }, localStorage: {}, console,
    KonjakuPlaceArg: { MEMORY: "", mapUrl: () => "./" }, KonjakuSaved: { load: () => ({ ok: false }) },
    KonjakuGround: { nearby: refuse }, KonjakuMonument: { nearby: refuse }, KonjakuStatic: { fetchFile: refuse },
    Konjaku: { STATE: { OK: "ok", ABSENT: "absent", UNREACHABLE: "unreachable" }, elevation: refuse, photos: refuse, swaleLegend: refuse,
      swaleArea: async () => { asked++; return { tiles, classCounts: {}, classifiedPixels: 0, transparentPixels: 0, unknownPixels: 0 }; } },
  });
  const unread = async () => ({ state: "unreachable", value: null, reason: null }), answerPoint = () => ({ landform: unread(), landCover: unread() });
  page.KonjakuDeep.createDeepPage({ answerPoint, findLandCover: unread, border: refuse })({ querySelector: $ }, { state: "ok", point: { lon: 139.7967, lat: 35.6553 } }, {}).catch(() => {});
  for (let i = 0; i < 100 && !asked; i++) await new Promise((done) => setTimeout(done, 5));
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(asked, 1, "一帯を数えていない（この検査が何も見ていない）");
  return elements["#aroundMiss"].textContent;
};

test("一帯のタイルを 1 枚も見ていなければ、何も言わない。見て色が無ければ、そう言う", async () => {
  assert.equal(await sayAround({ ok: 0, absent: 0, unreachable: 0 }), "");
  assert.equal(await sayAround({ ok: 9, absent: 0, unreachable: 0 }), "明治期の一帯: この地図では、この場所に色が付いていません");
  assert.match(await sayAround({ ok: 0, absent: 9, unreachable: 0 }), /範囲の外です/);
  assert.match(await sayAround({ ok: 0, absent: 0, unreachable: 9 }), /うまく読み込めませんでした/);
});
