// 点の無い行が混ざった資料では、距離を測るところまで行かず、「読めない」になる（散歩道と碑）。いつの物か分からない碑の束も「読めない」になる。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript, readOutsideFrom } from "./lib.mjs";

const { KonjakuWalk, KonjakuMonument, KonjakuFindNearby } = loadScript(["infra/nearby/monuments.js", "infra/nearby/walks.js", "application/nearby/find-nearby.js"]);
const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), "utf8"));
const FUKAGAWA = { lon: 139.7996, lat: 35.6718 }, NO_NUMBERS = [undefined, null, NaN, "139.8", {}];
const give = (data) => ({ readOutside: readOutsideFrom(async () => data) });
const answerAt = (source) => source.find(FUKAGAWA, { isRetry: false });
const answerWalk = (data) => answerAt(KonjakuFindNearby.createWalkSource(KonjakuWalk.createWalks(give(data)).readAll));
const answerMonuments = (data) => answerAt(KonjakuFindNearby.createMonumentSource(KonjakuMonument.createMonuments(give(data)).readAll));

test("散歩道の目印に、点の無い物が 1 つでも在れば、読めない", async () => {
  assert.equal((await answerWalk(read("walk.json"))).state, "ok");
  for (const field of ["lon", "lat"]) for (const value of NO_NUMBERS) {
    const data = read("walk.json");
    data.walks[0].stops[3][field] = value;
    assert.equal((await answerWalk(data)).state, "unreachable", `${field}: ${value}`);
  }
});

test("碑の束に、数でない位置が 1 つでも在れば、読めない。位置は前との差で持つので、残りの碑の場所も信じられない", async () => {
  assert.equal((await answerMonuments(read("monument/all.json"))).state, "ok");
  for (const field of ["lon", "lat"]) for (const value of NO_NUMBERS.filter((v) => v !== null)) {
    const data = read("monument/all.json");
    data[field][10] = value;
    assert.equal((await answerMonuments(data)).state, "unreachable", `${field}: ${value}`);
  }
});

test("碑の束に、取り込んだ日が無いか、日付でなければ、読めない。いつの時点で「無い」のかを言えない", async () => {
  for (const at of [undefined, null, "", 20260831, "2026/08/31", "2026-8-31", "2026-13-01", "2026-08-32", "2026-08-00", "2026-08-31T00:00:00Z"]) {
    const answer = await answerMonuments({ ...read("monument/all.json"), at });
    assert.deepEqual([answer.state, answer.errorCode, answer.asOf], ["unreachable", "badResponse", null], String(at));
  }
});
