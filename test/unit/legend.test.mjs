// 凡例にどの区分を出すか。
import { test } from "node:test";
import assert from "node:assert/strict";
import { kind, select } from "../../public/domain/land/legend.js";

const area = new Map([["台地", 5], ["氾濫平野", 9], ["旧河道", 1], ["砂州", 7]]);

test("足元の区分が先頭で、残りは広い順", () => {
  assert.deepEqual(select(area, "旧河道", 3), { show: ["旧河道", "氾濫平野", "砂州"], rest: 1 });
  assert.deepEqual(select(area, "旧河道", 1), { show: ["旧河道"], rest: 3 });
  assert.deepEqual(select(area, "旧河道"), { show: ["旧河道", "氾濫平野", "砂州", "台地"], rest: 0 });
});

test("足元の区分が分からないか、地図に映っていなければ、広い順だけ", () => {
  for (const underfoot of [null, undefined, "海"]) assert.deepEqual(select(area, underfoot, 2), { show: ["氾濫平野", "砂州"], rest: 2 });
});

test("広さが同じなら、渡された順", () => {
  assert.deepEqual(select([["い", 3], ["ろ", 3], ["は", 3]], null, 3).show, ["い", "ろ", "は"]);
  assert.deepEqual(select([["い", 3], ["ろ", 3], ["は", 3]], "は", 2), { show: ["は", "い"], rest: 1 });
});

test("1 つも無ければ、何も出さず、残りも 0", () => {
  assert.deepEqual(select(new Map(), "台地", 3), { show: [], rest: 0 });
});

test("区分の数、足元、出せる数をどう替えても、足元が先頭で、消えた区分が無い", () => {
  for (let type = 0; type <= 8; type++) for (let underfoot = -1; underfoot < type; underfoot++) for (let count = 1; count <= 9; count++) for (let attempt = 0; attempt < 5; attempt++) {
    const original = Array.from({ length: type }, (_, i) => [`区分${i}`, (i * 7 + attempt * 3) % 4]), before = JSON.stringify(original);
    const { show, rest } = select(original, underfoot < 0 ? null : `区分${underfoot}`, count);
    if (underfoot >= 0) assert.equal(show[0], `区分${underfoot}`);
    assert.equal(show.length, Math.min(type, count));
    assert.equal(show.length + rest, type);
    assert.equal(new Set(show).size, show.length);
    assert.equal(JSON.stringify(original), before, "渡した並びを変えた");
    const quantity = show.slice(underfoot < 0 ? 0 : 1).map((name) => original.find(([k]) => k === name)[1]);
    assert.deepEqual(quantity, [...quantity].sort((a, b) => b - a));
  }
});

test("塗る色の種類: 区分名から引く。表に無い区分は null", () => {
  for (const [name, expected] of [["湖", "water"], ["旧河道", "past-water"], ["砂丘", "sand"], ["低地", "low"], ["扇状地", "fan"], ["台地･段丘", "terrace"], ["山地", "mountain"]]) assert.equal(kind(name), expected, name);
  for (const unknown of ["知らない区分", "", null, undefined, "constructor"]) assert.equal(kind(unknown), null, String(unknown));
});
