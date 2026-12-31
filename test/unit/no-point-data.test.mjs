// 点の無い行が混ざった資料では、距離を測るところまで行かず、「読めない」になる（public/source/nearby/walks.js・source/nearby/monuments.js）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadScript } from "./lib.mjs";

const { KonjakuWalk, KonjakuMonument, KonjakuNear } = loadScript(["domain/point.js", "domain/displacement.js", "domain/bounds.js", "source/nearby/monuments.js", "domain/nearby/list.js", "source/nearby/walks.js"]);
const read = (name) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), "utf8"));
const FUKAGAWA = { lon: 139.7996, lat: 35.6718 }, NO_NUMBERS = [undefined, null, NaN, "139.8", {}];
const give = (data) => async () => ({ state: "ok", data });

test("散歩道の目印に、点の無い物が 1 つでも在れば、読めない", async () => {
  assert.equal(KonjakuWalk.classify(await KonjakuWalk.load(give(read("walk.json"))), FUKAGAWA).state, "ok");
  for (const field of ["lon", "lat"]) for (const value of NO_NUMBERS) {
    const data = read("walk.json");
    data.walks[0].stops[3][field] = value;
    assert.equal(KonjakuWalk.classify(await KonjakuWalk.load(give(data)), FUKAGAWA).state, "unreachable", `${field}: ${value}`);
  }
});

test("碑の束に、数でない位置が 1 つでも在れば、読めない。位置は前との差で持つので、残りの碑の場所も信じられない", async () => {
  for (const field of ["lon", "lat"]) for (const value of NO_NUMBERS.filter((v) => v !== null)) {
    const data = read("monument/all.json");
    data[field][10] = value;
    const items = KonjakuNear.findMonuments(await KonjakuMonument.loadBundle(give(data)), FUKAGAWA);
    assert.equal(items.state, "unreachable", `${field}: ${value}`);
  }
});
